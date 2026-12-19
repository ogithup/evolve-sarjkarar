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
        assert r["term_years"] if r["kind"] == "kira" else r["term_years"] is None


def test_cankaya_has_notices_of_its_own_municipality():
    own = [r for r in L.read() if r["source"].endswith(", Çankaya Belediyesi") and r["kind"] == "kira"]
    assert len(own) >= 3 and all(r["district"] == "Çankaya" for r in own)


def test_province_scale_has_source_link_and_period():
    for s in (L.PROVINCE, L.PRICE_INDEX):
        assert s["value"] > 0 and s["unit"] and s["period"] and s["source"] and s["url"].startswith("https://")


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
    for s in (r["summary"]["kira"], r["by_district"]["Çankaya"]["kira"], r["by_district"]["Çankaya"]["satis"]):
        assert s["n"] >= 3 and s["min"] <= s["median"] <= s["max"]
    assert sum(d["kira"]["n"] for d in r["by_district"].values() if d["kira"]) == r["summary"]["kira"]["n"]
    assert len(r["province_scale"]) == 2 and all(s["label"] == "≈ il ölçeği" and s["url"] for s in r["province_scale"])
    assert r["land_tax_value"]["status"] == "veri aranıyor"
