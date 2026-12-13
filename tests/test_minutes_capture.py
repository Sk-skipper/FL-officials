"""Saving pages from the browser: the receiver, the opener and the importer's safety checks."""
import json
import sys
import threading
import urllib.error
import urllib.request
from datetime import datetime, timezone
from http.server import ThreadingHTTPServer
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
import import_minutes  # noqa: E402
import minutes_capture as mc  # noqa: E402
import open_missing  # noqa: E402

FIXTURES = Path(__file__).parent / "fixtures" / "minutes"
PAGE = "<html><head><title>Broward County - Action Agenda</title></head><body>" + "x" * 300 + "</body></html>"
MINUTES_URL = "https://broward.legistar.com/View.ashx?M=MADA&ID=1440001&GUID=ABC"


def test_page_names_come_from_the_address():
    assert mc.page_name(MINUTES_URL) == "broward-MADA-1440001"
    assert mc.page_name("https://fortlauderdale.legistar.com/View.ashx?m=aada&id=55") == "fortlauderdale-AADA-55"
    assert mc.page_name("https://broward.legistar.com/Calendar.aspx", "2025") == "broward-calendar-2025"
    for bad in ("http://broward.legistar.com/View.ashx?M=MADA&ID=1", "https://evil.example/View.ashx?M=MADA&ID=1",
                "https://broward.legistar.com/View.ashx?M=A&ID=1", "https://broward.legistar.com/View.ashx?M=MADA&ID=../x"):
        with pytest.raises(mc.Rejected):
            mc.page_name(bad)


def test_save_writes_page_and_sidecar_and_overwrites(tmp_path):
    when = datetime(2026, 12, 12, 15, 0, tzinfo=timezone.utc)
    stem = mc.save_page({"url": MINUTES_URL, "html": PAGE, "title": "Action Agenda"}, tmp_path, when)
    assert (tmp_path / f"{stem}.html").read_text() == PAGE
    side = json.loads((tmp_path / f"{stem}.json").read_text())
    assert side == {"url": MINUTES_URL, "saved_at": "2026-12-12T15:00:00Z", "title": "Action Agenda", "saved_by": "browser"}
    mc.save_page({"url": MINUTES_URL, "html": PAGE.replace("x", "y")}, tmp_path, when)
    assert len(list(tmp_path.glob("*.html"))) == 1 and "y" * 10 in (tmp_path / f"{stem}.html").read_text()


def test_block_pages_and_empty_pages_are_refused(tmp_path):
    with pytest.raises(mc.Rejected, match="block page"):
        mc.save_page({"url": MINUTES_URL, "html": "<html><head><title>Access Denied</title></head>" + " " * 300}, tmp_path)
    with pytest.raises(mc.Rejected, match="empty"):
        mc.save_page({"url": MINUTES_URL, "html": "<html></html>"}, tmp_path)
    assert not list(tmp_path.iterdir())


def test_receiver_requires_the_token(tmp_path):
    handler = type("H", (mc.Handler,), {"token": "right", "inbox": tmp_path})
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_address[1]}/save"

    def post(token):
        body = json.dumps({"token": token, "url": MINUTES_URL, "html": PAGE}).encode()
        try:
            with urllib.request.urlopen(urllib.request.Request(url, body, {"Content-Type": "application/json"})) as r:
                return r.status
        except urllib.error.HTTPError as e:
            return e.code

    try:
        assert post("wrong") == 403 and not list(tmp_path.iterdir())
        assert post("right") == 200 and (tmp_path / "broward-MADA-1440001.html").exists()
    finally:
        server.shutdown()


def test_opener_finds_action_agendas_not_saved_yet(tmp_path):
    page = (FIXTURES / "broward-calendar-sample.html").read_text()
    links = open_missing.minutes_links(page, "broward.legistar.com")
    assert links == [("1440001", "11/17/2026", "https://broward.legistar.com/View.ashx?M=MADA&ID=1440001&GUID=11111111-2222-3333-4444-555555555555")]
    inbox, history = tmp_path / "inbox", tmp_path / "agendas"
    inbox.mkdir()
    (inbox / "broward-calendar-2026.html").write_text(page)
    assert [m[1] for m in open_missing.missing(inbox, history)] == ["1440001"]
    (inbox / "broward-MADA-1440001.html").write_text(PAGE)
    assert open_missing.missing(inbox, history) == []


def test_importer_refuses_partial_or_empty_meetings():
    with pytest.raises(import_minutes.Unreadable, match="no items"):
        import_minutes.check_meeting({"items": []})
    with pytest.raises(import_minutes.Unreadable, match="couldn't be read"):
        import_minutes.check_meeting({"items": [{"number": "1", "result": "Pass"}, {"number": "2", "unread": "garbled"}]})
    with pytest.raises(import_minutes.Unreadable, match="outcome lines"):
        import_minutes.check_meeting({"_outcome_lines": 3, "items": [{"result": "Pass"}, {"result": "Pass"}]})
    import_minutes.check_meeting({"_outcome_lines": 1, "items": [{"result": "Pass"}]})


def test_real_fort_lauderdale_calendar_only_opens_commission_meetings():
    page = (FIXTURES / "fortlauderdale-calendar-sample.html").read_text()
    host = "fortlauderdale.legistar.com"
    assert len(open_missing.minutes_links(page, host)) == 3  # includes a board's minutes
    commission = open_missing.minutes_links(page, host, open_missing.BODY["fortlauderdale"])
    assert [(i, d) for i, d, _ in commission] == [("1339160", "12/2/2026"), ("1339158", "11/17/2026")]


def test_calendar_pages_are_kept_separately():
    url = "https://broward.legistar.com/Calendar.aspx"
    assert mc.page_name(url, "All Years") == "broward-calendar-all-years"
    assert mc.page_name(url, "All Years", "1") == "broward-calendar-all-years"
    assert mc.page_name(url, "All Years", "2") == "broward-calendar-all-years-p2"
