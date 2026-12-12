"""POST /advise (#18) and ignored stations in the grid (#16). DB tests; skipped without a seeded PostGIS."""
import base64
import math

import numpy as np
import pytest

from tests.api.test_api_flow import login

pytestmark = pytest.mark.db


def _grid(client, H, **extra):
    areas = client.get("/areas", headers=H).json()
    lst = areas["areas"] if isinstance(areas, dict) else areas
    ck = next(a for a in lst if a["name"].startswith("Çankaya"))
    r = client.post("/grid", json={"district_id": ck.get("idx", ck.get("id")), **extra}, headers=H)
    assert r.status_code == 200, r.text
    return r.json()


def _km(a, b):
    return math.hypot((a[0] - b[0]) * 111.32 * math.cos(math.radians(a[1])), (a[1] - b[1]) * 111.32)


def test_advise_radius_returns_ranked_points(client):
    H = login(client, "analist")
    g = _grid(client, H)
    r = client.post("/advise", json={"grid_id": g["grid_id"], "center": g["center"], "radius_m": 1000}, headers=H).json()
    assert r["status"] == "ok" and r["suggestions"]
    scores = [q["score"] for q in r["suggestions"]]
    assert scores == sorted(scores, reverse=True)
    for q in r["suggestions"]:
        assert _km(q["lonlat"], g["center"]) <= 1.1 and q["distance_m"] <= 1100
        assert q["charger"]["current"] in ("AC", "DC") and q["why"] and len(q["parts"]) == 7
        assert [x["key"] for x in q["rules"]] == ["slope", "excluded", "spacing"] and all(x["ok"] for x in q["rules"])
        assert q["money"]["capex_tl"] is None and q["money"]["status"] == "veri aranıyor"
    assert r["budget"] is None


def test_advise_polygon_type_count_and_money(client):
    H = login(client, "analist")
    g = _grid(client, H)
    lon, lat = g["center"]
    poly = [[lon - 0.02, lat - 0.015], [lon + 0.02, lat - 0.015], [lon + 0.02, lat + 0.015], [lon - 0.02, lat + 0.015]]
    body = {"grid_id": g["grid_id"], "polygon": poly, "count": 2, "type": "ac", "site": "buy", "budget_max": 500000,
            "finance": {"capex_per_kw_tl": 1000, "grid_connection_tl": 50000}}
    r = client.post("/advise", json=body, headers=H).json()
    assert r["area"]["type"] == "polygon" and len(r["suggestions"]) == 2
    for q in r["suggestions"]:
        assert q["charger"] == {**q["charger"], "current": "AC", "kw": 22, "why": "user_choice"}
        assert q["money"]["capex_tl"] == 72000
    # the land price is unknown, so a budget for buying cannot be judged
    assert r["budget"]["within"] is None and r["budget"]["status"] == "veri aranıyor"
    r = client.post("/advise", json={**body, "site": "have"}, headers=H).json()
    assert r["budget"]["total_capex_tl"] == 144000 and r["budget"]["within"] is True


def test_advise_snaps_to_a_loaded_polygon(client):
    from sqlalchemy import text

    from sarjkarar.db import engine
    H = login(client, "analist")
    g = _grid(client, H)
    body = {"grid_id": g["grid_id"], "center": g["center"], "radius_m": 1000, "count": 1}
    first = client.post("/advise", json=body, headers=H).json()["suggestions"][0]
    assert first["polygon"] is None and first["polygon_note"]
    lon, lat = first["lonlat"]
    ring = [(lon + dx, lat + dy) for dx, dy in ((-3e-4, -3e-4), (3e-4, -3e-4), (3e-4, 3e-4), (-3e-4, 3e-4), (-3e-4, -3e-4))]
    wkt = "MULTIPOLYGON(((" + ",".join(f"{a} {b}" for a, b in ring) + ")))"
    with engine().begin() as c:
        pid = c.execute(text("INSERT INTO parking_site (kind, name, area_m2, geom, source) VALUES "
                             "('parking', 'test otoparkı', 3000, ST_GeomFromText(:g, 4326), 'test') RETURNING id"),
                        {"g": wkt}).scalar()
    try:
        got = client.post("/advise", json=body, headers=H).json()["suggestions"][0]
        assert got["polygon"]["id"] == pid and got["polygon"]["geometry"]["type"] == "MultiPolygon"
        assert got["polygon_note"] is None and all(x["ok"] for x in got["rules"])
    finally:
        with engine().begin() as c:
            c.execute(text("DELETE FROM parking_site WHERE id=:i"), {"i": pid})


def test_advise_outside_the_window_and_bad_input(client):
    H = login(client, "analist")
    g = _grid(client, H)
    far = [g["center"][0] + 1.0, g["center"][1]]
    r = client.post("/advise", json={"grid_id": g["grid_id"], "center": far, "radius_m": 500}, headers=H).json()
    assert r["suggestions"] == [] and r["better_outside"]["gain"] is None and r["notes"]
    ok = {"grid_id": g["grid_id"], "center": g["center"], "radius_m": 500}
    assert client.post("/advise", json={**ok, "grid_id": "x"}, headers=H).status_code == 422
    assert client.post("/advise", json={"grid_id": g["grid_id"]}, headers=H).status_code == 422
    assert client.post("/advise", json={"grid_id": g["grid_id"], "center": g["center"]}, headers=H).status_code == 422
    assert client.post("/advise", json={"grid_id": g["grid_id"], "polygon": [g["center"]]}, headers=H).status_code == 422
    assert client.post("/advise", json={**ok, "type": "x"}, headers=H).status_code == 422
    assert client.post("/advise", json=ok, headers=login(client, "saha")).status_code == 403


def test_ignoring_a_station_changes_the_competition_score(client):
    H = login(client, "analist")
    before = _grid(client, H)
    lon, lat = before["center"]
    fc = client.get(f"/layers/stations?bbox={lon - 0.05},{lat - 0.04},{lon + 0.05},{lat + 0.04}", headers=H).json()
    dc = [f for f in fc["features"] if f["properties"].get("seq") and f["properties"].get("dc")
          and f["properties"].get("public")]
    assert dc, "no public DC station near the window centre"
    seq = min(dc, key=lambda f: _km(f["geometry"]["coordinates"], [lon, lat]))["properties"]["seq"]
    rakip = lambda g: np.frombuffer(base64.b64decode(g["crit_b64"]), np.float32).reshape(7, -1)[5]
    try:
        assert client.post(f"/stations/{seq}/ignore", json={"reason": "kapalı"}, headers=H).status_code == 200
        after = _grid(client, H)
        assert after["grid_id"] != before["grid_id"] and seq in after["ignored_stations"]
        assert (np.abs(rakip(after) - rakip(before)) > 1e-4).any()
        w = client.get("/weights/group", headers=H).json()["weights"]
        pl = client.post("/plans", json={"grid_id": after["grid_id"], "weights": w}, headers=H).json()
        got = client.get(f"/plans/{pl['id']}/ignored", headers=H).json()
        assert seq in got["applied"] and any(x["station_id"] == seq for x in got["items"])
    finally:
        client.delete(f"/stations/{seq}/ignore", headers=H)
    again = _grid(client, H)
    assert again["grid_id"] == before["grid_id"]           # empty list: the same grid as before
    # a mark that belongs to one plan applies only when the grid is asked for that plan
    client.post(f"/stations/{seq}/ignore", json={"plan_id": pl["id"]}, headers=H)
    assert seq not in _grid(client, H)["ignored_stations"]
    assert seq in _grid(client, H, plan_id=pl["id"])["ignored_stations"]
    assert client.get("/plans/99999999/ignored", headers=H).status_code == 404
