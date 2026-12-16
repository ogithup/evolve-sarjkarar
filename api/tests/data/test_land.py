import pytest
from pipeline import load_land as L

from tests.api.test_api_flow import login
from tests.data.conftest import loaded


def test_every_price_has_source_date_and_link():
    rows = L.read()
    assert len([r for r in rows if r["kind"] == "kira"]) >= 5
    for r in rows:
        assert r["source"] and r["url"].startswith("https://") and r["notice_date"] >= "2025"
        assert r["tl_per_m2"] == pytest.approx(r["price_tl"] / r["area_m2"], abs=0.1)


def test_incomplete_row_stops_the_load(tmp_path):
    f = tmp_path / "x.csv"
    f.write_text("kind;area_m2;price_tl;notice_date;source;url\nkira;100;5000;2026-01-01;;https://a\n", encoding="utf-8")
    with pytest.raises(SystemExit):
        L.read(f)


@pytest.mark.db
def test_endpoint(client, conn):
    if not loaded(conn, "land"):
        pytest.skip("land prices not loaded (python -m pipeline.load_land)")
    r = client.get("/layers/land_prices", headers=login(client, "analist")).json()
    assert r["status"] == "ok" and r["scored"] is False and len(r["features"]) == len(L.read())
    assert r["summary"]["kira"]["min"] <= r["summary"]["kira"]["median"] <= r["summary"]["kira"]["max"]
