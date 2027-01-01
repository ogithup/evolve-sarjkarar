"""#70–#73: Yer seç, reason card checks, Güven job, presets. DB tests; skipped without a seeded PostGIS."""
import base64
import math
import time

import numpy as np
import pytest

from tests.api.test_api_flow import login

pytestmark = pytest.mark.db

LEVELS = {"trafik": "cok", "nufus": "cok", "market": "orta", "anayol": "orta", "rakip": "orta", "arsa": "az", "elektrik": "az"}


@pytest.fixture(scope="module")
def ctx(client):
    H = login(client, "analist")
    areas = client.get("/areas", headers=H).json()
    lst = areas["areas"] if isinstance(areas, dict) else areas
    ck = next(a for a in lst if a["name"].startswith("Çankaya"))
    g = client.post("/grid", json={"district_id": ck.get("idx", ck.get("id"))}, headers=H).json()
    found = client.get("/cells/search", params={"grid_id": g["grid_id"], "q": "ayranci"}, headers=H).json()
    assert found and found[0]["mahalle"].startswith("Ayrancı")
    return {"H": H, "g": g, "cell": found[0]["cell_id"]}


def _km(a, b):
    return math.hypot((a[0] - b[0]) * 111.32 * math.cos(math.radians(a[1])), (a[1] - b[1]) * 111.32)


def _post(client, ctx, **kw):
    body = {"grid_id": ctx["g"]["grid_id"], "cell_id": ctx["cell"], "radius_m": 1000, "count": 5, "levels": LEVELS, **kw}
    return client.post("/yer-sec", json=body, headers=ctx["H"])


def test_levels_give_the_mockup_weights(client, ctx):
    r = _post(client, ctx).json()
    assert r["weights"] == {"trafik": 0.214, "nufus": 0.214, "market": 0.143, "anayol": 0.143, "elektrik": 0.071,
                            "rakip": 0.143, "arsa": 0.071}
    assert _post(client, ctx, levels={**LEVELS, "trafik": "biraz"}).status_code == 422
    assert _post(client, ctx, levels={"uydurma": "az"}).status_code == 422


def test_suggestions_sorted_by_distance_spaced_and_inside_radius(client, ctx):
    for radius in (500, 1000, 2000):
        r = _post(client, ctx, radius_m=radius).json()
        assert r["status"] == "ok" and r["min_spacing_m"] == 300
        assert r["cell"]["id"] == ctx["cell"] and set(r["cell"]["checks"]) == {"eligible", "slope_ok", "not_excluded"}
        S = r["suggestions"]
        assert 1 <= len(S) <= 6 and [q["rank"] for q in S] == list(range(1, len(S) + 1))
        assert [q["dist_m"] for q in S] == sorted(q["dist_m"] for q in S)
        assert r["min_score"] == 40 and r["cell"]["suitable"] == (not r["cell"]["reasons"])
        assert [q["is_pick"] for q in S] == [r["cell"]["suitable"] and n == 0 for n in range(len(S))]
        if r["cell"]["suitable"]:
            assert S[0]["cell_id"] == ctx["cell"] and S[0]["dist_m"] == 0
        for q in S:
            assert _km(q["lonlat"], r["cell"]["lonlat"]) <= radius / 1000 + 0.08
            assert q["charger"]["type"] in ("AC", "DC") and q["charger"]["kw"] > 0
            assert q["wait_place"] is None or q["wait_place"]["dist_m"] <= 500
        for a in range(len(S)):
            for b in range(a + 1, len(S)):
                assert _km(S[a]["lonlat"], S[b]["lonlat"]) >= 0.299


def test_threshold_comes_from_config(client, ctx, monkeypatch):
    from sarjkarar.settings import config
    monkeypatch.setitem(config()["yer_sec"], "min_score", 101)
    r = _post(client, ctx).json()
    assert r["min_score"] == 101 and r["suggestions"] == [] and "101" in r["reason"]
    assert r["cell"]["suitable"] is False and r["cell"]["reasons"]


def test_unknown_cell_and_empty_radius(client, ctx):
    assert _post(client, ctx, cell_id="ZZZ-99").status_code == 422
    g = ctx["g"]
    el = np.frombuffer(base64.b64decode(g["el_b64"]), np.uint8)
    inside = np.frombuffer(base64.b64decode(g["inside_b64"]), np.uint8)
    nx = g["nx"]
    # an inside cell with no eligible cell within 100 m (itself and the 4 neighbours)
    lonely = next(i for i in np.flatnonzero(inside) if not any(
        0 <= j < len(el) and el[j] for j in (i, i - 1, i + 1, i - nx, i + nx)))
    r = _post(client, ctx, cell_id=str(int(lonely)), radius_m=100).json()
    assert r["status"] == "empty" and r["suggestions"] == [] and r["reason"]


def test_search_by_cell_id(client, ctx):
    got = client.get("/cells/search", params={"grid_id": ctx["g"]["grid_id"], "q": ctx["cell"].lower()}, headers=ctx["H"]).json()
    assert got[0]["cell_id"] == ctx["cell"] and len(got[0]["lonlat"]) == 2


@pytest.fixture(scope="module")
def plan(client, ctx):
    ys = {"grid_id": ctx["g"]["grid_id"], "cell_id": ctx["cell"], "radius_m": 1000, "count": 5, "levels": LEVELS}
    ans = client.post("/yer-sec", json=ys, headers=ctx["H"]).json()
    r = client.post("/plans", json={"grid_id": ctx["g"]["grid_id"], "weights": [1] * 7, "yer_sec": ys}, headers=ctx["H"])
    assert r.status_code == 200, r.text
    return {"ans": ans, "plan": r.json()}


def test_save_keeps_the_same_suggestions(client, ctx, plan):
    p, ans = plan["plan"], plan["ans"]
    assert [q["cell"] for q in p["picks"]] == [q["cell"] for q in ans["suggestions"]]
    assert p["yer_sec"]["cell_id"] == ctx["cell"] and p["yer_sec"]["radius_m"] == 1000 and p["mc_job"] is None
    assert p["k"] == len(ans["suggestions"]) and abs(p["d_min"] - 0.3) < 1e-6
    rep = client.post(f"/plans/{p['id']}/replay", headers=ctx["H"]).json()
    assert rep["identical"] is True


def test_reason_card_checks(client, ctx, plan):
    p = plan["plan"]
    for q in p["picks"]:
        r = client.get(f"/yer-sec/{p['id']}/suggestions/{q['seq']}/checks", headers=ctx["H"])
        assert r.status_code == 200, r.text
        c = r.json()
        assert c["rank"] == q["seq"] and c["setup"]["type"] in ("AC", "DC")
        assert set(c["hard_rules"]) == {"slope_ok", "not_excluded", "spacing_ok", "spacing_min_m"} and c["hard_rules"]["spacing_ok"]
        assert sum(c["contributions"].values()) == c["score"]
        keys = [x["key"] for x in c["operator_checks"]]
        assert keys == ["grid", "wait", "rival", "spacing", "park"]
        for x in c["operator_checks"]:
            assert x["state"] in ("ok", "warn", "ask", "unknown")
        park = c["operator_checks"][-1]
        assert park["state"] == "unknown" and park["note"] == "veri aranıyor"
        w = c["why_cell_not_first"]
        assert w["cell_id"] == ctx["cell"] and (w["best_score"] >= w["cell_score"] or w["is_suggestion"])
        assert c["sources"] and all("url" in s for s in c["sources"])
    assert client.get(f"/yer-sec/{p['id']}/suggestions/99/checks", headers=ctx["H"]).status_code == 404


def test_old_plan_is_not_a_yer_sec_plan(client, ctx):
    old = client.post("/plans", json={"grid_id": ctx["g"]["grid_id"], "weights": [1] * 7, "k": 3}, headers=ctx["H"]).json()
    assert old["yer_sec"] is None
    assert client.get(f"/yer-sec/{old['id']}/suggestions/1/checks", headers=ctx["H"]).status_code == 422
    assert client.post("/trust", json={"plan_id": old["id"]}, headers=ctx["H"]).status_code == 422


def test_trust_job(client, ctx, plan):
    p = plan["plan"]
    j = client.post("/trust", json={"plan_id": p["id"]}, headers=ctx["H"]).json()
    for _ in range(240):
        st = client.get("/jobs/" + j["job_id"], headers=ctx["H"]).json()
        if st["status"] in ("done", "failed", "cancelled"):
            break
        time.sleep(0.5)
    assert st["status"] == "done", st["error"]
    R = st["result"]
    n = len(p["picks"])
    assert R["summary"] and all(isinstance(s, str) for s in R["summary"])
    rob = R["robustness"]
    assert rob["tests"] == ["weights_40", "data_error", "cell_size", "scenario"] and len(rob["sites"]) == n
    assert rob["thresholds"] == {"good": 0.85, "mid": 0.60} and len({s["name"] for s in rob["sites"]}) == n
    assert sum(rob["counts"].values()) == n and all(0 <= s["rate"] <= 1 for s in rob["sites"])
    sc = R["scenarios"]
    assert sc["a"] == "trafik" and sc["b"] == "nufus" and len(sc["sites"]) == n
    assert set(sc["district"]) >= {"coverage", "access_800m", "gini"} and len(sc["district"]["gini"]) == 2
    bt = R["backtest"]
    assert bt["better_than_random"] == (bt["hits"] > bt["random_mean"])
    assert [o["rank"] for o in R["operator"]] == list(range(1, n + 1)) and all(o["park"] is None for o in R["operator"])
    assert client.post("/trust", json={"plan_id": p["id"], "a": "maliyet"}, headers=ctx["H"]).status_code == 422


def test_trust_cancel(client, ctx, plan):
    j = client.post("/trust", json={"plan_id": plan["plan"]["id"]}, headers=ctx["H"]).json()
    client.delete("/jobs/" + j["job_id"], headers=ctx["H"])
    st = client.get("/jobs/" + j["job_id"], headers=ctx["H"]).json()
    assert st["status"] in ("cancelled", "done")


def test_presets_old_and_new_shape(client, ctx):
    H = ctx["H"]
    new = client.get("/scenarios/presets", headers=H).json()
    assert [x["key"] for x in new] == ["trafik", "nufus", "esit"] and new[2]["label"] == "Dengeli"
    assert abs(sum(new[0]["weights"]) - 1) < 1e-3 and new[0]["levels"]["trafik"] == "cok"
    old = client.get("/scenarios/presets?w=0.28,0.22,0.16,0.12,0.07,0.10,0.05", headers=H).json()
    assert set(old) == {"simdi", "trafik", "nufus", "esit", "maliyet"} and old["trafik"]["weights"][0] == 0.45
    assert old["trafik"]["levels"]["trafik"] == "cok" and "levels" not in old["maliyet"]


def test_old_compare_and_backtest_still_work(client, ctx):
    H, gid = ctx["H"], ctx["g"]["grid_id"]
    w = [0.28, 0.22, 0.16, 0.12, 0.07, 0.10, 0.05]
    c = client.post("/scenarios/compare", json={"grid_id": gid, "a": w, "b": [1 / 7] * 7}, headers=H).json()
    assert len(c["a"]["picks"]) == 10 and c["common"] + c["different"] == 10
    b = client.post("/backtest", json={"grid_id": gid, "source": "ocm2023", "weights": w}, headers=H).json()
    assert b["source"] == "ocm2023" and "random_mean" in b
    assert client.post("/backtest", json={"grid_id": gid, "source": "xyz", "weights": w}, headers=H).status_code == 422


def test_roles(client, ctx):
    # the Uzman (görüş veren) role was taken out on 24 Dec 2026
    assert client.post("/auth/login", json={"pseudonym": "u1", "role": "uzman", "consent_read": True}).status_code == 422
    S = login(client, "saha")
    assert client.post("/trust", json={"plan_id": 1}, headers=S).status_code == 403


def test_count_goes_up_to_15(client, ctx):
    r = _post(client, ctx, count=15, radius_m=2000)
    assert r.status_code == 200 and len(r.json()["suggestions"]) <= 16
    assert _post(client, ctx, count=16).status_code == 422
    assert _post(client, ctx, count=0).status_code == 422


ORTA = {"capex_per_kw_tl": 16700, "grid_connection_tl": 600000, "tariff_tl_per_kwh": 12.4, "energy_cost_tl_per_kwh": 6.1,
        "kwh_per_session": 29, "opex_share_of_capex": 0.1, "discount_rate": 0.1, "site_area_m2": 50}
# the ready (Orta) list of an AC suggestion (#120); ORTA above is the DC one
ORTA_AC = {"capex_per_kw_tl": 2243, "grid_connection_tl": 45950, "tariff_tl_per_kwh": 8.25, "energy_cost_tl_per_kwh": 6.11,
           "kwh_per_session": 20.4, "opex_share_of_capex": 0.1, "discount_rate": 0.1, "site_area_m2": 20}
LISTS = {"AC": ORTA_AC, "DC": ORTA}


def test_live_money_batch(client, ctx, plan):
    p = plan["plan"]
    url = "/finance/evaluate-batch"
    empty = client.post(url, json={"plan_id": p["id"]}, headers=ctx["H"]).json()
    assert len(empty["items"]) == len(p["picks"]) and empty["auto_sessions"] and empty["district"].startswith("Çankaya")
    for it in empty["items"]:
        # nothing typed: every box stands for the Orta list of the suggestion's own type, and the answer names them
        assert it["from_list"] == sorted(ORTA) and it["result"]["net_year_tl"] is not None and it["demand"]["used"] > 0
        assert {k: it["used_inputs"][k] for k in ORTA} == LISTS[it["type"]]
        assert 0.5 <= it["demand"]["k_cell"] <= 1.5 and 0.8 <= it["demand"]["k_ses"] <= 1.2
    full = client.post(url, json={"plan_id": p["id"], "inputs": ORTA}, headers=ctx["H"]).json()
    assert all(it["result"]["status"] == "tam" and it["from_list"] == [] for it in full["items"])
    part = client.post(url, json={"plan_id": p["id"], "inputs": {"tariff_tl_per_kwh": 9, "site_area_m2": 30}}, headers=ctx["H"]).json()
    assert all(it["from_list"] == sorted(set(ORTA) - {"tariff_tl_per_kwh", "site_area_m2"}) for it in part["items"])
    assert all(it["used_inputs"]["tariff_tl_per_kwh"] == 9 and it["used_inputs"]["site_area_m2"] == 30 for it in part["items"])
    if full["rent"]:
        assert all(it["result"]["rent_year_tl"] == pytest.approx(full["rent"]["tl_per_m2_year"] * 50) for it in full["items"])
    # typed sessions: every suggestion of the same type uses the same demand (Elle)
    same = client.post(url, json={"plan_id": p["id"], "inputs": {**ORTA, "sessions_per_day": 10}}, headers=ctx["H"]).json()
    assert not same["auto_sessions"] and {it["demand"]["used"] for it in same["items"]} == {10}
    one = client.post(url, json={"plan_id": p["id"], "inputs": ORTA, "ranks": [1]}, headers=ctx["H"]).json()
    assert [it["rank"] for it in one["items"]] == [1]
    assert client.post(url, json={"plan_id": p["id"], "inputs": {"tariff_tl_per_kwh": -1}}, headers=ctx["H"]).status_code == 422


def test_money_thresholds_for_every_suggestion(client, ctx, plan):
    """Gerekçe kartı: for each suggestion, how much of each input is enough (5 y / 3 y), worked out on that
    suggestion's own cell and charger type; an empty box stands for the Orta price list."""
    p = plan["plan"]
    url = "/finance/thresholds"
    seen = []
    for q in p["picks"]:
        r = client.post(url, json={"plan_id": p["id"], "rank": q["seq"]}, headers=ctx["H"])
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["rank"] == q["seq"] and d["limits"] == {"good": 5, "great": 3} and d["type"] in ("AC", "DC")
        th = d["thresholds"]
        assert {"tariff_tl_per_kwh", "sessions_per_day", "capex_per_kw_tl", "site_area_m2"} <= set(th)
        assert "discount_rate" not in th
        # single "5 yıl" / "3 yıl" button: every box together, and typed boxes do not change the set
        fl = d["fill"]
        assert set(fl) == {"5", "3"}
        if fl["5"] and fl["3"]:
            assert set(fl["5"]) >= {"capex_per_kw_tl", "tariff_tl_per_kwh", "sessions_per_day"} and "discount_rate" not in fl["5"]
            assert fl["3"]["sessions_per_day"] > fl["5"]["sessions_per_day"] and fl["3"]["capex_per_kw_tl"] < fl["5"]["capex_per_kw_tl"]
            back = client.post("/finance/evaluate-batch", json={"plan_id": p["id"], "inputs": fl["5"], "ranks": [q["seq"]]}, headers=ctx["H"]).json()
            assert back["items"][0]["result"]["payback_years"] == pytest.approx(5, abs=0.05)
            typed = client.post(url, json={"plan_id": p["id"], "rank": q["seq"], "inputs": {"tariff_tl_per_kwh": 99}}, headers=ctx["H"]).json()
            assert typed["fill"] == fl
        assert th["sessions_per_day"]["5"]["kind"] in ("min", "any") and th["capex_per_kw_tl"]["5"]["kind"] in ("max", "never", "any")
        assert d["demand"]["used"] == pytest.approx(d["demand"]["estimate"], abs=0.01)      # nothing typed: the cell's own demand
        # what stands for the empty boxes is the Orta list of the suggestion's own type
        assert {k: d["used"][k] for k in ORTA} == LISTS[d["type"]] and d["reference"] == LISTS[d["type"]]
        if th["sessions_per_day"]["5"]["kind"] == "min" and th["sessions_per_day"]["3"]["kind"] == "min":
            assert th["sessions_per_day"]["3"]["value"] >= th["sessions_per_day"]["5"]["value"]
        # the threshold is the point where the payback is 5 years: feed it back to the live batch
        t12 = th["sessions_per_day"]["5"]
        if t12["kind"] == "min":
            ref = {k: v for k, v in d["used"].items() if k in ORTA or k == "rent_tl_per_m2_year"}
            back = client.post("/finance/evaluate-batch", json={"plan_id": p["id"], "inputs": {**ref, "sessions_per_day": t12["value"]},
                                                              "ranks": [q["seq"]]}, headers=ctx["H"]).json()
            assert back["items"][0]["result"]["payback_years"] == pytest.approx(5, abs=0.05)
        seen.append(d)
    if len({x["type"] for x in seen}) > 1:                       # AC and DC are priced with their own kWh per car
        assert len({x["used"]["kwh_per_session"] for x in seen}) > 1
    # a typed value stands for itself, the others stay the list
    typed = client.post(url, json={"plan_id": p["id"], "rank": 1, "inputs": {"tariff_tl_per_kwh": 20, "sessions_per_day": 7}},
                        headers=ctx["H"]).json()
    assert typed["used"]["tariff_tl_per_kwh"] == 20 and typed["demand"]["used"] == 7 and typed["demand"]["estimate"] != 7
    assert "tariff_tl_per_kwh" not in typed["reference"]
    assert client.post(url, json={"plan_id": p["id"], "rank": 40}, headers=ctx["H"]).status_code == 404
    assert client.post(url, json={"plan_id": p["id"], "rank": 1, "inputs": {"tariff_tl_per_kwh": -1}}, headers=ctx["H"]).status_code == 422


def test_places_named_in_sentences_have_coordinates(client, ctx, plan):
    """24 Dec: every place a sentence names (trafo, rival, waiting place, main road, next suggestion) has a point,
    measured from the same point as its distance."""
    import math
    def metres(a, b):
        k = 111320.0
        return math.hypot((a[0] - b[0]) * k * math.cos(math.radians(a[1])), (a[1] - b[1]) * k)
    ans, pl = plan["ans"], plan["plan"]
    for q in ans["suggestions"]:
        P = q["places"]
        if q["trafo_m"] is not None:
            assert P["trafo"]["dist_m"] == q["trafo_m"] and "OSM" in P["trafo"]["label"]
            assert abs(metres(P["trafo"]["from"], P["trafo"]["lonlat"]) - q["trafo_m"]) < 0.05 * q["trafo_m"] + 15
        if q["rival_m"] is not None:
            assert P["rival"]["dist_m"] == q["rival_m"]
        if q["wait_place"]:
            assert P["wait"]["dist_m"] == q["wait_place"]["dist_m"]
        if len(ans["suggestions"]) > 1:
            assert P["spacing"]["rank"] != q["rank"]
    c = client.get(f"/yer-sec/{pl['id']}/suggestions/1/checks", headers=ctx["H"]).json()
    rows = {r["key"]: r for r in c["operator_checks"]}
    if rows["grid"]["value_m"] is not None:
        assert c["places"]["grid" if "grid" in c["places"] else "trafo"]["dist_m"] == rows["grid"]["value_m"]
    if "road" in c["places"]:
        assert abs(c["places"]["road"]["dist_m"] - c["setup"]["rule"]["road_m"]) <= 30
    w = client.get(f"/yer-sec/{pl['id']}/warnings", headers=ctx["H"]).json()
    assert all("places" in x for x in w["items"])


def test_money_per_suggestion_and_choice(client, ctx, plan):
    p = plan["plan"]
    pid, seqs = p["id"], [q["seq"] for q in p["picks"]]
    url = f"/plans/{pid}/money"
    m = client.get(url, headers=ctx["H"]).json()
    assert m["saved"] == {} and m["choice"]["rank"] is None and m["choice"]["missing"] == seqs
    # per_rank on the live batch: the suggestion's own values replace the common ones
    live = client.post("/finance/evaluate-batch", json={"plan_id": pid, "inputs": ORTA,
                                                        "per_rank": {str(seqs[0]): {**ORTA, "tariff_tl_per_kwh": 20}}}, headers=ctx["H"]).json()
    own = {it["rank"]: it["own_inputs"] for it in live["items"]}
    assert own[seqs[0]] and not any(own[q] for q in seqs[1:])
    # saving one suggestion: a choice exists but is not final while others are missing
    K = login(client, "karar")
    assert client.put(url, json={"seq": seqs[0], "inputs": ORTA}, headers=K).status_code == 403
    m = client.put(url, json={"seq": seqs[0], "inputs": ORTA, "scenario": "orta"}, headers=ctx["H"]).json()
    assert set(m["saved"]) == {str(seqs[0])} and m["saved"][str(seqs[0])]["scenario"] == "orta"
    assert m["choice"]["rank"] == seqs[0] and not m["choice"]["final"] and m["choice"]["missing"] == seqs[1:]
    # every suggestion saved, one with a much higher tariff: it wins and the choice is final
    for q in seqs[1:]:
        client.put(url, json={"seq": q, "inputs": ORTA}, headers=ctx["H"])
    m = client.put(url, json={"seq": seqs[-1], "inputs": {**ORTA, "tariff_tl_per_kwh": 25}}, headers=ctx["H"]).json()
    ch = m["choice"]
    assert ch["final"] and ch["missing"] == [] and sorted(ch["ranking"]) == sorted(seqs)
    if m["items"][-1]["result"]["payback_years"] is not None:
        assert ch["rank"] == seqs[-1]
    assert client.get(url, headers=K).json()["choice"] == ch                         # the decision maker sees the same
    assert client.get(f"/plans/{pid}", headers=ctx["H"]).json()["money_saved"] == seqs
    # empty inputs remove the values again
    m = client.put(url, json={"seq": seqs[-1], "inputs": {}}, headers=ctx["H"]).json()
    assert str(seqs[-1]) not in m["saved"] and m["choice"]["missing"] == [seqs[-1]]
    assert client.put(url, json={"seq": 49, "inputs": ORTA}, headers=ctx["H"]).status_code == 404


def test_suggestions_and_plan_carry_pin_warnings(client, ctx, plan):
    ans = plan["ans"]
    lim = ans["warn_limits"]
    assert lim["trafo_warn_m"] == 1000 and lim["edge_margin"] == 5 and lim["payback_bad_y"] == 5 and lim["payback_warn_y"] == 3
    for q in ans["suggestions"]:
        assert {"trafo_m", "rival_m", "wait_m", "warnings"} <= set(q)
        assert all(w["level"] in ("r", "o", "u") for w in q["warnings"])
        far = q["trafo_m"] is None or q["trafo_m"] > lim["trafo_search_m"]
        assert far == any(w["code"] == "grid_far" for w in q["warnings"])
    pid = plan["plan"]["id"]
    w = client.get(f"/yer-sec/{pid}/warnings", headers=ctx["H"]).json()
    assert [x["rank"] for x in w["items"]] == [q["seq"] for q in plan["plan"]["picks"]]
    assert [x["warnings"] for x in w["items"]] == [q["warnings"] for q in ans["suggestions"]]
    assert client.get(f"/yer-sec/{pid}/warnings", headers=login(client, "karar")).status_code == 200


def test_submit_return_approve_flow(client, ctx, plan):
    pid = plan["plan"]["id"]
    K = login(client, "karar")
    p = client.get(f"/plans/{pid}", headers=ctx["H"]).json()
    assert p["review"]["state"] == "taslak" and p["field"] == []
    assert client.post(f"/plans/{pid}/submit", json={"note": "x"}, headers=K).status_code == 403
    r = client.post(f"/plans/{pid}/submit", json={"note": "rakip yakın", "money_inputs": {"tariff_tl_per_kwh": 12.4}}, headers=ctx["H"])
    assert r.status_code == 200 and r.json()["review"]["state"] == "gonderildi"
    assert r.json()["review"]["money_inputs"] == {"tariff_tl_per_kwh": 12.4}
    assert client.post(f"/plans/{pid}/return", json={"reason": ""}, headers=K).status_code == 422
    assert client.post(f"/plans/{pid}/return", json={"reason": "x"}, headers=ctx["H"]).status_code == 403
    r = client.post(f"/plans/{pid}/return", json={"reason": "Trafo uzak, EDAŞ'a sorun"}, headers=K).json()
    assert r["review"]["state"] == "geri_gonderildi" and r["review"]["reason"].startswith("Trafo")
    client.post(f"/plans/{pid}/submit", json={"note": "sorduk"}, headers=ctx["H"])
    r = client.post(f"/plans/{pid}/approve", json={"reason": "uygun"}, headers=K)
    assert r.status_code == 200, r.text
    rv = r.json()["review"]
    assert rv["state"] == "onaylandi" and [h["state"] for h in rv["history"]] == ["gonderildi", "geri_gonderildi", "gonderildi", "onaylandi"]


def test_trust_run_is_kept_on_the_plan_and_field_request(client, ctx, plan):
    pid = plan["plan"]["id"]
    jid = client.post("/trust", json={"plan_id": pid}, headers=ctx["H"]).json()["job_id"]
    p = client.get(f"/plans/{pid}", headers=login(client, "karar")).json()
    assert p["trust_job"]["id"] == jid and p["trust_job"]["role"] == "analist"
    assert client.post(f"/plans/{pid}/field-request", json={"seq": 49}, headers=ctx["H"]).status_code == 404
    assert client.post(f"/plans/{pid}/field-request", json={"seq": 2}, headers=ctx["H"]).json()["field_request"] == [2]
    tasks = client.get("/field/tasks", headers=login(client, "saha")).json()["tasks"]
    mine = [t for t in tasks if t["plan_id"] == pid and t["seq"] == 2]
    assert mine and mine[0]["requested"] is True


def _run_trust(client, ctx, pid):
    j = client.post("/trust", json={"plan_id": pid}, headers=ctx["H"]).json()
    for _ in range(240):
        st = client.get("/jobs/" + j["job_id"], headers=ctx["H"]).json()
        if st["status"] in ("done", "failed", "cancelled"):
            break
        time.sleep(0.5)
    assert st["status"] == "done", st["error"]
    return st["result"]


def _new_plan(client, ctx):
    ys = {"grid_id": ctx["g"]["grid_id"], "cell_id": ctx["cell"], "radius_m": 1000, "count": 5, "levels": LEVELS}
    return client.post("/plans", json={"grid_id": ctx["g"]["grid_id"], "weights": [1] * 7, "yer_sec": ys}, headers=ctx["H"]).json()


def test_first_site_percent_by_score_then_by_money(client, ctx):
    p = _new_plan(client, ctx)
    pid, seqs = p["id"], [q["seq"] for q in p["picks"]]
    a = _run_trust(client, ctx, pid)
    f = a["first"]
    assert f["basis"] == "score" and f["final"] is False and f["money_missing"] == len(seqs) and f["money_at"] == {}
    assert 0 < f["runs"] <= 101 and sum(s["percent"] for s in f["sites"]) == 100
    top = max(s["percent"] for s in f["sites"])
    assert f["sites"][f["order"][0] - 1]["percent"] == top and sorted(f["order"]) == seqs and f["close_margin"] == 10
    # the same seed gives the same answer, and the robustness rates are what they were
    b = _run_trust(client, ctx, pid)
    assert b["first"] == f and b["robustness"]["sites"] == a["robustness"]["sites"]
    # money saved for every suggestion: the money rule decides, and the answer says which values it used
    url = f"/plans/{pid}/money"
    for q in seqs:
        m = client.put(url, json={"seq": q, "inputs": ORTA}, headers=ctx["H"]).json()
    c = _run_trust(client, ctx, pid)["first"]
    assert c["basis"] == "money" and c["final"] is True and c["money_missing"] == 0
    assert set(c["money_at"]) == {str(q) for q in seqs} and sum(s["percent"] for s in c["sites"]) == 100
    assert _run_trust(client, ctx, pid)["first"] == c
    assert m["choice"]["final"]
    # one suggestion without values: back to the score, marked provisional
    client.put(url, json={"seq": seqs[0], "inputs": {}}, headers=ctx["H"])
    d = _run_trust(client, ctx, pid)["first"]
    assert d["basis"] == "score" and d["final"] is False and d["money_missing"] == 1


def _empty_boxes(client, ctx, typ):
    """A saved plan with a suggestion of this charger type, priced with every box empty: by the button
    (evaluate-batch), by the top sentence (thresholds) and by the saved-plan answer (GET /plans/{id}/money)."""
    for radius in (1000, 2000, 500):
        ys = {"grid_id": ctx["g"]["grid_id"], "cell_id": ctx["cell"], "radius_m": radius, "count": 15, "levels": LEVELS}
        p = client.post("/plans", json={"grid_id": ctx["g"]["grid_id"], "weights": [1] * 7, "yer_sec": ys}, headers=ctx["H"]).json()
        q = next((q for q in p["picks"] if q["charger"] == typ), None)       # a saved plan keeps type and kW apart
        if q:
            break
    else:
        pytest.skip(f"no {typ} suggestion around the test cell")
    body = {"plan_id": p["id"]}
    it = client.post("/finance/evaluate-batch", json={**body, "ranks": [q["seq"]]}, headers=ctx["H"]).json()["items"][0]
    th = client.post("/finance/thresholds", json={**body, "rank": q["seq"]}, headers=ctx["H"]).json()
    saved = next(x for x in client.get(f"/plans/{p['id']}/money", headers=ctx["H"]).json()["items"] if x["rank"] == q["seq"])
    return p, q, it, th, saved


def test_ac_suggestion_with_empty_boxes_uses_the_ac_list(client, ctx):
    """#120: the button and the top sentence give the same payback, from the AC list and not the DC one."""
    p, q, it, th, saved = _empty_boxes(client, ctx, "AC")
    r = it["result"]
    assert it["type"] == "AC" and it["from_list"] == sorted(ORTA_AC) and "net_year" not in r["missing"]
    assert r["capex_tl"] == pytest.approx(2243 * it["kw"] + 45950) and r["capex_tl"] < 600000
    assert r["payback_years"] == th["payback_years"] == saved["result"]["payback_years"]
    assert r["net_year_tl"] == pytest.approx(saved["result"]["net_year_tl"])
    # the same values typed give the same answer, with nothing taken from the list
    typed = client.post("/finance/evaluate-batch", json={"plan_id": p["id"], "ranks": [q["seq"]], "inputs": ORTA_AC},
                        headers=ctx["H"]).json()["items"][0]
    assert typed["from_list"] == [] and typed["result"]["payback_years"] == r["payback_years"]
    assert it["range"]["orta"] == r["payback_years"]


def test_dc_suggestion_with_empty_boxes_is_the_dc_list_as_before(client, ctx):
    p, q, it, th, saved = _empty_boxes(client, ctx, "DC")
    r = it["result"]
    assert r["capex_tl"] == pytest.approx(16700 * it["kw"] + 600000)
    assert r["payback_years"] == th["payback_years"] == saved["result"]["payback_years"] == it["range"]["orta"]
    typed = client.post("/finance/evaluate-batch", json={"plan_id": p["id"], "ranks": [q["seq"]], "inputs": ORTA},
                        headers=ctx["H"]).json()["items"][0]
    assert typed["result"]["payback_years"] == r["payback_years"] and typed["result"]["net_year_tl"] == pytest.approx(r["net_year_tl"])


FACT_KEYS = {"transit", "kgm", "road", "trafo", "line", "wait", "poi", "rival", "unreg", "land", "values", "crit", "inner"}


def test_suggestions_carry_the_facts_around_the_pin(client, ctx):
    r = _post(client, ctx).json()
    assert FACT_KEYS <= set(r["cell"]["facts"])
    for q in r["suggestions"]:
        f = q["facts"]
        assert FACT_KEYS <= set(f) and f["inner"] is True
        assert set(f["transit"]) == {"has_layer", "bus", "metro"}
        for k in ("bus", "metro"):
            if f["transit"][k]:
                assert f["transit"][k]["dist_m"] >= 0 and len(f["transit"][k]["lonlat"]) == 2
        for v in f["values"].values():
            assert v is None or 0 <= v <= 1
        # the warning and the fact read the same nearest rival
        w = next((x for x in q["warnings"] if x["code"] == "rival_near"), None)
        if w:
            assert w["src"] in ("dc", "unreg") and w["value"] == min(x for x in (q["rival_dc_m"], q["rival_unreg_m"]) if x is not None)


def test_reason_card_checks_carry_facts_of_both_cells(client, ctx, plan):
    p = plan["plan"]
    c = client.get(f"/yer-sec/{p['id']}/suggestions/1/checks", headers=ctx["H"]).json()
    assert FACT_KEYS <= set(c["facts"]) and FACT_KEYS <= set(c["chosen_facts"])
