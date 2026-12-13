"""Find each Florida county's County Commission district map, for counties the map doesn't have yet.

Counties publish their district maps as ArcGIS layers, but every county names and hosts them differently. This
searches ArcGIS Online for commission-district layers whose extent falls in each county, then checks every
candidate before keeping it:

  * a polygon layer named for commission / commissioner / BOCC districts (not school board, not precincts);
  * 3 to 13 districts, numbered 1..N in one of its fields;
  * the shapes sit inside that county (most district centres inside the county outline) and span most of it,
    so a city's districts or a neighbouring county's can't pass.

Layers that pass are written to data/commission_layers.json, which tools/build_boundaries.py reads; a report
says what was found and what wasn't. Run it on GitHub (Actions > Find district maps): the county servers aren't
reachable from everywhere.

    python3 tools/find_districts.py              # counties without a map
    python3 tools/find_districts.py --all        # check every county again (also ones searched before)
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
COUNTIES = ROOT / "site" / "assets" / "boundaries" / "fl-counties.json"
OUT = ROOT / "data" / "commission_layers.json"
SEARCH = "https://www.arcgis.com/sharing/rest/search"
HEADERS = {"User-Agent": "FloridaOfficialsDirectoryBot/1.0 (FL-officials; public GIS district maps)"}
QUERIES = ['"commission districts"', '"commissioner districts"', 'BOCC']
MAX_ITEMS = 15            # candidate services checked per county
SEARCHED = ROOT / "data" / "commission_search.json"   # counties searched with nothing found, and when
NAME_OK = re.compile(r"commission|commissioner|bocc|board of county", re.I)
NAME_BAD = re.compile(r"school|precinct|city|municipal|town|village|voting|polling|fire|water|soil|hospital|zoning|future|proposed|draft|old|19\d\d|200\d|201[0-9]", re.I)
DONE_ELSEWHERE = {"Broward", "Miami-Dade"}  # built from their own county GIS in build_boundaries.py


# ---- geometry ------------------------------------------------------------------------------------------------
def rings(geometry: dict) -> list[list[list[float]]]:
    if geometry["type"] == "Polygon":
        return geometry["coordinates"]
    if geometry["type"] == "MultiPolygon":
        return [r for poly in geometry["coordinates"] for r in poly]
    return []


def inside(point: tuple[float, float], geometry: dict) -> bool:
    x, y = point
    hit = False
    for ring in rings(geometry):
        for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / ((y2 - y1) or 1e-12) + x1:
                hit = not hit
    return hit


def bbox(geometries: list[dict]) -> tuple[float, float, float, float]:
    xs = [p[0] for g in geometries for r in rings(g) for p in r]
    ys = [p[1] for g in geometries for r in rings(g) for p in r]
    return min(xs), min(ys), max(xs), max(ys)


def centre(geometry: dict) -> tuple[float, float]:
    """Centre of the largest ring's vertices: good enough to tell which county a district is in."""
    ring = max(rings(geometry), key=len)
    return sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)


# ---- ArcGIS --------------------------------------------------------------------------------------------------
def get(url: str, **params) -> dict:
    for attempt in range(2):
        try:
            r = requests.get(url, params={"f": "json", **params}, headers=HEADERS, timeout=20)
            r.raise_for_status()
            data = r.json()
            if "error" in data:
                raise RuntimeError(data["error"].get("message", "error"))
            return data
        except (requests.RequestException, ValueError, RuntimeError):
            if attempt == 1:
                raise
            time.sleep(2)
    return {}


def candidates(county: str, box: tuple[float, float, float, float]) -> list[dict]:
    """Service items whose extent touches the county, from a few searches, best-titled first."""
    seen, items = set(), []
    for q in QUERIES:
        try:
            data = get(SEARCH, q=f'{q} AND (type:"Feature Service" OR type:"Map Service")', bbox=",".join(f"{v:.4f}" for v in box), num=50)
        except Exception as exc:  # noqa: BLE001
            print(f"  search failed ({q}): {exc}")
            continue
        for item in data.get("results", []):
            if item.get("url") and item["id"] not in seen and "tiles.arcgis.com" not in item["url"]:
                seen.add(item["id"])
                items.append(item)
    named = lambda i: (county.lower().replace(".", "") in (i.get("title", "") + " " + i.get("owner", "")).lower().replace(".", ""))
    return sorted(items, key=lambda i: (not named(i), -(i.get("modified") or 0)))[:MAX_ITEMS]


def layers_of(item: dict) -> list[tuple[str, str]]:
    url = item["url"].rstrip("/")
    if re.search(r"/(Feature|Map)Server/\d+$", url):
        return [(url, item.get("title", ""))]
    try:
        info = get(url)
    except Exception:  # noqa: BLE001
        return []
    return [(f"{url}/{l['id']}", l.get("name", "")) for l in info.get("layers", []) if "id" in l]


def district_field(features: list[dict]) -> str | None:
    """A field whose values are exactly 1..N across the districts ("3", 3, "District 3")."""
    n = len(features)
    for field in features[0]["properties"]:
        values = []
        for f in features:
            m = re.search(r"\d+", str(f["properties"].get(field) or ""))
            values.append(int(m.group(0)) if m else None)
        if None not in values and sorted(values) == list(range(1, n + 1)):
            if re.search(r"objectid|fid|shape|area|len", field, re.I):
                continue
            return field
    return None


def member_field(features: list[dict]) -> str | None:
    """A field holding each district's commissioner's name, if the county put one in the layer."""
    for field in features[0]["properties"]:
        if not re.search(r"commiss|member|rep|name|official", field, re.I) or re.search(r"dist|layer|label|shape", field, re.I):
            continue
        values = [str(f["properties"].get(field) or "").strip() for f in features]
        people = [v for v in values if re.fullmatch(r"[A-Z][A-Za-z.'\- ]+ [A-Za-z.'\-]{2,}(,? (Jr|Sr|II|III)\.?)?", v)
                  and not re.search(r"district|county|commission|vacant", v, re.I)]
        if len(people) >= 0.8 * len(values) and len(set(people)) == len(people):
            return field
    return None


def check(layer_url: str, county_geom: dict) -> dict | None:
    meta = get(layer_url)
    if meta.get("geometryType") != "esriGeometryPolygon":
        return None
    count = get(f"{layer_url}/query", where="1=1", returnCountOnly="true").get("count", 0)
    if not 3 <= count <= 13:
        return None
    r = requests.get(f"{layer_url}/query", params={"where": "1=1", "outFields": "*", "outSR": 4326, "f": "geojson",
                     "maxAllowableOffset": 0.0005, "geometryPrecision": 5}, headers=HEADERS, timeout=45)
    r.raise_for_status()
    features = [f for f in r.json().get("features", []) if f.get("geometry")]
    if len(features) != count:
        return None
    field = district_field(features)
    if not field:
        return None
    centres_in = sum(inside(centre(f["geometry"]), county_geom) for f in features) / count
    cx0, cy0, cx1, cy1 = bbox([county_geom])
    lx0, ly0, lx1, ly1 = bbox([f["geometry"] for f in features])
    span = min((min(lx1, cx1) - max(lx0, cx0)) / (cx1 - cx0), (min(ly1, cy1) - max(ly0, cy0)) / (cy1 - cy0))
    spill = max(cx0 - lx0, lx1 - cx1, cy0 - ly0, ly1 - cy1) / max(cx1 - cx0, cy1 - cy0)
    if centres_in < 0.8 or span < 0.6 or spill > 0.25:
        return None
    return {"url": layer_url, "district_field": field, "member_field": member_field(features), "districts": count, "centres_inside": round(centres_in, 2),
            "span": round(span, 2)}


def find(county: str, geometry: dict) -> dict | None:
    for item in candidates(county, bbox([geometry])):
        for layer_url, name in layers_of(item):
            label = f"{item.get('title', '')} / {name}"
            if not NAME_OK.search(label) or NAME_BAD.search(name or item.get("title", "")):
                continue
            try:
                result = check(layer_url, geometry)
            except Exception as exc:  # noqa: BLE001
                print(f"  {label}: {exc}")
                continue
            if result:
                return {**result, "title": label.strip(" /"), "item": f"https://www.arcgis.com/home/item.html?id={item['id']}",
                        "owner": item.get("owner", "")}
    return None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--all", action="store_true", help="check counties that already have a map too")
    parser.add_argument("--county", action="append", help="only this county (repeatable)")
    args = parser.parse_args(argv)
    import build_boundaries
    have = set(build_boundaries.EXTRA_COMMISSION) | DONE_ELSEWHERE
    found = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    searched = json.loads(SEARCHED.read_text(encoding="utf-8")) if SEARCHED.exists() else {}
    counties = {f["properties"]["name"]: f["geometry"] for f in json.loads(COUNTIES.read_text(encoding="utf-8"))["features"]}
    todo = [c for c in sorted(counties) if (args.county and c in args.county) or
            (not args.county and (args.all or (c not in have and c not in found and c not in searched)))]
    report = []
    for county in todo:
        print(f"{county} County...", flush=True)
        result = find(county, counties[county])
        if result:
            found[county] = {**result, "checked": time.strftime("%Y-%m-%d")}
            searched.pop(county, None)
            print(f"  found: {result['title']} ({result['districts']} districts, field {result['district_field']})", flush=True)
            report.append(f"| {county} | {result['districts']} | [{result['title']}]({result['item']}) | `{result['district_field']}` |")
        else:
            searched[county] = time.strftime("%Y-%m-%d")
            print("  not found", flush=True)
            report.append(f"| {county} | – | not found | |")
        # saved after every county, so a run that's stopped part-way keeps what it found
        OUT.write_text(json.dumps(dict(sorted(found.items())), indent=1) + "\n", encoding="utf-8")
        SEARCHED.write_text(json.dumps(dict(sorted(searched.items())), indent=1) + "\n", encoding="utf-8")
    lines = ["## Commission district maps", "",
             f"{sum(1 for c in counties if c in found or c in have)} of {len(counties)} counties have a map.", "",
             "| County | Districts | Layer | District field |", "|---|---:|---|---|", *report]
    print("\n".join(lines))
    summary = Path(__import__("os").environ.get("GITHUB_STEP_SUMMARY", "/dev/null"))
    with summary.open("a", encoding="utf-8") as out:
        out.write("\n".join(lines) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
