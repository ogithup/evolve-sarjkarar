"""Sprint 1 endpoints (DB tests; skipped when PostGIS is not reachable or not seeded)."""
import pytest

from tests.api.test_api_flow import login

pytestmark = pytest.mark.db


def _plan(client, H):
    areas = client.get("/areas", headers=H).json()
    lst = areas["areas"] if isinstance(areas, dict) else areas
    ck = next(a for a in lst if a["name"].startswith("Çankaya"))
    g = client.post("/grid", json={"district_id": ck.get("idx", ck.get("id")), "frame": "demo_local"}, headers=H).json()
    w = client.get("/weights/group", headers=H).json()["weights"]
    return g, w, client.post("/plans", json={"grid_id": g["grid_id"], "weights": w}, headers=H).json()


def test_criteria_meta(client):
    H = login(client, "analist")
    m = client.get("/criteria/meta", headers=H).json()
    assert [c["key"] for c in m["criteria"]] == ["trafik", "nufus", "market", "anayol", "elektrik", "rakip", "arsa"]
    assert sum(c["default_weight"] for c in m["criteria"]) == pytest.approx(1.0)
    assert {c["key"] for c in m["criteria"] if c["proxy"]} == {"trafik", "elektrik", "arsa"}
    assert client.get("/criteria/meta").status_code == 401


def test_finance_endpoint_never_invents(client):
    H = login(client, "analist")
    r = client.post("/finance/evaluate", json={"kw": 120}, headers=H).json()
    assert r["capex_tl"] is None and r["status"] == "veri aranıyor"
    r = client.post("/finance/evaluate", json={"kw": 120, "capex_per_kw_tl": 1000, "grid_connection_tl": 50000}, headers=H).json()
    assert r["capex_tl"] == 170000 and r["status"] == "kısmi"
    assert client.post("/finance/evaluate", json={"kw": 0}, headers=H).status_code == 422
    assert client.post("/finance/evaluate", json={"kw": 120}, headers=login(client, "saha")).status_code == 403


def test_advise_stub_and_validation(client):
    H = login(client, "analist")
    assert client.post("/advise", json={"grid_id": "x"}, headers=H).status_code == 422
    assert client.post("/advise", json={"grid_id": "x", "center": [32.8, 39.9]}, headers=H).status_code == 422
    r = client.post("/advise", json={"grid_id": "x", "center": [32.8, 39.9], "radius_m": 500}, headers=H).json()
    assert r["status"] == "stub" and r["suggestions"] == []


def test_layers_before_catch_all(client):
    H = login(client, "analist")
    p = client.get("/layers/parking_sites?bbox=32.7,39.8,32.9,40.0", headers=H)
    assert p.status_code == 200 and p.json()["type"] == "FeatureCollection"
    c = client.get("/layers/contradictions?bbox=32.7,39.8,32.9,40.0", headers=H).json()
    assert c["features"] == [] and c["status"] == "stub"
    assert client.get("/layers/parking_sites?bbox=bad", headers=H).status_code == 422


def test_assumptions_status_flow(client):
    H = login(client, "analist")
    g, w, pl = _plan(client, H)
    lst = client.get(f"/assumptions?plan_id={pl['id']}", headers=H).json()
    assert lst["statuses"] == ["onayli", "varsayim", "dogrulanmadi", "veri_yok"]
    a = lst["items"][0]
    assert a["status"] == "varsayim" and a["tr_validated"] is False
    r = client.patch(f"/assumptions/{a['id']}", json={"status": "onayli", "literature": "Örnek kaynak"}, headers=H).json()
    assert r["status"] == "onayli" and r["tr_validated"] is True
    assert client.patch(f"/assumptions/{a['id']}", json={"status": "olmaz"}, headers=H).status_code == 422
    assert client.patch("/assumptions/99999999", json={"status": "onayli"}, headers=H).status_code == 404


def test_station_ignore_roundtrip(client):
    H = login(client, "analist")
    g, w, pl = _plan(client, H)
    r = client.post("/stations/4242/ignore", json={"plan_id": pl["id"], "reason": "kapalı istasyon"}, headers=H).json()
    assert r["ignored"] and r["reason"] == "kapalı istasyon"
    again = client.post("/stations/4242/ignore", json={"plan_id": pl["id"], "reason": "yeni"}, headers=H).json()
    assert again["reason"] == "yeni"
    d = client.delete(f"/stations/4242/ignore?plan_id={pl['id']}", headers=H).json()
    assert d["removed"] == 1 and d["ignored"] is False
    assert client.post("/stations/1/ignore", json={"plan_id": 99999999}, headers=H).status_code == 404


def test_survey_needs_consent(client):
    assert client.post("/survey", json={"consent": False, "answers": {"q1": "a"}}).status_code == 422
    r = client.post("/survey", json={"consent": True, "answers": {"q1": "a"}})
    assert r.status_code == 200 and r.json()["id"] > 0
    H = login(client, "analist")
    assert client.get("/survey/summary", headers=H).json()["responses"] >= 1


def test_expert_soft_delete(client):
    H = login(client, "analist")
    e = client.post("/experts", json={"label": "silinecek_test"}, headers=H).json()
    assert any(x["id"] == e["id"] for x in client.get("/experts", headers=H).json())
    assert client.delete(f"/experts/{e['id']}", headers=H).json()["deleted"] is True
    assert not any(x["id"] == e["id"] for x in client.get("/experts", headers=H).json())
    assert client.delete(f"/experts/{e['id']}", headers=H).status_code == 404


def test_charger_v2_in_cell_card(client):
    H = login(client, "analist")
    g, w, pl = _plan(client, H)
    pid = pl["id"]
    ex = client.get(f"/plans/{pid}/explain/{pl['picks'][0]['cell']}", headers=H).json()
    ch = ex["charger"]
    assert ch["current"] in ("DC", "AC") and {"inputs", "rule", "checks"} <= set(ch)


def test_pdf_export_is_a_pdf_when_weasyprint_is_present(client):
    pytest.importorskip("weasyprint")
    H = login(client, "analist")
    g, w, pl = _plan(client, H)
    r = client.get(f"/plans/{pl['id']}/export?format=pdf", headers=H)
    assert r.status_code == 200 and r.headers["content-type"] == "application/pdf"
    assert r.content[:5] == b"%PDF-" and len(r.content) > 5000
