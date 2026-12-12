"""tools/agendas.py: reading Legistar meetings, items and votes. The people here are fictional."""
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
import agendas  # noqa: E402

SPEC = {"key": "test-county", "client": "test", "label": "Test County Commission", "body": r"^County Commission$",
        "county": "Broward", "level": "county"}


class FakeApi:
    def __init__(self):
        self.calls = []

    def get(self, path, query=""):
        self.calls.append(path)
        if path == "bodies":
            return [{"BodyId": 1, "BodyName": "County Commission"}, {"BodyId": 2, "BodyName": "Planning Council"}]
        if path == "events":
            return [
                {"EventId": 30, "EventBodyId": 1, "EventDate": "2027-01-12T00:00:00", "EventTime": "10:00 AM", "EventBodyName": "County Commission"},
                {"EventId": 20, "EventBodyId": 1, "EventDate": "2026-12-01T00:00:00", "EventBodyName": "County Commission",
                 "EventMinutesStatusName": "Final", "EventAgendaFile": "https://example.org/a.pdf"},
                {"EventId": 10, "EventBodyId": 2, "EventDate": "2026-12-02T00:00:00", "EventBodyName": "Planning Council"},
            ]
        if path == "events/20/eventitems":
            return [
                {"EventItemId": 200, "EventItemAgendaSequence": 1, "EventItemTitle": "CONSENT AGENDA"},
                {"EventItemId": 201, "EventItemAgendaSequence": 2, "EventItemAgendaNumber": "1", "EventItemMatterFile": "26-100",
                 "EventItemTitle": "MOTION TO APPROVE   a lease", "EventItemPassedFlagName": "Pass", "EventItemActionName": "approved",
                 "EventItemMover": "Ana Rivera", "EventItemSeconder": "Ben Cole", "EventItemTally": "8-1"},
            ]
        if path == "events/30/eventitems":
            return [{"EventItemId": 301, "EventItemAgendaNumber": "1", "EventItemMatterFile": "27-1", "EventItemTitle": "Budget"}]
        if path == "eventitems/201/votes":
            return [{"VotePersonName": "Ben Cole", "VoteValueName": "No", "VoteSort": 2},
                    {"VotePersonName": "Ana Rivera", "VoteValueName": "Yes", "VoteSort": 1}]
        raise AssertionError(f"unexpected call {path}")


def test_collects_meetings_items_and_votes():
    api = FakeApi()
    out = agendas.collect_body(SPEC, api, {}, 120, date(2026, 12, 12))
    assert [m["id"] for m in out["meetings"]] == [30, 20]  # the Planning Council meeting is left out
    past = out["meetings"][1]
    assert past["agenda_url"] == "https://example.org/a.pdf"
    assert len(past["items"]) == 1  # the section heading is skipped
    item = past["items"][0]
    assert item["title"] == "MOTION TO APPROVE a lease"
    assert item["votes"] == [{"name": "Ana Rivera", "vote": "Yes"}, {"name": "Ben Cole", "vote": "No"}]
    assert item["mover"] == "Ana Rivera" and item["tally"] == "8-1"
    assert "eventitems/301/votes" not in api.calls  # no votes are asked for a meeting that hasn't happened


def test_reuses_finished_meetings():
    first = agendas.collect_body(SPEC, FakeApi(), {}, 120, date(2026, 12, 12))
    api = FakeApi()
    agendas.collect_body(SPEC, api, first, 120, date(2026, 12, 12))
    assert "events/20/eventitems" not in api.calls
    assert "events/30/eventitems" in api.calls  # upcoming agendas can still change


def test_long_titles_are_shortened():
    text = agendas._clean("word " * 200, 50)
    assert len(text) <= 50 and text.endswith("…")
