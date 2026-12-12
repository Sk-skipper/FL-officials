"""Commission agendas and votes, from each government's Legistar system.

Broward County and the City of Fort Lauderdale publish their meetings, agenda items, attendance and
roll-call votes through Legistar's public Web API (webapi.legistar.com). This script keeps:

  data/agendas.json                 upcoming meetings and the latest few, for every profile
  data/agendas/<body>/<year>.json   every finished meeting, item by item, with votes (the history)

publish copies both into the site.

    python tools/agendas.py                    # daily: refresh recent meetings, fill in some history
    python tools/agendas.py --backfill 100000  # fetch the whole history now (can take an hour or more;
                                               # stop with Ctrl+C any time, what's fetched is kept)
    python tools/agendas.py --only fort-lauderdale

Each run also fetches up to --backfill older meetings that aren't stored yet (newest first, back to
each body's `since` date), so the history fills in by itself over a few days of scheduled runs.
Finished meetings with final minutes are never fetched twice.

Votes are recorded as Legistar publishes them. One thing is derived: an item the minutes record as
passing unanimously (a tally such as 9-0, or "unanimously" in the action) is marked `unanimous`, and
the site counts it as a yes from every member the meeting's roll call lists as present.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote

import requests

ROOT = Path(__file__).resolve().parents[1]

DATA = ROOT / "data"
API = "https://webapi.legistar.com/v1"
# Legistar's API CDN answers 403 to any User-Agent containing a web address,
# so this one carries the name and purpose without the URL.
LEGISTAR_UA = "FloridaOfficialsDirectoryBot/1.0 (FL-officials; public records collector)"

# Which Legistar body is each commission. `body` is matched against the body names the API lists;
# `since` is how far back the history goes (Broward's Legistar records start in August 2019).
BODIES = [
    {"key": "broward-county", "client": "broward", "label": "Broward County Commission",
     "body": r"^County Commission$", "county": "Broward", "level": "county", "since": "2019-08-01"},
    {"key": "fort-lauderdale", "client": "fortlauderdale", "label": "Fort Lauderdale City Commission",
     "body": r"^City Commission\b", "county": "Broward", "municipality": "Fort Lauderdale", "level": "municipal",
     "since": "2015-01-01"},
]

LATEST = 8             # finished meetings repeated in data/agendas.json
TITLE_LIMIT = 300      # agenda item titles can run to pages; keep the start
PAUSE = 0.25           # seconds between requests: be gentle with the county's server
PRESENT = re.compile(r"^(present|here|yes|attend)", re.I)


class Legistar:
    def __init__(self, client: str, session: requests.Session | None = None, pause: float = PAUSE):
        self.client = client
        self.pause = pause
        self.session = session or requests.Session()
        self.session.headers.update({"User-Agent": LEGISTAR_UA, "Accept": "application/json"})

    def get(self, path: str, query: str = "") -> list | dict:
        # Some governments require an API token from their clerk: set LEGISTAR_TOKEN_<CLIENT> (e.g.
        # LEGISTAR_TOKEN_BROWARD) or LEGISTAR_TOKEN, locally or as a GitHub Actions secret.
        token = os.environ.get(f"LEGISTAR_TOKEN_{self.client.upper()}") or os.environ.get("LEGISTAR_TOKEN", "")
        if token:
            query = f"{query}&token={quote(token)}" if query else f"token={quote(token)}"
        url = f"{API}/{self.client}/{path}" + (f"?{query}" if query else "")
        for attempt in range(3):
            response = self.session.get(url, timeout=45)
            if response.status_code in (429, 500, 502, 503, 504) and attempt < 2:
                time.sleep(3 * (attempt + 1))
                continue
            if response.status_code in (401, 403):  # not retried: asking again won't change the answer
                how = "a token is set" if token else f"no token is set (LEGISTAR_TOKEN_{self.client.upper()})"
                raise PermissionError(f"Legistar refused access ({response.status_code}) for {self.client}/{path}; {how}")
            if not response.ok:  # never print the token: report the path, not the full address
                raise requests.HTTPError(f"Legistar answered {response.status_code} for {self.client}/{path}")
            time.sleep(self.pause)
            return response.json()
        return []


def _day(value: str | None) -> str:
    return (value or "")[:10]


def _clean(text: str | None, limit: int | None = None) -> str:
    text = re.sub(r"\s+", " ", (text or "")).strip()
    if limit and len(text) > limit:
        text = text[: limit - 1].rsplit(" ", 1)[0] + "…"
    return text


def _unanimous(item: dict) -> bool:
    if not re.match(r"pass|adopt|approv|carried", item.get("EventItemPassedFlagName") or "", re.I):
        return False
    if re.fullmatch(r"\s*\d+\s*-\s*0\s*", item.get("EventItemTally") or ""):
        return True
    notes = " ".join(_clean(item.get(k)) for k in ("EventItemActionText", "EventItemMinutesNote", "EventItemActionName"))
    return bool(re.search(r"\bunanimous", notes, re.I))


NOTE_LIMIT = 600       # the clerk's note on what happened (amendments, who left the room...)


def item_record(item: dict, votes: list[dict], client: str = "") -> dict:
    matter = item.get("EventItemMatterId")
    record = {
        "number": _clean(item.get("EventItemAgendaNumber")),
        "file": _clean(item.get("EventItemMatterFile")),
        "title": _clean(item.get("EventItemTitle") or item.get("EventItemMatterName"), TITLE_LIMIT),
        "type": _clean(item.get("EventItemMatterType")),
        "status": _clean(item.get("EventItemMatterStatus")),
        "action": _clean(item.get("EventItemActionName")),
        "action_text": _clean(item.get("EventItemActionText"), NOTE_LIMIT),
        "note": _clean(item.get("EventItemMinutesNote"), NOTE_LIMIT),
        # Legistar's permanent link to the item's legislation page (staff report, attachments, history)
        "url": f"https://{client}.legistar.com/gateway.aspx?m=l&id=/matter.aspx?key={matter}" if matter and client else "",
        "result": _clean(item.get("EventItemPassedFlagName")),
        "mover": _clean(item.get("EventItemMover")),
        "seconder": _clean(item.get("EventItemSeconder")),
        "tally": _clean(item.get("EventItemTally")),
        "consent": bool(item.get("EventItemConsent")),
        "unanimous": not votes and _unanimous(item),
        # name -> vote, in the order the clerk lists them
        "votes": {_clean(v["VotePersonName"]): _clean(v.get("VoteValueName"))
                  for v in sorted(votes, key=lambda v: v.get("VoteSort") or 0) if v.get("VotePersonName")},
    }
    return {k: v for k, v in record.items() if v not in ("", {}, False)}


def meeting_record(event: dict, items: list[dict], attendance: dict, client: str) -> dict:
    record = {
        "id": event["EventId"],
        "date": _day(event.get("EventDate")),
        "time": _clean(event.get("EventTime")),
        "body": _clean(event.get("EventBodyName")),
        "location": _clean(event.get("EventLocation")),
        "minutes_status": _clean(event.get("EventMinutesStatusName")),
        "agenda_url": event.get("EventAgendaFile") or "",
        "minutes_url": event.get("EventMinutesFile") or "",
        "video_url": event.get("EventVideoPath") or "",
        "page_url": event.get("EventInSiteURL") or f"https://{client}.legistar.com/Calendar.aspx",
        "attendance": attendance,
        "items": items,
    }
    return {k: v for k, v in record.items() if v not in ("", None, {}) or k == "items"}


def _is_agenda_item(item: dict) -> bool:
    """Skip section headings ("CONSENT AGENDA", "CALL TO ORDER"): real items carry a file number or an action."""
    return bool(item.get("EventItemMatterFile") or item.get("EventItemActionName") or item.get("EventItemPassedFlagName"))


def fetch_meeting(api: Legistar, event: dict, client: str, today: str) -> dict:
    finished = _day(event["EventDate"]) < today
    raw = api.get(f"events/{event['EventId']}/eventitems", "AgendaNote=1&MinutesNote=1&Attachments=0")
    items, attendance = [], {}
    for item in sorted(raw, key=lambda i: i.get("EventItemAgendaSequence") or 0):
        if finished and item.get("EventItemRollCallFlag") == 1:
            for call in api.get(f"eventitems/{item['EventItemId']}/rollcalls"):
                if call.get("RollCallPersonName"):
                    attendance[_clean(call["RollCallPersonName"])] = _clean(call.get("RollCallValueName"))
            continue
        if not _is_agenda_item(item):
            continue
        votes = api.get(f"eventitems/{item['EventItemId']}/votes") if finished and item.get("EventItemPassedFlagName") else []
        items.append(item_record(item, votes, client))
    return meeting_record(event, items, attendance, client)


def list_events(api: Legistar, body_ids: set[int], start: str, end: str) -> list[dict]:
    """Every meeting of these bodies between two dates, newest first (Legistar pages at 1000 rows)."""
    ids = " or ".join(f"EventBodyId eq {i}" for i in sorted(body_ids))
    found, skip = [], 0
    while True:
        query = (f"$filter=EventDate ge datetime'{start}' and EventDate lt datetime'{end}' and ({ids})"
                 f"&$orderby=EventDate desc&$top=1000&$skip={skip}")
        page = api.get("events", quote(query, safe="=&$'()"))
        found += [e for e in page if e.get("EventBodyId") in body_ids]
        if len(page) < 1000:
            return found
        skip += 1000


class History:
    """data/agendas/<body>/<year>.json: finished meetings, one file per calendar year."""

    def __init__(self, folder: Path):
        self.folder = folder
        self.years: dict[str, dict[int, dict]] = {}
        self.changed: set[str] = set()
        for path in sorted(folder.glob("*.json")) if folder.exists() else []:
            payload = json.loads(path.read_text(encoding="utf-8"))
            self.years[path.stem] = {m["id"]: m for m in payload.get("meetings", [])}

    def get(self, event_id: int) -> dict | None:
        return next((y[event_id] for y in self.years.values() if event_id in y), None)

    def put(self, meeting: dict) -> None:
        year = meeting["date"][:4]
        self.years.setdefault(year, {})[meeting["id"]] = meeting
        self.changed.add(year)

    def latest(self, count: int) -> list[dict]:
        every = [m for y in self.years.values() for m in y.values()]
        return sorted(every, key=lambda m: m["date"], reverse=True)[:count]

    def summary(self) -> list[dict]:
        return [{"year": y, "meetings": len(ms), "items": sum(len(m.get("items", [])) for m in ms.values())}
                for y, ms in sorted(self.years.items(), reverse=True)]

    def save(self) -> None:
        self.folder.mkdir(parents=True, exist_ok=True)
        for year in self.changed:
            meetings = sorted(self.years[year].values(), key=lambda m: m["date"], reverse=True)
            (self.folder / f"{year}.json").write_text(
                json.dumps({"year": year, "meetings": meetings}, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def collect_body(spec: dict, api: Legistar, history: History, days: int, backfill: int, today: date,
                 deadline: float | None = None) -> dict:
    pattern = re.compile(spec["body"], re.I)
    every = api.get("bodies")
    bodies = [b for b in every if pattern.search(b.get("BodyName") or "")]
    if not bodies:
        names = ", ".join(sorted({b.get("BodyName") or "" for b in every})[:40])
        raise RuntimeError(f"no Legistar body matches {spec['body']!r}; the bodies listed are: {names}")
    body_ids = {b["BodyId"] for b in bodies}
    now = today.isoformat()
    events = list_events(api, body_ids, spec.get("since", "2019-01-01"), (today + timedelta(days=45)).isoformat())
    upcoming = sorted((e for e in events if _day(e["EventDate"]) >= now), key=lambda e: e["EventDate"])[:3]
    past = [e for e in events if _day(e["EventDate"]) < now]
    recent_cutoff = (today - timedelta(days=days)).isoformat()

    def settled(event: dict) -> bool:
        stored = history.get(event["EventId"])
        return bool(stored) and (stored.get("minutes_status") == "Final" or _day(event["EventDate"]) < recent_cutoff)

    recent = [e for e in past if _day(e["EventDate"]) >= recent_cutoff and not settled(e)]
    older = [e for e in past if _day(e["EventDate"]) < recent_cutoff and not history.get(e["EventId"])][:backfill]
    for n, event in enumerate(recent + older):
        if deadline and n >= len(recent) and time.monotonic() > deadline:
            print(f"  {spec['label']}: time is up; the rest of the history waits for the next run", file=sys.stderr)
            break
        meeting = fetch_meeting(api, event, spec["client"], now)
        history.put(meeting)
        if n % 10 == 9:
            history.save()  # an interrupted run keeps what it fetched
        print(f"  {spec['label']}: {meeting['date']} — {len(meeting['items'])} items", file=sys.stderr)
    missing = sum(1 for e in past if not history.get(e["EventId"]))

    coming = [fetch_meeting(api, e, spec["client"], now) for e in upcoming]
    out = {k: spec[k] for k in ("key", "label", "county", "municipality", "level", "since") if k in spec}
    out["calendar_url"] = f"https://{spec['client']}.legistar.com/Calendar.aspx"
    out["history"] = history.summary()
    out["history_missing"] = missing  # older meetings not fetched yet; later runs fill them in
    out["meetings"] = coming + history.latest(LATEST)
    return out


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--days", type=int, default=120, help="re-check meetings this recent whose minutes aren't final")
    parser.add_argument("--backfill", type=int, default=25, help="older meetings to add to the history this run")
    parser.add_argument("--only", default="", help="comma-separated body keys")
    parser.add_argument("--pause", type=float, default=PAUSE, help="seconds between requests")
    parser.add_argument("--minutes", type=float, default=0, help="stop adding history after this long (0: no limit)")
    args = parser.parse_args(argv)

    summary_path = DATA / "agendas.json"
    previous = json.loads(summary_path.read_text(encoding="utf-8")) if summary_path.exists() else {"bodies": []}
    old_by_key = {b["key"]: b for b in previous.get("bodies", [])}
    only = {k.strip() for k in args.only.split(",") if k.strip()}
    bodies, failures = [], 0
    deadline = time.monotonic() + args.minutes * 60 if args.minutes else None
    for spec in BODIES:
        if only and spec["key"] not in only:
            if spec["key"] in old_by_key:
                bodies.append(old_by_key[spec["key"]])
            continue
        print(f"{spec['label']}…", file=sys.stderr)
        history = History(DATA / "agendas" / spec["key"])
        try:
            left = [b for b in BODIES[BODIES.index(spec):] if not only or b["key"] in only]
            share = time.monotonic() + (deadline - time.monotonic()) / len(left) if deadline else None  # time split fairly
            bodies.append(collect_body(spec, Legistar(spec["client"], pause=args.pause), history, args.days, args.backfill, date.today(), share))
        except KeyboardInterrupt:
            print("  Stopped; keeping what was fetched.", file=sys.stderr)
            history.save()
            raise
        except Exception as exc:  # one body failing keeps the other, and keeps its last good data
            failures += 1
            print(f"  Could not read {spec['label']}: {exc}", file=sys.stderr)
            if spec["key"] in old_by_key:
                bodies.append(old_by_key[spec["key"]])
        history.save()

    payload = {"generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "source": "Legistar Web API", "bodies": bodies}
    summary_path.write_text(json.dumps(payload, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for b in bodies:
        stored = sum(y["meetings"] for y in b.get("history", []))
        print(f"{b['label']}: {stored} meetings in the history"
              + (f", {b['history_missing']} older ones still to fetch" if b.get("history_missing") else ""), file=sys.stderr)
    return 1 if failures and not bodies else 0


if __name__ == "__main__":
    sys.exit(main())
