import pytest
from pipeline import fetch_ocm as O

from tests.data.conftest import loaded


def poi(i, lon, lat, day, current=20):
    return {"ID": i, "AddressInfo": {"Longitude": lon, "Latitude": lat}, "DateCreated": day, "Connections": [{"CurrentTypeID": current}]}


def test_truncated_listing_is_refused():
    tree = {"tree": [{"type": "blob", "path": "OCM-1.json"}, {"type": "blob", "path": "README.md"}]}
    assert O.names_of(tree) == ["OCM-1.json"]
    with pytest.raises(SystemExit):
        O.names_of({**tree, "truncated": True})


def test_province_filter_and_order():
    find = lambda lon, lat: 7 if lon > 32 else None
    got = O.ankara([poi(1, 32.8, 39.9, "2025-02-01T00:00:00Z"), poi(2, 29.0, 41.0, "2019-01-01T00:00:00Z"),
                    poi(3, 32.9, 39.9, "2019-05-01T00:00:00Z", 30), {"ID": 4}], find)
    assert [(d, p["ID"]) for d, p in got] == [(7, 3), (7, 1)]
    assert O.has_dc(got[0][1]) and not O.has_dc(got[1][1])


@pytest.mark.db
def test_loaded_ocm(conn):
    if not loaded(conn, "ocm"):
        pytest.skip("OCM export not loaded (python -m pipeline.fetch_ocm)")
    n, dated = conn.execute("SELECT count(*), count(date_created) FROM ocm_poi").fetchone()
    assert n >= O.EXPECTED_ANKARA[0] and dated == n
