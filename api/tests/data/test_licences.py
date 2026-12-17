import pytest

from sarjkarar.settings import licences
from tests.api.test_api_flow import login
from tests.conftest import ROOT


def test_licence_document_matches_the_config():
    f = ROOT / "DATA_LICENSES.md"
    if not f.exists():
        pytest.skip("DATA_LICENSES.md is not mounted in the container")
    doc = f.read_text(encoding="utf-8")
    for key, v in licences().items():
        assert f"| {v['name']} | {v['licence']} | {v['attribution']} |" in doc, key


@pytest.mark.db
def test_every_layer_row_has_licence_and_date(client):
    rows = client.get("/layers/freshness", headers=login(client, "analist")).json()["rows"]
    assert all(r["licence"] and r["attribution"] and r["source"] for r in rows)
    assert all(r["date"] for r in rows if r["status"] != "missing")
