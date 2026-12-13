"""Import the action agendas you opened (data/inbox/) into the voting history.

Each accessible action agenda in the inbox is read by the reader for its government. A meeting is
imported whole or not at all:

  * every item must be read cleanly, and the outcomes read must match the outcome lines on the page;
  * a page with zero readable items is a failure, never "no votes this month";
  * anything else goes to the review list (data/inbox/review.json) and nothing from it is published.

Accepted pages are kept as the record in data/minutes/<client>/<meeting>.html with their sidecar, and
the meeting is written to data/agendas/<body>/<year>.json with where it came from and when it was saved.
Importing the same meeting again replaces it. Exit status: 0 imported (or nothing to do), 2 something
needs review, 3 pages are waiting for a reader that isn't built yet.

    python3 tools/import_minutes.py                              # pages saved on this Mac (data/inbox/)
    python3 tools/import_minutes.py --inbox data/saved-pages     # pages the userscript saved to GitHub
"""
from __future__ import annotations

import json
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
from agendas import History  # noqa: E402

INBOX = ROOT / "data" / "inbox"
RECORD = ROOT / "data" / "minutes"
HISTORY = ROOT / "data" / "agendas"
SUMMARY = ROOT / "data" / "agendas.json"
BODIES = {
    "broward": {"key": "broward-county", "label": "Broward County Commission", "county": "Broward", "level": "county",
                "calendar_url": "https://broward.legistar.com/Calendar.aspx"},
    "fortlauderdale": {"key": "fort-lauderdale", "label": "Fort Lauderdale City Commission", "county": "Broward",
                       "municipality": "Fort Lauderdale", "level": "municipal",
                       "calendar_url": "https://fortlauderdale.legistar.com/Calendar.aspx"},
}


class Unreadable(Exception):
    """The page can't be imported as a whole meeting; the message says why."""


# client -> reader(html, sidecar) -> meeting dict in the data/agendas format. Readers are written against
# real saved pages (tests/fixtures/minutes/) and must raise Unreadable rather than guess.
def _broward(page: str, sidecar: dict) -> dict:
    import minutes_broward
    try:
        return minutes_broward.read(page, sidecar)
    except minutes_broward.Unread as exc:
        raise Unreadable(str(exc)) from exc


READERS: dict = {"broward": _broward}


def pending(inbox: Path = INBOX) -> list[tuple[str, Path, dict]]:
    out = []
    for page in sorted(inbox.glob("*-MADA-*.html")):
        sidecar_path = page.with_suffix(".json")
        sidecar = json.loads(sidecar_path.read_text(encoding="utf-8")) if sidecar_path.exists() else {}
        out.append((page.name.split("-MADA-")[0], page, sidecar))
    return out


def check_meeting(meeting: dict) -> None:
    items = meeting.get("items") or []
    if not items:
        raise Unreadable("no items could be read from this page")
    unread = [i for i in items if i.get("unread")]
    if unread:
        raise Unreadable(f"{len(unread)} item(s) couldn't be read cleanly, e.g. #{unread[0].get('number') or '?'}")
    expected = meeting.pop("_outcome_lines", None)
    read = sum(1 for i in items if i.get("result"))
    if expected is not None and expected != read:
        raise Unreadable(f"the page has {expected} outcome lines but {read} outcomes were read")


def update_summary(client: str, history: History, summary_path: Path = SUMMARY) -> None:
    spec = BODIES[client]
    summary = json.loads(summary_path.read_text(encoding="utf-8")) if summary_path.exists() else {"bodies": []}
    bodies = [b for b in summary.get("bodies", []) if b.get("key") != spec["key"]]
    old = next((b for b in summary.get("bodies", []) if b.get("key") == spec["key"]), {})
    every = [m for y in history.years.values() for m in y.values()]
    upcoming = [m for m in old.get("meetings", []) if m.get("date", "") >= datetime.now().strftime("%Y-%m-%d")]
    entry = {**spec, "history": history.summary(), "meetings": upcoming + history.latest(8), "source": "saved from the browser"}
    if every:
        entry["saved_through"] = max(m["date"] for m in every)
        entry["last_saved"] = max(m.get("saved_at", "") for m in every)
    bodies.append(entry)
    summary.update({"bodies": bodies, "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")})
    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    import argparse
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--inbox", type=Path, help="folder of saved pages (default data/inbox/; GitHub uses data/saved-pages/)")
    inbox = parser.parse_args(argv).inbox or INBOX
    todo = pending(inbox)
    if not todo:
        print(f"Nothing new in {inbox}.")
        return 0
    imported, review, waiting = [], [], []
    histories: dict[str, History] = {}
    for client, page, sidecar in todo:
        reader = READERS.get(client)
        if reader is None:
            waiting.append(page.name)
            continue
        try:
            meeting = reader(page.read_text(encoding="utf-8", errors="replace"), sidecar)
            check_meeting(meeting)
        except Unreadable as exc:
            review.append({"page": page.name, "url": sidecar.get("url", ""), "problem": str(exc)})
            continue
        meeting.update({"saved_from": sidecar.get("url", ""), "saved_at": sidecar.get("saved_at", ""), "flagged": 0})
        history = histories.setdefault(client, History(HISTORY / BODIES[client]["key"]))
        history.put(meeting)
        (RECORD / client).mkdir(parents=True, exist_ok=True)
        ident = page.stem.split("-")[-1]
        shutil.move(str(page), RECORD / client / f"{ident}.html")
        if page.with_suffix(".json").exists():
            shutil.move(str(page.with_suffix(".json")), RECORD / client / f"{ident}.json")
        imported.append(f"{client} {meeting.get('date')} ({len(meeting['items'])} items)")
    for client, history in histories.items():
        history.save()
        update_summary(client, history, SUMMARY)
    (inbox / "review.json").write_text(json.dumps(review, indent=1) + "\n", encoding="utf-8")
    for line in imported:
        print("imported", line)
    for r in review:
        print("needs review:", r["page"], "-", r["problem"])
    if waiting:
        print(f"{len(waiting)} page(s) saved and waiting for the reader to be built: {', '.join(waiting[:5])}")
    return 2 if review else 3 if waiting and not imported else 0


if __name__ == "__main__":
    sys.exit(main())
