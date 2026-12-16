import pytest
from pipeline import fetch_epdk as E

from tests.data.conftest import loaded


def rec(no, lon, lat, sockets, adres="Kızılay Mahallesi Çankaya / ANKARA", **kw):
    return {"sarjIstasyonuNo": no, "sarjIstasyonuAdi": f"İstasyon {no}", "marka": "Örnek", "adres": adres, "boylam": lon, "enlem": lat,
            "hizmetSekli": "HALKA_ACIK", "yesilSarjIstasyonuMu": "HAYIR",
            "soketler": [{"soketTipi": t, "soketTuru": k, "soketGucu": g} for t, k, g in sockets], **kw}


DC = ("DC", "DC_CCS", "180")
AC = ("AC", "AC_TYPE2", "22")


def test_site_counts_sockets_of_all_its_records():
    recs = [rec("ŞRJ/9001", 32.85, 39.92, [AC, AC]), rec("ŞRJ/12", 32.8502, 39.9201, [DC, AC]), rec("ŞRJ/77", 32.9, 39.95, [AC])]
    keep, sites = E.transform(recs)
    assert len(keep) == 3 and len(sites) == 2
    s = sites[0]
    assert (s["n_dc"], s["n_ac"], s["max_kw"], s["seq"]) == (1, 3, 180, 12)
    assert s["sockets"] == "1 × DC CCS 180 kW · 3 × AC Type 2 22 kW"
    assert s["nos"] == "ŞRJ/9001, ŞRJ/12" and s["public"] and not s["outside"]


def test_chain_of_records_is_one_site():
    step = 40 / 111320 / 0.767                     # 40 m east at latitude 39.9
    _, sites = E.transform([rec(f"ŞRJ/{i}", 32.85 + i * step, 39.92, [AC]) for i in range(1, 5)])
    assert len(sites) == 1


def test_province_filter():
    inside = lambda lon, lat: lon > 32
    recs = [rec("ŞRJ/1", 32.8, 39.9, [AC], adres="Merkez / SİVAS"), rec("ŞRJ/2", 30.0, 39.9, [AC], adres="Ankara Caddesi / BURSA"),
            rec("ŞRJ/3", 30.0, 39.9, [AC], adres="Merkez Polatlı / ANKARA"), rec("ŞRJ/4", None, None, [AC])]
    keep, _ = E.transform(recs, inside)
    assert [(r["sarjIstasyonuNo"], r["_outside"]) for r in keep] == [("ŞRJ/1", True), ("ŞRJ/3", False)]


def test_numbers_in_text():
    assert E.seq_of("ŞRJ/7918") == 7918 and E.seq_of(None) == 0
    assert E.doc_year("12.05.2023-441") == 2023 and E.doc_year("2022/118") == 2022 and E.doc_year("10109900000560") == 0
    assert E.sockets_of({"soketler": [{"soketTipi": "DC", "soketTuru": "DC_CHADEMO", "soketGucu": "62,5"}]}) == [("DC", "CHAdeMO", 62.5)]
    assert E.records_of({"statusCode": 200, "data": [1]}) == [1]


@pytest.mark.db
def test_loaded_stations(conn):
    if not loaded(conn, "epdk"):
        pytest.skip("EPDK list not loaded (python -m pipeline.fetch_epdk)")
    q = lambda sql: conn.execute(sql).fetchone()[0]
    assert q("SELECT count(*) FROM station_record") > 0
    assert q("SELECT count(*) FROM station_record r WHERE NOT EXISTS (SELECT 1 FROM socket s WHERE s.record_id = r.id)") == 0
    assert q("SELECT count(*) FROM station_site WHERE n_records <> (SELECT count(*) FROM station_record r WHERE r.site_id = station_site.id)") == 0
    assert q("SELECT sum(n_ac + n_dc) FROM station_site") == q("SELECT sum(count) FROM socket")
