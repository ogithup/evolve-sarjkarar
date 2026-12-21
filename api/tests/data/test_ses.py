import pytest
from pipeline import load_ses as S
from pipeline.common.layers import tr_lower

from tests.api.test_api_flow import login
from tests.data.conftest import loaded

IDS = {"çankaya": 1, "kahramankazan": 2}
HEAD = "district;score;" + ";".join(S.LEVELS)
OK = "Çankaya;178.11;36.95;20.61;27.10;8.48;6.87"


def table(tmp_path, *rows):
    f = tmp_path / "ses.csv"
    f.write_text("\n".join([HEAD, *rows]) + "\n", encoding="utf-8")
    return f


def test_score_and_five_levels_by_district_name(tmp_path):
    got = S.read(table(tmp_path, OK, "Kahramankazan;136.97;10.54;17.79;42.01;16.40;13.26"), IDS)
    assert got[1]["ses_score"] == 178.11 and got[2]["ses_levels"]["middle_c"] == 42.01


@pytest.mark.parametrize("second", ["", "Kahramankazan;1369;10.54;17.79;42.01;16.40;13.26", "Kahramankazan;137;10;10;10;10;10",
                                    "Yok;137;10.54;17.79;42.01;16.40;13.26"])
def test_missing_or_wrong_rows_stop_the_load(tmp_path, second):
    with pytest.raises(SystemExit):
        S.read(table(tmp_path, OK, second), IDS)


SEGE = "district;score;rank;rank_in_province;level\n"


def test_all_districts_are_in_both_files_and_shares_add_up():
    names = {line.split(";")[0] for line in S.SEGE.read_text(encoding="utf-8").splitlines()[1:]}
    ids = {tr_lower(n): i for i, n in enumerate(sorted(names))}
    ses, sege = S.read(S.CSV, ids), S.read_sege(S.SEGE, ids)
    assert len(ses) == len(sege) == 25
    assert sorted(v["sege_2022"]["rank_in_province"] for v in sege.values()) == list(range(1, 26))
    assert sege[ids["çankaya"]]["sege_2022"] == {"score": 6.901, "rank": 2, "rank_in_province": 1, "level": 1}


@pytest.mark.parametrize("second", ["", "Kahramankazan;1.538;1075;6;2", "Kahramankazan;7.5;75;6;2", "Kahramankazan;1.538;75;6;7"])
def test_wrong_backup_rows_stop_the_load(tmp_path, second):
    f = tmp_path / "sege.csv"
    f.write_text(SEGE + "Çankaya;6.901;2;1;1\n" + second + "\n", encoding="utf-8")
    with pytest.raises(SystemExit):
        S.read_sege(f, IDS)


def test_electric_cars_are_part_of_all_cars():
    c = S.read_cars()
    assert 0 < c["ev_cars"] <= c["cars"] and c["ev_share"] == pytest.approx(100 * c["ev_cars"] / c["cars"], abs=0.01)
    assert c["district_level"] == "veri aranıyor"
    for key in ("", "cars_per_1000_", "ev_"):
        assert c[key + "source"] and c[key + "url"].startswith("https://")


@pytest.mark.parametrize("rows", ["2026-11;Elektrik;10\n2026-11;Benzin;80\n2026-11;Toplam;100", "2026-13;Elektrik;10\n2026-13;Toplam;10",
                                  "2026-11;Benzin;10\n2026-11;Toplam;10", ""])
def test_car_table_that_does_not_add_up_stops_the_load(tmp_path, rows):
    f = tmp_path / "cars.csv"
    f.write_text("period;fuel;cars\n" + rows + "\n", encoding="utf-8")
    with pytest.raises(SystemExit):
        S.read_cars(f)


@pytest.mark.db
def test_endpoint(client, conn):
    if not loaded(conn, "tuik"):
        pytest.skip("TÜİK scores not loaded (python -m pipeline.load_ses)")
    r = client.get("/layers/ses", headers=login(client, "analist")).json()
    assert r["status"] == "ok" and r["scored"] is False and len(r["features"]) == 25
    for f in r["features"]:
        p = f["properties"]
        assert f["geometry"]["coordinates"] and sum(p["levels"].values()) == pytest.approx(100, abs=0.1)
        assert p["source"] and p["url"].startswith("https://") and p["year"] == 2023
        assert p["sege_2022"]["rank"] <= p["sege_2022"]["of"] == 973 and p["sege_2022"]["url"].startswith("https://")
    assert r["neighbourhood_level"] == "veri aranıyor" and r["province"]["level"] == "il"
    assert r["province"]["ev_cars"] <= r["province"]["cars"] and r["province"]["ev_period"]
