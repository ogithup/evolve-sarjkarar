from datetime import date

import pytest
from pipeline import load_field as L

from sarjkarar.routers.areas import FIELD_KEYS, _field

HEAD = ";".join(L.COLUMNS)


def table(tmp_path, *rows, head=HEAD):
    f = tmp_path / "visits.csv"
    f.write_text("\n".join([head, *rows]) + "\n", encoding="utf-8-sig")
    return f


def test_newest_visit_and_empty_prices(tmp_path):
    f = table(tmp_path, "ŞRJ/1;2026-12-12;9,50;;test;", "ŞRJ/1;2026-12-13;;12.25;;", ";;;;;", "ŞRJ/2;2026-12-13;;;kapalı;")
    got = L.read(f, date(2026, 12, 14))
    assert got["ŞRJ/1"]["dc_tl_kwh"] == 12.25 and got["ŞRJ/1"]["ac_tl_kwh"] is None
    assert got["ŞRJ/2"]["field_note"] == "kapalı" and len(got) == 2


@pytest.mark.parametrize("row", ["ŞRJ/1;2027-01-01;9;;;", "ŞRJ/1;12.12.2026;9;;;", "ŞRJ/1;2026-12-12;950;;;", "ŞRJ/1;2026-12-12;x;;;"])
def test_bad_rows_stop_the_load(tmp_path, row):
    with pytest.raises(SystemExit):
        L.read(table(tmp_path, row), date(2026, 12, 14))


def test_template_has_the_columns_and_no_prices():
    f = L.Path(L.__file__).with_name("field_template.csv")
    assert L.read(f) == {}
    with pytest.raises(SystemExit):
        L.read(f.with_name("fetch_osm.py"))


def test_station_fields_are_null_without_a_visit():
    v = {"dc_tl_kwh": 12.0, "ac_tl_kwh": None, "field_note": None, "field_source": "saha", "field_date": "2026-12-12"}
    assert _field({}, "ŞRJ/1, ŞRJ/2") == dict.fromkeys(FIELD_KEYS) and _field({"ŞRJ/2": v}, "ŞRJ/1, ŞRJ/2") == v
