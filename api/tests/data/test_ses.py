import pytest
from pipeline import load_ses as S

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


@pytest.mark.db
def test_endpoint(client, conn):
    if not loaded(conn, "tuik"):
        pytest.skip("TÜİK scores not loaded (python -m pipeline.load_ses)")
    r = client.get("/layers/ses", headers=login(client, "analist")).json()
    assert r["status"] == "ok" and r["scored"] is False and len(r["features"]) == 25
    for f in r["features"]:
        assert f["geometry"]["coordinates"] and sum(f["properties"]["levels"].values()) == pytest.approx(100, abs=0.1)
    assert r["neighbourhood_level"] == "veri aranıyor" and r["province"]["level"] == "il"
