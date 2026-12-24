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


def test_layers_before_catch_all(client):
    H = login(client, "analist")
    p = client.get("/layers/parking_sites?bbox=32.7,39.8,32.9,40.0", headers=H)
    assert p.status_code == 200 and p.json()["type"] == "FeatureCollection"
    c = client.get("/layers/contradictions?bbox=32.7,39.8,32.9,40.0", headers=H).json()
    assert c["status"] == "ok" and all(f["properties"]["reason"] for f in c["features"])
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


def test_assumption_three_states(client):
    H = login(client, "analist")
    g, w, pl = _plan(client, H)
    url = f"/assumptions?plan_id={pl['id']}"
    lst = client.get(url, headers=H).json()
    a = lst["items"][0]
    assert a["state"] == "henuz" and lst["counts"]["henuz"] == len(lst["items"])
    for state, status in (("dogrulandi", "onayli"), ("celisiyor", "dogrulanmadi"), ("henuz", "varsayim")):
        r = client.put(f"/assumptions/{a['id']}", json={"state": state, "evidence": "örnek not"}, headers=H).json()
        assert (r["state"], r["status"], r["evidence"]) == (state, status, "örnek not")
        assert r["tr_validated"] is (state == "dogrulandi")
    client.patch(f"/assumptions/{a['id']}", json={"status": "veri_yok"}, headers=H)
    r = client.put(f"/assumptions/{a['id']}", json={"state": "henuz", "evidence": "sonraki adım"}, headers=H).json()
    assert r["status"] == "veri_yok"                                   # "not yet" keeps the more specific status
    assert client.put(f"/assumptions/{a['id']}", json={"state": "henuz"}, headers=H).status_code == 422
    assert client.put(f"/assumptions/{a['id']}", json={"state": "x", "evidence": "a"}, headers=H).status_code == 422
    assert client.put("/assumptions/99999999", json={"state": "henuz", "evidence": "a"}, headers=H).status_code == 404


def test_survey_counts_per_criterion(client):
    H = login(client, "analist")
    before = client.get("/survey", headers=H).json()
    client.post("/survey", json={"consent": True, "answers": {"trafik": 5, "rakip": True, "arsa": False}})
    client.post("/survey", json={"consent": True, "answers": {"criteria": ["trafik", "nufus"]}})
    after = client.get("/survey", headers=H).json()
    count = lambda r: {c["key"]: c["count"] for c in r["criteria"]}
    assert after["responses"] == before["responses"] + 2 and after["status"] == "ok"
    assert {k: count(after)[k] - count(before)[k] for k in count(after)} == {
        "trafik": 2, "nufus": 1, "market": 0, "anayol": 0, "elektrik": 0, "rakip": 1, "arsa": 0}
    assert after["criteria"][0]["ratings"]["5"] == before["criteria"][0]["ratings"]["5"] + 1
    for bad in ({"trafik": 9}, {"trafik": "çok"}, {"criteria": ["yok"]}, {"criteria": "trafik"}):
        assert client.post("/survey", json={"consent": True, "answers": bad}).status_code == 422
    assert client.get("/survey", headers=login(client, "saha")).status_code == 403


def test_expert_profile_and_opinion_date(client):
    H = login(client, "analist")
    e = client.post("/experts", json={"label": "tarih_testi", "profile": "ulaşım plancısı"}, headers=H).json()
    assert e["profile"] == "ulaşım plancısı" and e["answered_at"] is None
    client.put(f"/experts/{e['id']}/answers", json={"pairs": [0] * 21}, headers=H)
    got = next(x for x in client.get("/experts", headers=H).json() if x["id"] == e["id"])
    assert got["profile"] == "ulaşım plancısı" and got["answered_at"].startswith("20")
    client.delete(f"/experts/{e['id']}", headers=H)


def test_pareto_sweep(client):
    H = login(client, "analist")
    g, w, pl = _plan(client, H)
    r = client.post("/plans/pareto", json={"grid_id": g["grid_id"], "weights": w}, headers=H).json()
    assert [q["alpha"] for q in r["points"]] == [round(i / 10, 1) for i in range(11)]
    assert all(len(q["picks"]) == 10 and q["coverage"] > 0 for q in r["points"])
    assert client.post("/plans/pareto", json={"grid_id": g["grid_id"], "weights": w, "step": 0.01}, headers=H).status_code == 422
    assert client.post("/plans/pareto", json={"grid_id": g["grid_id"], "weights": w},
                       headers=login(client, "saha")).status_code == 403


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


def test_cell_card_plain_numbers(client):
    """The Veri cell card turns the 0-1 values back into people and metres; all are whole numbers >= 0 or None."""
    H = login(client, "analist")
    g, w, pl = _plan(client, H)
    c = client.get(f"/grid/{g['grid_id']}/cell/{pl['picks'][0]['cell']}", headers=H).json()
    for k in ("people_400m", "trafo_m", "dc_m", "road_m"):
        assert k in c and (c[k] is None or (isinstance(c[k], int) and c[k] >= 0))
    assert c["people_400m"] and c["people_400m"] > 0
    assert c["confidence_label"] in ("yüksek", "orta", "düşük")
