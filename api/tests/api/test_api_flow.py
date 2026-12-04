"""End-to-end API flow on a seeded database (skipped when PostGIS is not reachable)."""
import os

import pytest

pytestmark = pytest.mark.db


@pytest.fixture(scope="module")
def client():
    os.environ.setdefault("JOBS_INLINE", "1")
    from sqlalchemy import text

    from sarjkarar.db import engine
    try:
        with engine().connect() as c:
            if not c.execute(text("select count(*) from district")).scalar():
                pytest.skip("database not seeded (make seed)")
    except Exception as e:  # noqa: BLE001
        pytest.skip(f"database not reachable: {e.__class__.__name__}")
    from fastapi.testclient import TestClient

    from sarjkarar.main import app
    return TestClient(app)


def login(client, role, name=None, store=True):
    r = client.post("/auth/login", json={"pseudonym": name or f"test_{role}", "role": role, "consent_read": True,
                                         "consent_store": store})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def test_health_and_licences(client):
    assert client.get("/health").status_code == 200
    lic = client.get("/licences").json()
    assert "OpenStreetMap" in lic["line"]


def test_login_rules(client):
    assert client.post("/auth/login", json={"pseudonym": "x_y", "role": "yatirimci", "consent_read": True}).status_code == 422
    assert client.post("/auth/login", json={"pseudonym": "x_y", "role": "analist", "consent_read": False}).status_code in (400, 422)


def test_full_flow(client):
    H = login(client, "analist")
    areas = client.get("/areas", headers=H).json()
    ck = next(a for a in (areas["areas"] if isinstance(areas, dict) else areas) if a["name"].startswith("Çankaya"))
    fresh = client.get("/layers/freshness", headers=H)
    assert fresh.status_code == 200
    g = client.post("/grid", json={"district_id": ck["idx"] if "idx" in ck else ck["id"], "frame": "demo_local"}, headers=H).json()
    assert g["counts"]["inside"] == 3202 and g["counts"]["eligible"] == 2018
    grp = client.get("/weights/group", headers=H).json()
    assert round(grp["cr"], 4) == 0.0087
    w = grp["weights"]
    sc = client.post("/score", json={"grid_id": g["grid_id"], "weights": w}, headers=H)
    assert sc.status_code == 200
    pv = client.post("/plans/preview", json={"grid_id": g["grid_id"], "weights": w}, headers=H).json()
    assert [p["cell"] for p in pv["picks"]] == [293, 1446, 2902, 2149, 2762, 1329, 2916, 328, 811, 2032]
    assert round(pv["coverage"], 4) == 0.4378
    saved = client.post("/plans", json={"grid_id": g["grid_id"], "weights": w}, headers=H)
    assert saved.status_code == 200, saved.text
    pid = saved.json()["id"]
    ex = client.get(f"/plans/{pid}/explain/1500", headers=H)
    assert ex.status_code == 200 and "why_not" in ex.json()
    for fmt in ("geojson", "csv"):
        r = client.get(f"/plans/{pid}/export?format={fmt}", headers=H)
        assert r.status_code == 200 and "OpenStreetMap" in r.text
    gj = client.get(f"/plans/{pid}/export?format=geojson", headers=H).json()
    assert gj["type"] == "FeatureCollection" and len(gj["features"]) == 10
    # karar verici approves, reason required
    K = login(client, "karar")
    assert client.post(f"/plans/{pid}/approve", json={"reason": ""}, headers=K).status_code in (400, 422)
    assert client.post(f"/plans/{pid}/approve", json={"reason": "test onayı"}, headers=K).status_code == 200
    # saha cannot see the plan screen
    S = login(client, "saha")
    assert client.post("/plans/preview", json={"grid_id": g["grid_id"], "weights": w}, headers=S).status_code == 403


def test_missing_layer_warning(client):
    H = login(client, "analist")
    areas = client.get("/areas", headers=H).json()
    lst = areas["areas"] if isinstance(areas, dict) else areas
    ck = next(a for a in lst if a["name"].startswith("Çankaya"))
    g = client.post("/grid", json={"district_id": ck.get("idx", ck.get("id")), "missing": ["trafo"]}, headers=H).json()
    assert "trafo" in g["warnings"] and g["available"][4] is False
