"""The Broward action-agenda reader, against a real saved page (Nov 17, 2026) and small edits of it."""
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
import import_minutes  # noqa: E402
import minutes_broward as mb  # noqa: E402

FIXTURES = Path(__file__).parent / "fixtures" / "minutes"
PAGE = (FIXTURES / "broward-MADA-1439535.html").read_text(encoding="utf-8")
SIDECAR = json.loads((FIXTURES / "broward-MADA-1439535.json").read_text(encoding="utf-8"))


def meeting(page=PAGE):
    return mb.read(page, SIDECAR)


def item(m, number="", title=""):
    return next(i for i in m["items"] if (number and i.get("number") == number) or (title and title in i["title"]))


def test_meeting_details_and_roll_call():
    m = meeting()
    assert (m["id"], m["date"], m["time"], m["body"]) == (1439535, "2026-11-17", "10:00 AM", "County Commission")
    assert len(m["attendance"]) == 9 and set(m["attendance"].values()) == {"Present"}
    assert "Caryl Shuham" in m["attendance"] and "Mark D. Bogen" in m["attendance"]
    assert m["notes"] == ["Commissioner Rich participated telephonically for the Regular Agenda."]


def test_every_item_read_and_the_page_adds_up():
    m = meeting()
    assert [i.get("number", "") for i in m["items"]] == ["", "", "1", "1A", "2", "3", "4"]
    assert not any(i.get("unread") for i in m["items"])
    import_minutes.check_meeting(m)          # 4 outcome lines on the page, 4 outcomes read


def test_votes_are_worked_out_from_the_tally_and_its_exceptions():
    m = meeting()
    vice = item(m, title="Vice-Mayor")
    assert vice["title"] == "Commission Election of Vice-Mayor" and vice["result"] == "Elected" and vice["tally"] == "7-2"
    assert {n for n, v in vice["votes"].items() if v == "No"} == {"Alexandra P. Davis", "Hazelle P. Rogers"}
    one_a = item(m, "1A")
    assert one_a["result"] == "Approved" and one_a["sponsor"] == "Commissioner Udine"
    assert one_a["votes"]["Mark D. Bogen"] == "Absent" and one_a["votes"]["Alexandra P. Davis"] == "Absent"
    assert one_a["votes"]["Nan H. Rich"] == "Not recorded"
    assert sum(v == "Yes" for v in one_a["votes"].values()) == 6
    assert one_a["consent"] and (one_a["mover"], one_a["seconder"]) == ("Steve Geller", "Michael Udine")


def test_items_without_an_action_are_kept_without_an_outcome():
    m = meeting()
    assert "result" not in item(m, "1") and "mover" not in item(m, "1")
    assert item(m, "3")["note"] == "(No reports given.)" and item(m, "3")["type"] == "Report"
    assert all("State of the County" not in i["title"] for i in m["items"])     # ceremonies aren't votes


def test_a_tally_that_does_not_add_up_is_unread():
    m = meeting(PAGE.replace("VOTE: 7-2. Commissioner Davis and Commissioner Rogers voted no.",
                             "VOTE: 8-1. Commissioner Davis and Commissioner Rogers voted no."))
    bad = item(m, title="Vice-Mayor")
    assert bad["unread"] and "doesn't match" in bad["problem"]
    with pytest.raises(import_minutes.Unreadable):
        import_minutes.check_meeting(m)


def test_unknown_outcomes_and_notes_are_never_guessed():
    m = meeting(PAGE.replace("ACTION: (T-12:25 PM) Approved.", "ACTION: (T-12:25 PM) Referred to staff."))
    assert item(m, "2")["unread"] and "Referred to staff" in item(m, "2")["raw"]
    m = meeting(PAGE.replace("Commissioner Rich was inaudible during the vote.", "Commissioner Rich waved.", 1))
    assert item(m, "1A")["unread"] and "unreadable note" in item(m, "1A")["problem"]


def test_consent_items_with_no_vote_line_are_marked_unanimous():
    lines = PAGE.split("\n")
    vote_lines = [n for n, l in enumerate(lines) if "VOTE: 6-0" in l]
    del lines[vote_lines[-1]:vote_lines[-1] + 2]          # item 2's two-line VOTE note
    m = meeting("\n".join(lines))
    two = item(m, "2")
    assert two["unanimous"] and two["consent"] and "votes" not in two and two["mover"] == "Steve Geller"
    assert "unanimous" not in item(m, "1A")                # 1A kept its recorded vote
    import_minutes.check_meeting(m)


def test_consent_numbers():
    assert mb._consent_numbers("Consent Agenda consisting of Items 1 through 4 and 7.") == {"1", "2", "3", "4", "7"}
    assert mb._consent_numbers("approve the Consent Agenda consisting of Items 1 and 2.") == {"1", "2"}


def test_import_moves_the_page_into_the_record(tmp_path, monkeypatch):
    inbox, record, history, summary = (tmp_path / n for n in ("inbox", "minutes", "agendas", "agendas.json"))
    inbox.mkdir()
    (inbox / "broward-MADA-1439535.html").write_text(PAGE, encoding="utf-8")
    (inbox / "broward-MADA-1439535.json").write_text(json.dumps(SIDECAR), encoding="utf-8")
    for name, value in (("INBOX", inbox), ("RECORD", record), ("HISTORY", history), ("SUMMARY", summary)):
        monkeypatch.setattr(import_minutes, name, value)
    assert import_minutes.main([]) == 0
    assert (record / "broward" / "1439535.html").exists() and not list(inbox.glob("*.html"))
    saved = json.loads((history / "broward-county" / "2026.json").read_text())["meetings"][0]
    assert saved["saved_from"] == SIDECAR["url"] and len(saved["items"]) == 7
    body = json.loads(summary.read_text())["bodies"][0]
    assert body["saved_through"] == "2026-11-17"
