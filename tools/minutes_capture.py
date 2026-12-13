"""Receives Legistar pages you open in your browser and files them in data/inbox/.

The userscript (tools/minutes.user.js, installed in Tampermonkey) sends the page that is already in
front of you to this small server, which listens only on your own Mac (127.0.0.1). It never fetches
anything itself: no page reaches the inbox unless you opened it.

Each page is saved as two files named from the address, so saving the same meeting again overwrites:

  data/inbox/broward-MADA-1443764.html   the page as your browser received it
  data/inbox/broward-MADA-1443764.json   where it came from and when it was saved

Run by launchd (see tools/minutes_setup.py); by hand: python3 tools/minutes_capture.py
"""
from __future__ import annotations

import hmac
import json
import re
import sys
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parents[1]
INBOX = ROOT / "data" / "inbox"
CONFIG_DIR = Path.home() / ".fl-officials"
TOKEN_FILE = CONFIG_DIR / "minutes-token"
PORT = 8737
MAX_BYTES = 15 * 1024 * 1024

# Legistar sites whose pages are accepted, and the short name used in file names.
CLIENTS = {"broward.legistar.com": "broward", "fortlauderdale.legistar.com": "fortlauderdale"}
# View.ashx page kinds worth keeping: MADA = accessible action agenda (the minutes, with votes),
# AADA = accessible agenda (what is coming up).
KINDS = {"MADA", "AADA"}
BLOCKED = re.compile(r"<title>\s*(access denied|attention required|just a moment)", re.I)


class Rejected(ValueError):
    pass


def page_name(url: str, year_label: str = "", page: str = "") -> str:
    """The file stem for a page, or Rejected if it isn't a page we keep."""
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.hostname not in CLIENTS:
        raise Rejected("not a Broward or Fort Lauderdale Legistar page")
    client = CLIENTS[parts.hostname]
    path = parts.path.lower()
    if path.endswith("/calendar.aspx"):
        label = re.sub(r"[^a-z0-9]+", "-", (year_label or "current").lower()).strip("-") or "current"
        part = f"-p{page}" if str(page).isdigit() and int(page) > 1 else ""  # "All Years" spans several pages
        return f"{client}-calendar-{label}{part}"
    if path.endswith("/view.ashx"):
        query = {k.lower(): v[0] for k, v in parse_qs(parts.query).items()}
        kind, ident = (query.get("m") or "").upper(), query.get("id") or ""
        if kind in KINDS and ident.isdigit():
            return f"{client}-{kind}-{ident}"
    raise Rejected("only calendars, accessible agendas and accessible action agendas are kept")


def save_page(payload: dict, inbox: Path = INBOX, now: datetime | None = None) -> str:
    """Validate one page from the userscript and write it with its sidecar. Returns the file stem."""
    url, html = str(payload.get("url") or "").split("#")[0], payload.get("html")
    if not isinstance(html, str) or len(html) < 200:
        raise Rejected("the page is empty")
    if BLOCKED.search(html[:4000]):
        raise Rejected("that was a block page, not the meeting")
    stem = page_name(url, str(payload.get("year") or ""), str(payload.get("page") or ""))
    inbox.mkdir(parents=True, exist_ok=True)
    saved = (now or datetime.now(timezone.utc)).strftime("%Y-%m-%dT%H:%M:%SZ")
    (inbox / f"{stem}.html").write_text(html, encoding="utf-8")
    sidecar = {"url": url, "saved_at": saved, "title": str(payload.get("title") or "")[:300], "saved_by": "browser"}
    if payload.get("year"):
        sidecar["year"] = str(payload["year"])[:40]
    (inbox / f"{stem}.json").write_text(json.dumps(sidecar, indent=1) + "\n", encoding="utf-8")
    return stem


def read_token() -> str:
    return TOKEN_FILE.read_text(encoding="utf-8").strip() if TOKEN_FILE.exists() else ""


class Handler(BaseHTTPRequestHandler):
    token = ""
    inbox = INBOX

    def _reply(self, status: int, body: dict) -> None:
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):  # health check for the setup script
        self._reply(200, {"ok": True, "service": "fl-officials minutes capture"})

    def do_POST(self):
        if self.path != "/save":
            return self._reply(404, {"ok": False, "error": "not found"})
        length = int(self.headers.get("Content-Length") or 0)
        if not 0 < length <= MAX_BYTES:
            return self._reply(413, {"ok": False, "error": "page too large"})
        try:
            payload = json.loads(self.rfile.read(length))
        except (ValueError, UnicodeDecodeError):
            return self._reply(400, {"ok": False, "error": "not JSON"})
        if not self.token or not hmac.compare_digest(str(payload.get("token") or ""), self.token):
            return self._reply(403, {"ok": False, "error": "wrong token"})
        try:
            stem = save_page(payload, self.inbox)
        except Rejected as exc:
            return self._reply(422, {"ok": False, "error": str(exc)})
        print(f"saved {stem}", flush=True)
        self._reply(200, {"ok": True, "saved": stem})

    def log_message(self, *args):  # keep launchd's log to the lines above
        pass


def main() -> int:
    Handler.token = read_token()
    if not Handler.token:
        print("No token yet: run python3 tools/minutes_setup.py first.", file=sys.stderr)
        return 1
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)  # this Mac only
    print(f"Listening on 127.0.0.1:{PORT}, saving to {INBOX}", flush=True)
    server.serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
