"""Open the meetings the site doesn't have yet, up to 20 at a time, as tabs in your browser.

It reads the Legistar calendar pages you opened (saved in data/inbox/ by the userscript), picks the
meetings whose accessible action agenda isn't in the inbox or the voting history yet, and opens at most
20 of them in Edge. You click, you're there; the userscript saves each tab as it loads and closes it.
Click again for the next 20. It never fetches pages itself.

    python3 tools/open_missing.py                 # Broward and Fort Lauderdale
    python3 tools/open_missing.py --list          # show what's missing without opening anything
"""
from __future__ import annotations

import argparse
import html
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INBOX = ROOT / "data" / "inbox"
SAVED = ROOT / "data" / "saved-pages"     # pages the userscript saved to GitHub
RECORD = ROOT / "data" / "minutes"
HISTORY = ROOT / "data" / "agendas"
BATCH = 20
TAG = "#fl-officials"  # tells the userscript it may close the tab once it's saved
BROWSER = "Microsoft Edge"
HOSTS = {"broward": "broward.legistar.com", "fortlauderdale": "fortlauderdale.legistar.com"}
BODY_KEYS = {"broward": "broward-county", "fortlauderdale": "fort-lauderdale"}
MINUTES_LINK = re.compile(r'href="(View\.ashx\?M=MADA&(?:amp;)?ID=(\d+)[^"]*)"', re.I)
ROW_DATE = re.compile(r'<td class="rgSorted">\s*(\d{1,2}/\d{1,2}/\d{4})\s*</td>')
# Only the commission's own meetings: Fort Lauderdale's calendar also lists boards (pension, CRA...).
BODY = {"broward": re.compile(r"^County Commission$", re.I), "fortlauderdale": re.compile(r"^City Commission\b", re.I)}


def row_body(row: str) -> str:
    first = row.split(">", 1)[-1].split("</td>", 1)[0]
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", first))).strip()


def minutes_links(page: str, host: str, body: re.Pattern | None = None) -> list[tuple[str, str, str]]:
    """(meeting id, date as M/D/YYYY or '', absolute URL) for every action agenda linked from a calendar page."""
    out, seen = [], set()
    for row in re.split(r"<tr class=\"rg(?:Alt)?Row\"", page)[1:]:
        if body and not body.search(row_body(row)):
            continue
        date = (ROW_DATE.search(row) or [None, ""])[1]
        for href, ident in MINUTES_LINK.findall(row):
            if ident not in seen:
                seen.add(ident)
                out.append((ident, date, f"https://{host}/{html.unescape(href)}"))
    return out


def known_ids(client: str, inbox: Path = INBOX, history: Path = HISTORY, extra: tuple[Path, ...] = ()) -> set[str]:
    ids = {p.stem.split("-")[-1] for folder in (inbox, *extra) for p in folder.glob(f"{client}-MADA-*.html")}
    ids |= {p.stem for p in (RECORD / client).glob("*.html")} if extra else set()
    for path in (history / BODY_KEYS[client]).glob("*.json"):
        try:
            for m in json.loads(path.read_text(encoding="utf-8")).get("meetings", []):
                for key in ("legistar_id", "id"):
                    if m.get(key):
                        ids.add(str(m[key]))
        except (OSError, ValueError):
            continue
    return ids


def missing(inbox: Path = INBOX, history: Path = HISTORY, extra: tuple[Path, ...] = ()) -> list[tuple[str, str, str, str]]:
    """(client, meeting id, date, URL), newest calendar pages first, without duplicates."""
    out, seen = [], set()
    pages = sorted((p for folder in (inbox, *extra) for p in folder.glob("*-calendar-*.html")),
                   key=lambda p: p.stat().st_mtime, reverse=True)
    for page in pages:
        client = page.name.split("-calendar-")[0]
        if client not in HOSTS:
            continue
        have = known_ids(client, inbox, history, extra)
        for ident, date, url in minutes_links(page.read_text(encoding="utf-8", errors="replace"), HOSTS[client], BODY[client]):
            if ident not in have and (client, ident) not in seen:
                seen.add((client, ident))
                out.append((client, ident, date, url))
    return out


def notify(text: str) -> None:
    try:
        safe = text.replace('"', "'")
        subprocess.run(["osascript", "-e", f'display notification "{safe}" with title "FL-officials"'], check=False)
    except FileNotFoundError:  # not on a Mac
        pass


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--list", action="store_true", help="only list what's missing")
    args = parser.parse_args(argv)
    subprocess.run(["git", "-C", str(ROOT), "pull", "--ff-only", "-q"], check=False)  # pages saved to GitHub
    todo = missing(extra=(SAVED,))
    if not any(p for folder in (INBOX, SAVED) for p in folder.glob("*-calendar-*.html")):
        message = "Open a Legistar calendar first (pick a year and Search), then try again."
    elif not todo:
        message = "Nothing missing from the calendars you've opened."
    else:
        message = ""
    if message:
        print(message)
        notify(message)
        return 0
    batch = todo[:BATCH]
    for client, ident, date, url in batch:
        print(f"{client} {date or '?'} {ident}  {url}")
    if args.list:
        print(f"{len(todo)} missing")
        return 0
    subprocess.run(["open", "-a", BROWSER, *[url + TAG for *_, url in batch]], check=False)
    left = len(todo) - len(batch)
    notify(f"Opened {len(batch)} meetings." + (f" {left} more to go: click again after these load." if left else " That's all of them."))
    return 0


if __name__ == "__main__":
    sys.exit(main())
