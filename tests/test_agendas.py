"""tools/agendas.py: reading Legistar meetings, items, attendance and votes. The people here are fictional."""
import json
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
import agendas  # noqa: E402

SPEC = {"key": "test-county", "client": "test", "label": "Test County Commission", "body": r"^County Commission$",
        "county": "Broward", "level": "county", "since": "2019-01-01"}
TODAY = date(2026, 12, 12)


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
                {"EventId": 5, "EventBodyId": 1, "EventDate": "2021-03-02T00:00:00", "EventBodyName": "County Commission",
                 "EventMinutesStatusName": "Final"},
            ]
        if path == "events/20/eventitems":
            return [
                {"EventItemId": 199, "EventItemAgendaSequence": 0, "EventItemTitle": "Roll call", "EventItemRollCallFlag": 1},
                {"EventItemId": 200, "EventItemAgendaSequence": 1, "EventItemTitle": "CONSENT AGENDA"},
                {"EventItemId": 201, "EventItemAgendaSequence": 2, "EventItemAgendaNumber": "1", "EventItemMatterFile": "26-100",
                 "EventItemTitle": "MOTION TO APPROVE   a lease", "EventItemPassedFlagName": "Pass", "EventItemActionName": "approved",
                 "EventItemMover": "Ana Rivera", "EventItemSeconder": "Ben Cole", "EventItemTally": "8-1",
                 "EventItemMatterId": 777, "EventItemMatterType": "Resolution", "EventItemActionText": "  Approved as amended. "},
                {"EventItemId": 202, "EventItemAgendaSequence": 3, "EventItemMatterFile": "26-101", "EventItemTitle": "Consent item",
                 "EventItemPassedFlagName": "Pass", "EventItemConsent": 1, "EventItemTally": "9-0"},
            ]
        if path == "eventitems/199/rollcalls":
            return [{"RollCallPersonName": "Ana Rivera", "RollCallValueName": "Present"},
                    {"RollCallPersonName": "Ben Cole", "RollCallValueName": "Absent"}]
        if path == "events/30/eventitems":
            return [{"EventItemId": 301, "EventItemAgendaNumber": "1", "EventItemMatterFile": "27-1", "EventItemTitle": "Budget"}]
        if path == "events/5/eventitems":
            return [{"EventItemId": 51, "EventItemMatterFile": "21-1", "EventItemTitle": "Old item", "EventItemPassedFlagName": "Pass",
                     "EventItemActionText": "unanimously carried"}]
        if path == "eventitems/201/votes":
            return [{"VotePersonName": "Ben Cole", "VoteValueName": "No", "VoteSort": 2},
                    {"VotePersonName": "Ana Rivera", "VoteValueName": "Yes", "VoteSort": 1}]
        if path in ("eventitems/202/votes", "eventitems/51/votes"):
            return []
        raise AssertionError(f"unexpected call {path}")


def test_collects_meetings_items_attendance_and_votes(tmp_path):
    api = FakeApi()
    history = agendas.History(tmp_path)
    out = agendas.collect_body(SPEC, api, history, 120, 100, TODAY)
    assert [m["id"] for m in out["meetings"]] == [30, 20, 5]  # upcoming first; the Planning Council is left out
    past = out["meetings"][1]
    assert past["attendance"] == {"Ana Rivera": "Present", "Ben Cole": "Absent"}
    assert [i["file"] for i in past["items"]] == ["26-100", "26-101"]  # roll call and headings aren't items
    lease, consent = past["items"]
    assert lease["title"] == "MOTION TO APPROVE a lease"
    assert lease["votes"] == {"Ana Rivera": "Yes", "Ben Cole": "No"}
    assert "unanimous" not in lease and consent["unanimous"] is True
    assert lease["url"] == "https://test.legistar.com/gateway.aspx?m=l&id=/matter.aspx?key=777"
    assert lease["type"] == "Resolution" and lease["action_text"] == "Approved as amended."
    assert out["meetings"][2]["items"][0]["unanimous"] is True  # "unanimously carried"
    assert "eventitems/301/votes" not in api.calls  # no votes are asked for a meeting that hasn't happened
    assert out["history"] == [{"year": "2026", "meetings": 1, "items": 2}, {"year": "2021", "meetings": 1, "items": 1}]
    history.save()
    assert json.loads((tmp_path / "2021.json").read_text())["meetings"][0]["id"] == 5


def test_reuses_finished_meetings_and_limits_backfill(tmp_path):
    history = agendas.History(tmp_path)
    out = agendas.collect_body(SPEC, FakeApi(), history, 120, 0, TODAY)
    assert out["history_missing"] == 1  # the 2021 meeting waits for a later run
    history.save()
    api = FakeApi()
    agendas.collect_body(SPEC, api, agendas.History(tmp_path), 120, 5, TODAY)
    assert "events/20/eventitems" not in api.calls
    assert "events/5/eventitems" in api.calls
    assert "events/30/eventitems" in api.calls  # upcoming agendas can still change


def test_long_titles_are_shortened():
    text = agendas._clean("word " * 200, 50)
    assert len(text) <= 50 and text.endswith("…")


class FakeResponse:
    def __init__(self, status, payload=None):
        self.status_code, self._payload, self.ok, self.text = status, payload, 200 <= status < 300, ""

    def json(self):
        return self._payload


class FakeSession:
    def __init__(self, response):
        self.headers, self.urls, self.response = {}, [], response

    def get(self, url, timeout):
        self.urls.append(url)
        return self.response


def test_legistar_session_headers_token_and_refusal(monkeypatch):
    import pytest
    monkeypatch.setenv("LEGISTAR_TOKEN_BROWARD", "s3cret")
    session = FakeSession(FakeResponse(200, []))
    api = agendas.Legistar("broward", session, pause=0)
    api.get("bodies")
    assert session.headers["User-Agent"] == agendas.LEGISTAR_UA and "http" not in agendas.LEGISTAR_UA
    assert session.headers["Accept"] == "application/json"
    assert session.urls[0].endswith("/broward/bodies?token=s3cret")
    refused = agendas.Legistar("broward", FakeSession(FakeResponse(403)), pause=0)
    with pytest.raises(PermissionError) as error:
        refused.get("events", "$top=1")
    assert "403" in str(error.value) and "s3cret" not in str(error.value)
    assert len(refused.session.urls) == 1  # a 403 is not retried
    monkeypatch.delenv("LEGISTAR_TOKEN_BROWARD")
    with pytest.raises(PermissionError, match="no token is set"):
        agendas.Legistar("broward", FakeSession(FakeResponse(403)), pause=0).get("bodies")
