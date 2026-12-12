"""Build the files the website reads, from the collected data plus your edits.

    python -m collector.publish

Inputs (all in data/):
  collected.json         written by the collector; do not edit by hand
  manual_officials.json  officials you add yourself, e.g. county commissioners
  corrections.json       fixes to individual records, keyed by record id
  profiles.json          portraits, bio facts and missing contact details (tools/enrich.py)
  wikipedia.json         last-resort portraits, birth dates and article links (tools/wikipedia.py)
  districts.json         which counties each congressional / Florida House district covers
  vacancies.json         seats that are currently empty
  special_districts.json special districts (water control, hospital, children's services...)
  site.json              optional settings (report link, contact email)
  agendas.json           commission agendas and votes (tools/agendas.py), copied as-is
  agendas/<body>/<year>.json  every past commission meeting with votes, copied as-is

Outputs (in site/data/): officials.json, officials.csv, sources.json, meta.json (which also carries the special districts)

Exits with an error if a correction or a hand-added record is invalid, so a
bad edit stops the deploy instead of reaching the public site.
"""
import csv
import io
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

from collector.geo import FLORIDA_COUNTIES, canonical_county, commission_seats
from collector.normalize import (
    normalize_email,
    normalize_party,
    normalize_phone,
    normalize_photo_url,
    normalize_url,
    parse_district,
)
from collector.validate import validate_record

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
SITE_DATA = ROOT / "site" / "data"

LEVELS = ("federal", "state", "county", "municipal")
STALE_DAYS = int(os.environ.get("STALE_DAYS", "30"))

# Seats that exist for each office with a source. A vacancy can leave
# "collected" one or two below "expected".
EXPECTED_SEATS = [
    ("federal", "U.S. Senator", 2),
    ("federal", "U.S. Representative", 28),
    ("state", "Governor", 1),
    ("state", "Lieutenant Governor", 1),
    ("state", "Attorney General", 1),
    ("state", "Chief Financial Officer", 1),
    ("state", "Commissioner of Agriculture", 1),
    ("state", "State Senator", 40),
    ("state", "State Representative", 120),
    ("county", "Supervisor of Elections", 67),
    ("county", "Sheriff", 67),
    ("county", "Clerk of the Circuit Court", 67),
]
NOT_YET_COVERED = [
    "County commissioners in 35 of the 65 counties outside Broward and Miami-Dade: the Florida Association of Counties "
    "directory lists the wrong number of members for them (it keeps some former commissioners), so they are held back",
    "Property appraisers, tax collectors and superintendents outside Broward, Miami-Dade, Escambia, Franklin, Gadsden, Lee, Leon "
    "and Seminole (no statewide list names them; most Supervisors of Elections show office holders through VoterFocus, whose "
    "robots.txt was unavailable when checked, which means it may not be collected)",
    "School boards outside Broward, Miami-Dade, Charlotte, Citrus, Escambia, Holmes, Jackson, Liberty, Orange, Palm Beach and "
    "Sumter (most district websites load their board pages with JavaScript), and school superintendents",
    "Judges outside Broward and Miami-Dade and the 1st, 2nd, 5th and 6th District Courts of Appeal",
    "Mayors and councils of most cities outside Broward and Miami-Dade: 25 of the largest are covered (Tampa, Orlando, "
    "Tallahassee, Lakeland, Pensacola, Sarasota and others); Jacksonville, St. Petersburg, Port St. Lucie, Cape Coral, "
    "Gainesville, Clearwater, Fort Myers, Palm Bay, Ocala, Naples, Delray Beach and Boca Raton are not yet (their pages "
    "couldn't be read or refuse automated requests), nor are the other ~300 smaller municipalities",
    "Broward: Cooper City, Dania Beach and Lauderhill councils; Hallandale Beach, Lauderdale Lakes, Plantation, Sea Ranch Lakes, Sunrise, "
    "West Park and Weston list only their mayor (their websites refuse automated requests or could not be read)",
    "Miami-Dade: Doral, Hialeah, Hialeah Gardens, Indian Creek, Miami Shores, Miami Springs, South Miami and Sunny Isles Beach councils, "
    "the mayors of Miami Lakes and North Miami, and one or two seats in Cutler Bay, Medley, North Miami and West Miami",
    "Board members of most special districts, and special districts outside the South Florida Water Management District's "
    "16 counties (the state's official list refuses automated requests)",
    "Appointed state boards and commissions",
]

BIO_TEXT = {"born", "serving_since", "term_ends", "next_election", "summary", "note"}
BIO_FIELDS = BIO_TEXT | {"previously"}

CSV_COLUMNS = [
    "id", "full_name", "first_name", "middle_name", "last_name", "office_title", "government_level",
    "selection_method", "party", "district", "jurisdiction", "county", "municipality", "counties",
    "phone", "email", "official_website", "photo_url", "verification_status", "last_verified", "source_name", "source_url",
]

REQUIRED = {"full_name", "last_name", "office_title", "jurisdiction"}
TEXT_FIELDS = {"full_name", "first_name", "middle_name", "last_name", "office_title", "jurisdiction", "municipality"}
CORRECTABLE = TEXT_FIELDS | {"party", "district", "phone", "email", "official_website", "photo_url", "selection_method"}
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class PublishError(Exception):
    pass


def load_json(path: Path, default):
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise PublishError(f"{path.name} is not valid JSON (line {exc.lineno}): {exc.msg}") from exc


def _correct(record: dict, fields: dict, record_id: str) -> None:
    where = f"corrections.json, '{record_id}'"
    for name, value in fields.items():
        if name == "note":
            record["correction_note"] = str(value)
            continue
        if name not in CORRECTABLE:
            raise PublishError(f"{where}: '{name}' cannot be corrected. Allowed: {', '.join(sorted(CORRECTABLE))}, note")
        if value in (None, ""):
            if name in REQUIRED:
                raise PublishError(f"{where}: '{name}' cannot be empty")
            record[name] = None
            if name == "district":
                record["district_number"] = None
            continue
        value = str(value).strip()
        if name == "phone":
            clean = normalize_phone(value)
        elif name == "email":
            clean = normalize_email(value)
        elif name == "official_website":
            clean = normalize_url(value)
        elif name == "photo_url":
            clean = normalize_photo_url(value)
        elif name == "party":
            clean = normalize_party(value)
        elif name == "selection_method":
            clean = value if value in ("elected", "appointed", "unknown") else None
        elif name == "district":
            clean, record["district_number"] = parse_district(value)
        else:
            clean = value
        if not clean:
            raise PublishError(f"{where}: {value!r} is not a valid {name.replace('_', ' ')}")
        record[name] = clean
    record["verification_status"] = "corrected"


def _clean_bio(bio: object, where: str) -> dict:
    if not isinstance(bio, dict):
        raise PublishError(f"{where}: bio must be an object")
    clean = {}
    for key, value in bio.items():
        if key not in BIO_FIELDS:
            raise PublishError(f"{where}: unknown bio field '{key}'. Allowed: {', '.join(sorted(BIO_FIELDS))}")
        if key == "previously":
            if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
                raise PublishError(f"{where}: bio.previously must be a list of text")
            clean[key] = [v.strip() for v in value if v.strip()]
        elif isinstance(value, str) and value.strip():
            clean[key] = value.strip()
        elif value is not None:
            raise PublishError(f"{where}: bio.{key} must be text")
    return clean


def _apply_profiles(by_id: dict, profiles: dict, warnings: list[str]) -> None:
    """Fill gaps from data/profiles.json. Values the source published always win."""
    for record_id, profile in profiles.items():
        if record_id.startswith("_"):
            continue
        record = by_id.get(record_id)
        if record is None:
            continue  # profiles are generated for everyone collected; a departed official just has none
        where = f"profiles.json, '{record_id}'"
        for field, clean in (("photo_url", normalize_photo_url), ("phone", normalize_phone), ("email", normalize_email),
                             ("party", normalize_party)):
            if profile.get(field) and not record.get(field):
                record[field] = clean(profile[field])
        if profile.get("bio"):
            record["bio"] = {**_clean_bio(profile["bio"], where), **(record.get("bio") or {})}
        sources = [s for s in profile.get("sources", []) if isinstance(s, dict) and s.get("name")]
        if sources:
            record["bio_sources"] = sources


ELECTION_RECORDS = {"name": "Florida Division of Elections: candidate records",
                    "url": "https://dos.elections.myflorida.com/candidates/downloadcanlist.asp"}


def _apply_tenure(by_id: dict, tenure: dict) -> None:
    """Time in office, earlier offices and next election derived from state election records (tools/derive_tenure.py).
    Fills only bio fields the source left empty; the derivation is kept in record["tenure"] for display."""
    from datetime import date
    for record_id, t in tenure.items():
        record = by_id.get(record_id)
        if record_id.startswith("_") or record is None or not isinstance(t, dict):
            continue
        bio = dict(record.get("bio") or {})
        since = t.get("serving_since") or {}
        if since.get("year") and not bio.get("serving_since"):
            bio["serving_since"] = str(since["year"])
        prev = [f"{p['office']} (elected {p['from']}{'' if p['last_won'] == p['from'] else f'–{p['last_won']}'})"
                for p in t.get("previously") or []]
        if prev and not bio.get("previously"):
            bio["previously"] = prev
        ne = t.get("next_election") or {}
        stated = re.search(r"\b(19|20)\d\d\b", bio.get("next_election") or "")
        if stated and int(stated.group()) <= date.today().year and (ne.get("year") or ne.get("leaving")):
            bio.pop("next_election")  # a stated next election that has already happened is out of date
        if not bio.get("next_election"):
            if ne.get("year") and not ne.get("date"):
                bio["next_election"] = f"{ne['year']}" + (f" (the term ends {ne['term_ends']})" if ne.get("term_ends") else "")
            elif ne.get("year"):
                day = date.fromisoformat(ne["date"])
                text = f"{day:%B} {day.day}, {day.year}" + (" (August primary; nonpartisan)" if "primary" in ne.get("ballot", "") else "")
                bio["next_election"] = text + (" — term-limited; cannot run for this office again" if ne.get("term_limited") else "")
            elif ne.get("leaving"):
                bio["next_election"] = f"Leaving office: the seat was on the {ne['seat_election']} ballot" + (
                    " and they were term-limited" if "term-limited" in ne.get("basis", "") else "")
        if bio:
            record["bio"] = bio
        record["tenure"] = {k: t[k] for k in ("serving_since", "previously", "next_election", "wins_in_office", "match") if k in t}
        sources = [x for x in record.get("bio_sources") or [] if x.get("name") != ELECTION_RECORDS["name"]]
        links = {x.get("link") for x in (since, ne)} | ({"voter id"} if t.get("wins_in_office") else set())
        extra = [ELECTION_RECORDS] if "voter id" in links or t.get("person") else []
        for part in (since, ne):
            if part.get("source") and part["source"] not in {x.get("url") for x in sources + extra}:
                name = "Wikipedia" if "wikipedia.org" in part["source"] else "The official's page"
                extra.append({"name": name, "url": part["source"]})
        record["bio_sources"] = sources + extra


def _apply_photos(by_id: dict, photos: dict) -> None:
    """Portraits found on official pages by tools/find_photos.py, used only where the record has no photo."""
    for record_id, entry in photos.items():
        record = by_id.get(record_id)
        if record_id.startswith("_") or record is None or not isinstance(entry, dict) or record.get("photo_url"):
            continue
        photo = normalize_photo_url(entry.get("photo_url"))
        if photo:
            record["photo_url"] = photo
            record["photo_source_url"] = entry.get("source_url")


def _apply_wikipedia(by_id: dict, wiki: dict) -> None:
    """Last resort, after official sources and profiles: a Commons portrait, a birth date, an article link."""
    for record_id, entry in wiki.items():
        record = by_id.get(record_id)
        if record_id.startswith("_") or record is None or not isinstance(entry, dict):
            continue
        if entry.get("wikipedia_url", "").startswith("https://en.wikipedia.org/"):
            record["wikipedia_url"] = entry["wikipedia_url"]
        if entry.get("photo_url") and not record.get("photo_url"):
            photo = normalize_photo_url(entry["photo_url"])
            credit = entry.get("photo_credit") or {}
            if photo and credit.get("license"):
                record["photo_url"] = photo
                record["photo_credit"] = {k: credit.get(k) for k in ("source", "author", "license", "license_url", "file_url")}
        born = entry.get("born")
        if born and DATE.match(born) and not (record.get("bio") or {}).get("born"):
            record["bio"] = {**(record.get("bio") or {}), "born": born}
            record["bio_sources"] = [*(record.get("bio_sources") or []),
                                     {"name": "Wikidata", "url": "https://www.wikidata.org/"}]


def _apply_districts(records: list[dict], districts: dict) -> None:
    """Give district-based officials the counties their district covers, when their source didn't say."""
    for record in records:
        table = districts.get(record.get("office_title"))
        if not isinstance(table, dict) or record.get("counties") or record.get("county") or record.get("statewide"):
            continue
        found = (table.get("districts") or {}).get(record.get("district") or "")
        if found:
            record["counties"] = [c for c in (canonical_county(n) for n in found) if c]
            record["counties_source"] = table.get("source")


def _vacancies(raw: dict) -> list[dict]:
    out = []
    for index, entry in enumerate(raw.get("vacancies", []), start=1):
        if not entry.get("office_title") or not entry.get("source_url"):
            raise PublishError(f"vacancies.json, entry {index}: office_title and source_url are required")
        counties = [c for c in (canonical_county(n) for n in entry.get("counties") or []) if c]
        out.append({
            "office_title": entry["office_title"], "government_level": entry.get("government_level"),
            "district": entry.get("district"), "seat_label": entry.get("seat_label"),
            "jurisdiction": entry.get("jurisdiction"), "counties": counties,
            "note": entry.get("note"), "source_url": entry["source_url"],
        })
    return out

_FILL = ("party", "phone", "email", "official_website", "photo_url", "district", "district_number", "seat_label",
         "middle_name", "bio")
LEADERSHIP = {"Mayor": 0, "Council President": 0, "Chair": 0, "Vice Mayor": 1, "Deputy Mayor": 1,
              "Council Vice President": 1, "Vice Chair": 1}


def _fill(kept: dict, other: dict) -> None:
    for field in _FILL:
        if not kept.get(field) and other.get(field):
            kept[field] = other[field]


def _person_key(record: dict) -> tuple:
    last = re.sub(r"[^a-z]", "", (record.get("last_name") or "").lower())
    first = (record.get("first_name") or " ")[0].lower()
    if record["government_level"] == "municipal":
        return "municipal", record.get("municipality"), last, first
    if record["office_title"] in SINGLE_SEAT:  # one holder per county, however the sources spell the name
        return "seat", record.get("county"), record["office_title"]
    return "county", record.get("county"), record["office_title"], last, first


SINGLE_SEAT = {"Sheriff", "Clerk of the Circuit Court", "Property Appraiser", "Tax Collector", "Supervisor of Elections",
               "Superintendent of Schools", "County Mayor"}


# Statewide association rosters trail elections; a county's own elections office is preferred over them.
ASSOCIATION = re.compile(r"Association|Operations Corporation", re.I)


def _merge_people(records: list[dict]) -> tuple[list[dict], dict[str, str]]:
    """One person can be listed by two sources: a city's site and the county GIS ("Vice Mayor" vs
    "Commissioner, District 4"), or a statewide association and the county's elections office. Keep one record:
    a leadership title wins, then a county's own source over an association, then the record with a district.
    Returns the records and {dropped id: kept id}."""
    groups: dict[tuple, list[dict]] = {}
    for record in records:
        if record["government_level"] == "municipal" and record.get("municipality") or                 record["government_level"] == "county" and record.get("county") and not record.get("special_district"):
            groups.setdefault(_person_key(record), []).append(record)
    aliases, dropped = {}, set()
    # Same surname and first initial isn't enough ("Derrick Henry" and "Dannette Henry"): split each group into people
    # whose first names match or one begins the other ("Josh" / "Joshua", "A.J." / "A").
    def first(r):
        return re.sub(r"[^a-z]", "", (r.get("first_name") or "").lower())
    people = []
    for group in groups.values():
        clusters: list[list[dict]] = []
        for r in group:
            home = next((c for c in clusters if any(first(r).startswith(first(x)) or first(x).startswith(first(r)) for x in c)), None)
            (home.append(r) if home else clusters.append([r]))
        people += clusters if group and _person_key(group[0])[0] != "seat" else [group]
    for group in people:
        if len(group) < 2:
            continue
        group.sort(key=lambda r: (LEADERSHIP.get(r["office_title"], 9), r["verification_status"] == "manual",
                                  bool(ASSOCIATION.search(r.get("source_name") or "")), not r.get("district")))
        kept = group[0]
        for other in group[1:]:
            _fill(kept, other)
            aliases[other["id"]] = kept["id"]
            dropped.add(id(other))
    return [r for r in records if id(r) not in dropped], aliases


SPECIAL_AREAS = {"mapped", "countywide", "regional"}


def _special_districts(raw: dict) -> list[dict]:
    out, keys = [], set()
    for index, entry in enumerate(raw.get("districts", []), start=1):
        where = f"special_districts.json, entry {index}"
        for field in ("key", "name", "type", "area", "status"):
            if not str(entry.get(field) or "").strip():
                raise PublishError(f"{where}: '{field}' is required")
        if entry["key"] in keys:
            raise PublishError(f"{where}: key '{entry['key']}' is used twice")
        if entry["area"] not in SPECIAL_AREAS:
            raise PublishError(f"{where}: area must be one of {', '.join(sorted(SPECIAL_AREAS))}")
        keys.add(entry["key"])
        sources = [s for s in entry.get("sources", []) if isinstance(s, dict) and normalize_url(s.get("url"))]
        if not sources:
            raise PublishError(f"{where}: at least one source with a link is required")
        out.append({
            "key": entry["key"], "name": entry["name"], "type": entry["type"], "area": entry["area"],
            "county": canonical_county(entry.get("county") or "") if entry.get("county") else None,
            "area_note": entry.get("area_note"), "status": entry["status"], "board": entry.get("board"),
            "phone": normalize_phone(entry.get("phone")), "website": normalize_url(entry.get("website")),
            "note": entry.get("note"), "sources": sources,
        })
    return out


def _standin_mayors(standins: dict, records: list[dict]) -> list[dict]:
    """Wikipedia's mayor for each city with no official source naming its mayor (see tools/wikipedia_mayors.py).

    Clearly labelled as unconfirmed, and dropped automatically once any official source lists the city's mayor
    or the same person under another title."""
    fold = lambda s: (s or "").lower()  # noqa: E731
    official = {}
    for r in records:
        if r.get("municipality"):
            official.setdefault(fold(r["municipality"]), []).append(r)
    out = []
    for row in standins.get("municipalities", []):
        if not row.get("name") or not row.get("municipality"):
            continue
        listed = official.get(fold(row["municipality"]), [])
        if any(r["office_title"].lower() == "mayor" for r in listed):
            continue
        county = canonical_county(row.get("county") or "")
        validated, _ = validate_record({
            "name": row["name"], "office_title": "Mayor", "government_level": "municipal", "selection_method": "unknown",
            "jurisdiction": row["municipality"], "municipality": row["municipality"], "county": county,
            "official_website": row.get("website"), "source_url": row["article"]})
        if validated is None or any(fold(r["last_name"]) == fold(validated.last_name) for r in listed):
            continue
        out.append({"id": validated.record_id, **validated.model_dump(), "source_name": "Wikipedia (not confirmed by the city)",
                    "source_directory_url": standins.get("source"), "verification_status": "unconfirmed"})
    return out


def _districts_from_maps(records: list[dict], seat_maps: dict) -> None:
    """A county commissioner with no district number gets one when the county's own district map names them for
    exactly one district (tools/build_boundaries.py keeps that name as the "member" property)."""
    fold = lambda t: re.sub(r"[^a-z ]", "", (t or "").lower())  # noqa: E731
    named: dict[str, list[tuple[str, str]]] = {}
    for f in seat_maps.get("features", []):
        p = f.get("properties", {})
        if p.get("member") and p.get("district"):
            named.setdefault(p["county"], []).append((p["district"], fold(p["member"]).split()))
    for r in records:
        if r.get("district") or r.get("office_title") != "County Commissioner" or r.get("county") not in named:
            continue
        last = fold(r.get("last_name")).split()
        hits = {d for d, words in named[r["county"]] if last and last[-1] in words}
        if len(hits) == 1:
            r["district"] = hits.pop()
            r.setdefault("seat_label", None)
            r["seat_label"] = r["seat_label"] or f"District {r['district']}"


def _prune_commissions(records: list[dict], seat_maps: dict) -> tuple[list[dict], list[str]]:
    """Drop county commissioners listed only by the counties association when an official county source disagrees:
    the county's own page or elections office lists the commission, or the county's seat map names every district's
    member and this person matched none. Returns (kept records, report lines)."""
    is_cc = lambda r: r.get("office_title") == "County Commissioner"  # noqa: E731
    assoc = lambda r: bool(ASSOCIATION.search(r.get("source_name") or ""))  # noqa: E731
    official = {r["county"] for r in records if is_cc(r) and not assoc(r) and r.get("verification_status") != "unconfirmed"}
    mapped: dict[str, set[str]] = {}
    for f in seat_maps.get("features", []):
        p = f.get("properties", {})
        if p.get("member"):
            mapped.setdefault(p["county"], set()).add(p["district"])
    kept, notes = [], []
    for r in records:
        county = r.get("county")
        full_map = county in mapped and len(mapped[county]) >= commission_seats(county)
        if is_cc(r) and assoc(r) and (county in official or (full_map and not r.get("district"))):
            notes.append(f"{r['full_name']} ({county} County Commissioner) left out: listed only by the counties association, "
                         "and the county's own source names someone else")
            continue
        kept.append(r)
    return kept, notes


def commission_mismatches(records: list[dict]) -> list[dict]:
    """Counties whose commission list doesn't match the board's size in law."""
    counts: dict[str, int] = {}
    for r in records:
        if r.get("office_title") == "County Commissioner" and r.get("county"):
            counts[r["county"]] = counts.get(r["county"], 0) + 1
    return [{"county": c, "listed": n, "seats": commission_seats(c)} for c, n in sorted(counts.items()) if n != commission_seats(c)]


def build(collected: dict, manual: dict, corrections: dict, site: dict, now: datetime, env: dict | None = None,
          profiles: dict | None = None, districts: dict | None = None, vacancies: dict | None = None,
          wikipedia: dict | None = None, special: dict | None = None, links: dict | None = None,
          standins: dict | None = None, seat_maps: dict | None = None, photos: dict | None = None,
          municipal_types: dict | None = None, tenure: dict | None = None):
    env = os.environ if env is None else env
    warnings: list[str] = []
    records: list[dict] = []
    seen: set[str] = set()

    stale_sources = []
    for state in collected.get("sources", {}).values():
        last = state.get("last_successful_collection")
        try:
            age = (now - datetime.fromisoformat(last)).days if last else None
        except ValueError:
            age = None
        if age is not None and age > STALE_DAYS:
            # A source that hasn't worked for a month: its people may have left office, so stop showing them.
            stale_sources.append({"name": state["name"], "url": state["url"], "last_successful_collection": last,
                                  "records_hidden": len(state.get("records", []))})
            continue
        for raw in state.get("records", []):
            record = dict(raw)
            record.update(source_name=state["name"], source_directory_url=state["url"],
                          verification_status="source_verified")
            records.append(record)

    for index, entry in enumerate(manual.get("officials", []), start=1):
        validated, error = validate_record(entry)
        if validated is None:
            raise PublishError(f"manual_officials.json, entry {index}: {error}")
        verified = entry.get("last_verified")
        if verified and not DATE.match(str(verified)):
            raise PublishError(f"manual_officials.json, entry {index}: last_verified must look like 2026-11-10")
        record = {
            "id": validated.record_id, **validated.model_dump(), "last_verified": verified,
            "updated_on": verified, "source_name": entry.get("source_name") or "Added by hand",
            "source_directory_url": None, "verification_status": "manual",
        }
        if entry.get("seat_label"):
            record["seat_label"] = str(entry["seat_label"]).strip()
        if entry.get("bio"):
            record["bio"] = _clean_bio(entry["bio"], f"manual_officials.json, entry {index}")
        records.append(record)

    records.extend(_standin_mayors(standins or {}, records))

    unique = []
    first: dict[str, dict] = {}
    for record in records:
        if record["id"] in seen:
            kept = first[record["id"]]
            if record["verification_status"] == "manual" or kept["verification_status"] == "manual":
                warnings.append(f"'{record['id']}' appears twice; the second copy was skipped")
            if ASSOCIATION.search(kept.get("source_name") or "") and not ASSOCIATION.search(record.get("source_name") or ""):
                # The county's own source outranks a statewide association for the same person and seat.
                _fill(record, kept)
                unique[unique.index(kept)] = record
                first[record["id"]] = record
            else:
                _fill(kept, record)  # two official sources list the same person in the same seat
            continue
        seen.add(record["id"])
        first[record["id"]] = record
        unique.append(record)
    unique, aliases = _merge_people(unique)
    by_id = {r["id"]: r for r in unique}
    by_id.update({alias: by_id[target] for alias, target in aliases.items()})

    _apply_profiles(by_id, profiles or {}, warnings)
    _apply_photos(by_id, photos or {})
    _apply_tenure(by_id, tenure or {})
    _apply_wikipedia(by_id, wikipedia or {})
    _apply_districts(unique, districts or {})
    _districts_from_maps(unique, seat_maps or {})
    unique, dropped = _prune_commissions(unique, seat_maps or {})
    warnings += dropped

    for record_id, fields in corrections.items():
        if record_id.startswith("_"):
            continue  # examples and comments
        if not isinstance(fields, dict):
            raise PublishError(f"corrections.json, '{record_id}': expected an object of field values")
        if record_id not in by_id:
            warnings.append(f"corrections.json: no record with id '{record_id}' (the official may have left office)")
            continue
        _correct(by_id[record_id], fields, record_id)

    special_districts = _special_districts(special or {})
    special_keys = {d["key"] for d in special_districts}
    for record in unique:
        if record.get("special_district") and record["special_district"] not in special_keys:
            raise PublishError(f"'{record['id']}': special_district '{record['special_district']}' is not in special_districts.json")
    kinds = {k.lower(): v for k, v in (municipal_types or {}).items() if not k.startswith("_")}
    for record in unique:
        if record.get("municipality"):
            record["municipality_type"] = kinds.get(record["municipality"].lower())  # city, town or village (Census)
        record.setdefault("correction_note", None)
        record.setdefault("seat_label", None)
        record.setdefault("bio", None)
        record.setdefault("photo_credit", None)
        record.setdefault("wikipedia_url", None)
    unique.sort(key=lambda r: (r["last_name"].lower(), (r.get("first_name") or "").lower(), r["id"]))

    by_level = {level: sum(r["government_level"] == level for r in unique) for level in LEVELS}
    statuses: dict[str, int] = {}
    for record in unique:
        statuses[record["verification_status"]] = statuses.get(record["verification_status"], 0) + 1

    coverage_rows, collected_total, expected_total = [], 0, 0
    for level, title, expected in EXPECTED_SEATS:
        count = sum(r["government_level"] == level and r["office_title"] == title for r in unique)
        coverage_rows.append({"government_level": level, "office_title": title, "collected": count,
                              "expected": expected, "percent": round(min(count / expected, 1) * 100, 1)})
        collected_total += min(count, expected)
        expected_total += expected

    sources = []
    for key, state in collected.get("sources", {}).items():
        sources.append({
            "key": key, "name": state["name"], "url": state["url"], "level": state["level"],
            "status": state.get("status"), "last_attempt": state.get("last_attempt"),
            "last_successful_collection": state.get("last_successful_collection"),
            "records_collected": len(state.get("records", [])), "last_error": state.get("last_error"),
        })
    sources.sort(key=lambda s: (LEVELS.index(s["level"]) if s["level"] in LEVELS else 9, s["name"]))
    successes = [s["last_successful_collection"] for s in sources if s["last_successful_collection"]]

    report_url = (site.get("report_url") or "").strip()
    if not report_url and env.get("GITHUB_REPOSITORY"):
        server = env.get("GITHUB_SERVER_URL", "https://github.com")
        report_url = f"{server}/{env['GITHUB_REPOSITORY']}/issues/new?template=correction.yml"

    generated = now.isoformat(timespec="seconds")
    meta = {
        "generated_at": generated,
        "last_data_update": max(successes) if successes else None,
        "total": len(unique),
        "by_level": by_level,
        "counties": FLORIDA_COUNTIES,
        "coverage": {
            "rows": coverage_rows,
            "tracked_percent": round(collected_total / expected_total * 100, 1),
            "not_yet_covered": NOT_YET_COVERED + [
                f"{s['name']}: not confirmed since {s['last_successful_collection'][:10]}, so its "
                f"{s['records_hidden']} officials are hidden until the source can be read again" for s in stale_sources],
            "stale_sources": stale_sources,
            "explanation": (
                "The percentage counts only offices that have a source. It is not a share of every elected "
                "official in Florida: offices in the 'not yet covered' list are absent until they are added."
            ),
        },
        "county_coverage": county_coverage(unique),
        "commission_mismatches": commission_mismatches(unique),
        "county_links": (links or {}).get("counties", {}),
        "county_coverage_columns": [{"key": k, "label": label} for k, label in COUNTY_OFFICES],
        "vacancies": _vacancies(vacancies or {}),
        "special_districts": special_districts,
        "municipalities": sorted({r["municipality"] for r in unique if r.get("municipality")}),
        "report_url": report_url or None,
        "contact_email": (site.get("contact_email") or "").strip() or None,
    }
    officials = {
        "metadata": {
            "export_timestamp": generated,
            "data_source": "Florida Government Officials Directory, compiled automatically from official government websites, three statewide associations of county officials and, for a few mayors marked unconfirmed, Wikipedia",
            "record_count": len(unique),
            "verification_status": statuses,
            "note": "Empty fields mean the source did not publish that information.",
        },
        "officials": unique,
    }
    return officials, sources, meta, warnings


COUNTY_OFFICES = [("commission", "County commission"), ("Sheriff", "Sheriff"), ("Clerk of the Circuit Court", "Clerk"),
                  ("Property Appraiser", "Property appraiser"), ("Tax Collector", "Tax collector"),
                  ("Supervisor of Elections", "Elections"), ("school", "School board")]


def county_coverage(records: list[dict]) -> list[dict]:
    """Every Florida county has the same core elected offices; this says which ones the directory has for each county,
    so a missing office is visible rather than silently absent."""
    out = []
    for county in FLORIDA_COUNTIES:
        here = [r for r in records if r.get("county") == county and r["government_level"] == "county" and not r.get("special_district")]
        row = {"county": county}
        for key, _label in COUNTY_OFFICES:
            if key == "commission":
                row[key] = sum(1 for r in here if r["office_title"] in ("County Commissioner", "County Council Member"))
            elif key == "school":
                row[key] = sum(1 for r in here if r["office_title"] == "School Board Member")
            else:
                row[key] = int(any(r["office_title"] == key for r in here))
        row["cities"] = len({r["municipality"] for r in records if r.get("county") == county and r.get("municipality")})
        row["complete"] = all(row[k] for k, _ in COUNTY_OFFICES)
        out.append(row)
    return out


def to_csv(records: list[dict]) -> str:
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=CSV_COLUMNS, extrasaction="ignore", lineterminator="\n")
    writer.writeheader()
    for record in records:
        row = {k: ("" if record.get(k) is None else record.get(k)) for k in CSV_COLUMNS}
        row["counties"] = "; ".join(record.get("counties") or [])
        writer.writerow(row)
    return buffer.getvalue()


def publish(data_dir: Path = DATA, out_dir: Path = SITE_DATA, now: datetime | None = None, env: dict | None = None):
    officials, sources, meta, warnings = build(
        load_json(data_dir / "collected.json", {"sources": {}}),
        load_json(data_dir / "manual_officials.json", {"officials": []}),
        load_json(data_dir / "corrections.json", {}),
        load_json(data_dir / "site.json", {}),
        now or datetime.now(timezone.utc),
        env,
        profiles=load_json(data_dir / "profiles.json", {}),
        districts=load_json(data_dir / "districts.json", {}),
        vacancies=load_json(data_dir / "vacancies.json", {}),
        wikipedia=load_json(data_dir / "wikipedia.json", {}),
        special=load_json(data_dir / "special_districts.json", {}),
        links=load_json(data_dir / "county_links.json", {}),
        standins=load_json(data_dir / "wikipedia_mayors.json", {}),
        seat_maps=load_json(ROOT / "site" / "assets" / "boundaries" / "county-commission.json", {}),
        photos=load_json(data_dir / "photos.json", {}),
        municipal_types=load_json(data_dir / "municipal_types.json", {}),
        tenure=load_json(data_dir / "tenure.json", {}),
    )
    out_dir.mkdir(parents=True, exist_ok=True)
    dump = lambda obj: json.dumps(obj, indent=1, ensure_ascii=False) + "\n"  # noqa: E731
    (out_dir / "officials.json").write_text(dump(officials), encoding="utf-8")
    (out_dir / "officials.csv").write_text(to_csv(officials["officials"]), encoding="utf-8")
    (out_dir / "sources.json").write_text(dump(sources), encoding="utf-8")
    (out_dir / "meta.json").write_text(dump(meta), encoding="utf-8")
    # Commission agendas and votes (tools/agendas.py); profiles show "not collected yet" without them.
    agendas = load_json(data_dir / "agendas.json", None)
    if agendas is not None:
        (out_dir / "agendas.json").write_text(json.dumps(agendas, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    # ... and the full history, one file per commission and year (data/agendas/<body>/<year>.json).
    for path in sorted((data_dir / "agendas").glob("*/*.json")):
        target = out_dir / "agendas" / path.parent.name / path.name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(path.read_bytes())
    return officials, warnings


def main() -> None:
    try:
        officials, warnings = publish()
    except PublishError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
    for warning in warnings:
        print(f"Warning: {warning}")
    print(f"Published {officials['metadata']['record_count']} records to site/data/")


if __name__ == "__main__":
    main()
