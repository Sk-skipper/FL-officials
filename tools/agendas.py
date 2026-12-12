"""Commission agendas and votes, from each government's Legistar system.

Broward County and the City of Fort Lauderdale publish their meetings, agenda items and roll-call
votes through Legistar's public Web API (webapi.legistar.com). This script reads recent and upcoming
meetings of each commission and writes data/agendas.json, which publish copies to the site; each
commissioner's profile then lists what is on the agenda and how they voted.

    python tools/agendas.py                 # every body in BODIES
    python tools/agendas.py --days 60       # look back 60 days instead of 120
    python tools/agendas.py --only fort-lauderdale

Finished meetings already in data/agendas.json are reused rather than fetched again, so daily runs
are quick. Votes are recorded as Legistar publishes them; nothing is inferred.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote

import requests

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from collector.scrapers.registry import user_agent  # noqa: E402

OUT = ROOT / "data" / "agendas.json"
API = "https://webapi.legistar.com/v1"

# Which Legistar body is each commission. `body` is matched against the body names the API lists.
BODIES = [
    {"key": "broward-county", "client": "broward", "label": "Broward County Commission",
     "body": r"^County Commission$", "county": "Broward", "level": "county"},
    {"key": "fort-lauderdale", "client": "fortlauderdale", "label": "Fort Lauderdale City Commission",
     "body": r"^City Commission\b", "county": "Broward", "municipality": "Fort Lauderdale", "level": "municipal"},
]

PAST_MEETINGS = 8      # finished meetings kept per body
TITLE_LIMIT = 360      # agenda item titles can run to pages; keep the start
PAUSE = 0.25           # seconds between requests: be gentle with the county's server


class Legistar:
    def __init__(self, client: str, session: requests.Session | None = None):
        self.client = client
        self.session = session or requests.Session()
        self.session.headers.update({"User-Agent": user_agent(), "Accept": "application/json"})

    def get(self, path: str, query: str = "") -> list | dict:
        url = f"{API}/{self.client}/{path}" + (f"?{query}" if query else "")
        for attempt in range(3):
            response = self.session.get(url, timeout=45)
            if response.status_code in (429, 500, 502, 503, 504) and attempt < 2:
                time.sleep(3 * (attempt + 1))
                continue
            response.raise_for_status()
            time.sleep(PAUSE)
            return response.json()
        return []


def _day(value: str | None) -> str | None:
    return value[:10] if value else None


def _clean(text: str | None, limit: int | None = None) -> str:
    text = re.sub(r"\s+", " ", (text or "")).strip()
    if limit and len(text) > limit:
        text = text[: limit - 1].rsplit(" ", 1)[0] + "…"
    return text


def item_record(item: dict, votes: list[dict]) -> dict:
    record = {
        "number": _clean(item.get("EventItemAgendaNumber")),
        "file": _clean(item.get("EventItemMatterFile")),
        "title": _clean(item.get("EventItemTitle") or item.get("EventItemMatterName"), TITLE_LIMIT),
        "type": _clean(item.get("EventItemMatterType")),
        "action": _clean(item.get("EventItemActionName")),
        "result": _clean(item.get("EventItemPassedFlagName")),
        "mover": _clean(item.get("EventItemMover")),
        "seconder": _clean(item.get("EventItemSeconder")),
        "tally": _clean(item.get("EventItemTally")),
        "consent": bool(item.get("EventItemConsent")),
        "votes": [{"name": _clean(v.get("VotePersonName")), "vote": _clean(v.get("VoteValueName"))}
                  for v in sorted(votes, key=lambda v: v.get("VoteSort") or 0) if v.get("VotePersonName")],
    }
    if item.get("EventItemMatterId"):
        record["matter_id"] = item["EventItemMatterId"]
    return {k: v for k, v in record.items() if v not in ("", [], False)}


def meeting_record(event: dict, items: list[dict], client: str) -> dict:
    record = {
        "id": event["EventId"],
        "date": _day(event.get("EventDate")),
        "time": _clean(event.get("EventTime")),
        "body": _clean(event.get("EventBodyName")),
        "location": _clean(event.get("EventLocation")),
        "agenda_status": _clean(event.get("EventAgendaStatusName")),
        "minutes_status": _clean(event.get("EventMinutesStatusName")),
        "agenda_url": event.get("EventAgendaFile") or "",
        "minutes_url": event.get("EventMinutesFile") or "",
        "video_url": event.get("EventVideoPath") or "",
        "page_url": event.get("EventInSiteURL") or f"https://{client}.legistar.com/Calendar.aspx",
        "items": items,
    }
    return {k: v for k, v in record.items() if v not in ("", None) or k == "items"}


def _is_agenda_item(item: dict) -> bool:
    """Skip section headings ("CONSENT AGENDA", "CALL TO ORDER"): real items carry a file number or an action."""
    return bool(item.get("EventItemMatterFile") or item.get("EventItemActionName") or item.get("EventItemPassedFlagName"))


def collect_body(spec: dict, api: Legistar, previous: dict, days: int, today: date) -> dict:
    pattern = re.compile(spec["body"], re.I)
    every = api.get("bodies")
    bodies = [b for b in every if pattern.search(b.get("BodyName") or "")]
    if not bodies:
        names = ", ".join(sorted({b.get("BodyName") or "" for b in every})[:40])
        raise RuntimeError(f"no Legistar body matches {spec['body']!r}; the bodies listed are: {names}")
    body_ids = {b["BodyId"] for b in bodies}
    start, end = today - timedelta(days=days), today + timedelta(days=45)
    query = (f"$filter=EventDate ge datetime'{start.isoformat()}' and EventDate lt datetime'{end.isoformat()}'"
             "&$orderby=EventDate desc")
    events = [e for e in api.get("events", quote(query, safe="=&$'")) if e.get("EventBodyId") in body_ids]
    upcoming = sorted((e for e in events if _day(e["EventDate"]) >= today.isoformat()), key=lambda e: e["EventDate"])
    past = [e for e in events if _day(e["EventDate"]) < today.isoformat()][:PAST_MEETINGS]

    kept = {m["id"]: m for m in previous.get("meetings", [])}
    meetings = []
    for event in upcoming[:3] + past:
        old = kept.get(event["EventId"])
        finished = _day(event["EventDate"]) < today.isoformat()
        if old and finished and old.get("minutes_status") == "Final" and event.get("EventMinutesStatusName") == "Final":
            meetings.append(old)
            continue
        raw = api.get(f"events/{event['EventId']}/eventitems", "AgendaNote=1&MinutesNote=1&Attachments=0")
        items = []
        for item in sorted(raw, key=lambda i: i.get("EventItemAgendaSequence") or 0):
            if not _is_agenda_item(item):
                continue
            votes = []
            if finished and item.get("EventItemPassedFlagName"):
                votes = api.get(f"eventitems/{item['EventItemId']}/votes")
            items.append(item_record(item, votes))
        meetings.append(meeting_record(event, items, spec["client"]))
        print(f"  {spec['label']}: {meetings[-1]['date']} — {len(items)} items", file=sys.stderr)

    meetings.sort(key=lambda m: m["date"] or "", reverse=True)
    out = {k: spec[k] for k in ("key", "label", "county", "municipality", "level") if k in spec}
    out["calendar_url"] = f"https://{spec['client']}.legistar.com/Calendar.aspx"
    out["meetings"] = meetings
    return out


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--days", type=int, default=120, help="how far back to look for meetings")
    parser.add_argument("--only", default="", help="comma-separated body keys")
    args = parser.parse_args(argv)

    previous = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {"bodies": []}
    old_by_key = {b["key"]: b for b in previous.get("bodies", [])}
    only = {k.strip() for k in args.only.split(",") if k.strip()}
    today = date.today()
    bodies, failures = [], 0
    for spec in BODIES:
        if only and spec["key"] not in only:
            if spec["key"] in old_by_key:
                bodies.append(old_by_key[spec["key"]])
            continue
        print(f"{spec['label']}…", file=sys.stderr)
        try:
            bodies.append(collect_body(spec, Legistar(spec["client"]), old_by_key.get(spec["key"], {}), args.days, today))
        except Exception as exc:  # one body failing keeps the other, and keeps its last good data
            failures += 1
            print(f"  Could not read {spec['label']}: {exc}", file=sys.stderr)
            if spec["key"] in old_by_key:
                bodies.append(old_by_key[spec["key"]])

    payload = {"generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "source": "Legistar Web API", "bodies": bodies}
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"Wrote {OUT.relative_to(ROOT)}: " + ", ".join(f"{b['label']} {len(b['meetings'])} meetings" for b in bodies), file=sys.stderr)
    return 1 if failures and not bodies else 0


if __name__ == "__main__":
    sys.exit(main())
