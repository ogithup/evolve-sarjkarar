"""Explanations (demo startWhy, runnerUp, the 'why not' card) + minimal L1 weight change by LP."""
from __future__ import annotations

import numpy as np

from .params import NK
from .plan import make_plan
from .robust import shift_w
from .score import contrib, score


def why_not(g, sc, plan, i: int, d_min: float, bans=None) -> dict:
    """Reason a cell is not picked, in the demo's order of priority."""
    if i in plan.picks:
        return {"code": "picked"}
    if not g.inside[i]:
        return {"code": "outside"}
    if g.mask[i]:
        return {"code": "masked", "kind": int(g.mask[i])}
    if bans is not None and bans[i]:
        return {"code": "banned"}
    if plan.picks:
        x, y = g.xy(i)
        px, py = g.xy(np.asarray(plan.picks))
        d = np.hypot(px - x, py - y)
        j = int(np.argmin(d))
        if d[j] < d_min:
            return {"code": "dmin", "m": round(float(d[j]) * 1000), "near_seq": j + 1}
        low = min(float(sc[p]) for p in plan.picks)
        if float(sc[i]) < low:
            return {"code": "score", "score": float(sc[i]), "lowest": low}
    return {"code": "covered"}


def what_if(g, w, plan_kw: dict, i: int, max_d: int = 30, progress=None) -> dict | None:
    """Smallest single-criterion increase (1..30 points) that puts cell i into the plan."""
    w = np.asarray(w, np.float64)
    for d in range(1, max_d + 1):
        for k in range(NK):
            to = w[k] + d / 100
            if to < 0.95 and i in make_plan(g, score(g.crit, shift_w(w, k, to), g.el), **plan_kw).picks:
                return {"k": k, "from": float(w[k]), "to": float(to)}
        if progress and not progress(d, max_d):
            return None
    return {"k": -1}


def min_l1_change(crit, w, i: int, j: int) -> dict:
    """Smallest L1 change of w (sum 1, w >= 0) with score_i(w') >= score_j(w') (scipy linprog).

    j is the weakest current pick, so the answer is the score-based threshold; the plan-based check
    (what_if) then confirms it with the greedy plan.
    """
    from scipy.optimize import linprog
    w = np.asarray(w, np.float64)
    dlt = crit[:, i].astype(np.float64) - crit[:, j].astype(np.float64)
    n = len(w)
    # variables: w' (n), t (n);  min sum t ; t >= w' - w ; t >= w - w'
    c = np.r_[np.zeros(n), np.ones(n)]
    A_ub = np.vstack([np.c_[np.eye(n), -np.eye(n)], np.c_[-np.eye(n), -np.eye(n)], np.r_[-dlt, np.zeros(n)][None, :]])
    b_ub = np.r_[w, -w, 0.0]
    A_eq = np.r_[np.ones(n), np.zeros(n)][None, :]
    res = linprog(c, A_ub=A_ub, b_ub=b_ub, A_eq=A_eq, b_eq=[1.0], bounds=[(0, 1)] * n + [(0, None)] * n,
                  method="highs")
    if not res.success:
        return {"feasible": False}
    wn = res.x[:n]
    return {"feasible": True, "weights": wn.tolist(), "l1": float(res.fun)}


def runner_up(g, sc, picks, min_km: float = 0.5) -> int:
    """Best eligible cell at least 0.5 km from every pick (default B for the A/B card)."""
    if not picks:
        return int(np.argmax(np.where(g.el == 1, sc, -np.inf)))
    px, py = g.xy(np.asarray(picks))
    idx = np.flatnonzero(g.el)
    x, y = g.xy(idx)
    d = np.hypot(x[:, None] - px[None, :], y[:, None] - py[None, :]).min(axis=1)
    cand = idx[d >= min_km]
    if not len(cand):
        return -1
    s = sc[cand]
    return int(cand[int(np.argmax(s))])


def compare(crit, w, a: int, b: int) -> dict:
    pa, ta = contrib(crit, w, a)
    pb, tb = contrib(crit, w, b)
    return {"a": {"cell": a, "parts": pa, "total": ta}, "b": {"cell": b, "parts": pb, "total": tb}}


def charger_type(g, i: int, rule: dict) -> dict:
    """ONB-19 (rule v2): DC near a main road with high traffic, otherwise AC. The answer carries the
    rule's inputs and which test failed, so the screen can show why (not only the verdict)."""
    road_max = float(rule.get("road_km", 0.3))
    traffic_min = float(rule.get("traffic_min", 0.6))
    road = float(g.road_d[0, i])
    traffic = float(g.crit[0, i])
    road_ok = road <= road_max
    traffic_ok = traffic >= traffic_min
    inputs = {"road_km": round(road, 3), "traffic": round(traffic, 3)}
    rl = {"road_km_max": road_max, "traffic_min": traffic_min,
          "dc_kw": int(rule.get("dc_kw", 120)), "ac_kw": int(rule.get("ac_kw", 22))}
    checks = {"road_ok": road_ok, "traffic_ok": traffic_ok}
    if road_ok and traffic_ok:
        return {"current": "DC", "kw": rl["dc_kw"], "why": "main_road_traffic", "inputs": inputs, "rule": rl,
                "checks": checks}
    return {"current": "AC", "kw": rl["ac_kw"], "why": "local_stop", "inputs": inputs, "rule": rl, "checks": checks}
