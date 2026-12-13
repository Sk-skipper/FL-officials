"""The checks that decide whether a GIS layer really is a county's commission districts."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
import find_districts as fd  # noqa: E402

COUNTY = {"type": "Polygon", "coordinates": [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]}


def square(x, y, size=5):
    return {"type": "Polygon", "coordinates": [[[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]]]}


def test_point_in_polygon_and_multipolygons():
    assert fd.inside((5, 5), COUNTY) and not fd.inside((11, 5), COUNTY)
    multi = {"type": "MultiPolygon", "coordinates": [square(0, 0, 1)["coordinates"], square(5, 5, 1)["coordinates"]]}
    assert fd.inside((5.5, 5.5), multi) and not fd.inside((3, 3), multi)


def test_district_field_must_number_the_districts_1_to_n():
    rows = [{"properties": {"OBJECTID": i, "DISTRICT": f"District {n}"}} for i, n in ((1, 2), (2, 1), (3, 3))]
    assert fd.district_field(rows) == "DISTRICT"          # OBJECTID also runs 1..3 but is never the district
    rows[2]["properties"]["DISTRICT"] = "District 5"
    assert fd.district_field(rows) is None


def test_member_names_are_found_only_when_they_look_like_people():
    rows = [{"properties": {"DIST": n, "COMM_NAME": name}} for n, name in ((1, "Jane Smith"), (2, "Bob O'Neil Jr."), (3, "Ann Lee"))]
    assert fd.member_field(rows) == "COMM_NAME"
    assert fd.member_field([{"properties": {"NAME": f"District {n}"}} for n in (1, 2, 3)]) is None


def test_layer_names():
    assert fd.NAME_OK.search("BOCC Commission Districts") and not fd.NAME_BAD.search("BOCC Commission Districts")
    assert fd.NAME_BAD.search("School Board Districts") and fd.NAME_BAD.search("Commission Districts 2012")
