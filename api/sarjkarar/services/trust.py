"""POST /trust (#73): one job for the Güven screen. It joins code that already exists:
robustness = the same pick as Yer seç re-run with moved weights / noisy data / another cell size
(core/trust.py), scenarios = Yer seç with two Az/Orta/Çok presets + planning.compare_plans (the
/scenarios/compare logic), backtest = planning.run_backtest (the /backtest logic)."""
from __future__ import annotations

import numpy as np

from ..core import finance
from ..core import trust as T
from ..core.levels import weights_from_levels
from ..core.score import score
from ..settings import config
from . import money, yersec
from .grids import GridKey, get
from .planning import compare_plans, neighbourhood_name, run_backtest, weights_for


def operator_row(chk: dict) -> dict:
    """Reason card rows -> one row of the operator matrix: True ok, False warning, None no data / ask."""
    st = {r["key"]: r["state"] for r in chk["operator_checks"]}
    val = lambda k: True if st.get(k) == "ok" else False if st.get(k) == "warn" else None
    return {"rank": chk["rank"], "grid": val("grid"), "wait": val("wait"), "rival": val("rival"),
            "spacing": val("spacing"), "park": val("park")}


MONEY_UP = {"tariff": ("tariff_tl_per_kwh",), "energy": ("energy_cost_tl_per_kwh",),
            "capex": ("capex_per_kw_tl", "grid_connection_tl", "land_tl_per_m2")}


def money_winner(kmask, scores, sites: dict, f: dict, tie_years: float) -> int:
    """The suggestion that money.choose() would build first in one run: only the suggestions that stayed in the list,
    their saved money values moved by this run's factors. -1 when none can be ranked."""
    items = []
    for q in np.flatnonzero(kmask):
        site = sites[str(int(q) + 1)]
        v = dict(site["inputs"])
        for key, names in MONEY_UP.items():
            for nme in names:
                if v.get(nme) is not None:
                    v[nme] = v[nme] * f[key]
        if v.get("sessions_per_day") is not None:
            v["sessions_per_day"] = v["sessions_per_day"] * float(f["sessions"][q])
        items.append({"rank": int(q), "score": float(scores[q]), "result": finance.evaluate(finance.FinanceInputs.from_dict(v), site["kw"])})
    ranking = money.choose(items, {x["rank"] for x in items}, {"tie_years": tie_years})["ranking"] if items else []
    return ranking[0] if ranking else T.winner_by_score(kmask, scores)


def run_trust_job(params: dict, progress) -> dict:
    h = get(GridKey.decode(params["grid_id"]))
    g = h.grid
    cfg = config()
    tc, rel = cfg["trust"], cfg["reliability"]
    ys = params["yer_sec"]
    count = ys["count"]
    cells = params["cells"]
    base_xy = np.column_stack(g.xy(np.asarray(cells))) if cells else np.zeros((0, 2))
    w0, _ = weights_for(h, params["weights"])
    area = yersec.area_of(h, g, ys["lonlat"], ys["radius_m"])
    rng = np.random.default_rng(tc["seed"])
    sizes = [m for m in tc["cell_sizes"] if m != g.cell_m]
    total = tc["weight_runs"] + tc["noise_runs"] + len(sizes) + tc["scenario_steps"] + 4
    step = [0]

    def tick():
        step[0] += 1
        progress(step[0] / total)

    def xy_of(gg, cs):
        return np.column_stack(gg.xy(np.asarray(cs))) if cs else np.zeros((0, 2))

    def pick(gg, sc, ar):                              # the same selection as POST /yer-sec (#94)
        px, py = (float(v) for v in h.frame.xy(*ys["lonlat"]))
        return yersec.select(gg, sc, ar, (px, py), gg.at(px, py), count)[0]

    n = len(cells)
    hits = {t: np.zeros(n, int) for t in T.TESTS}
    runs = {t: 0 for t in T.TESTS}

    # who comes out first: weights, data and scenario runs (not cell size: its cell numbers differ). The money
    # moves come from their own generator, so the robustness rates above do not change.
    mn = params.get("money") or {}
    use_money = bool(mn.get("ok")) and n > 0
    mrng = np.random.default_rng([tc["seed"], 7])
    tie_years = float(cfg["finance_live"]["choose"]["tie_years"])
    cells_ix = np.asarray(cells, int)
    winners: list[int] = []
    run_scores: list[np.ndarray] = []

    def record(kmask, sc):
        f = T.money_factors(tc["money_span"], n, mrng)
        s = np.asarray(sc, np.float64)[cells_ix] if n else np.zeros(0)
        run_scores.append(s)
        if not kmask.any():
            winners.append(-1)
        else:
            winners.append(money_winner(kmask, s, mn["sites"], f, tie_years) if use_money else T.winner_by_score(kmask, s))

    for _ in range(tc["weight_runs"]):
        wj = T.jitter_weights(w0, tc["weight_span"], rng)
        sc = score(g.crit, wj, g.el)
        k = T.kept(base_xy, xy_of(g, pick(g, sc, area)), tc["keep_km"])
        hits["weights_40"] += k
        record(k, sc)
        runs["weights_40"] += 1
        tick()
    for _ in range(tc["noise_runs"]):
        cr = T.noisy_crit(g.crit, tc["noise_sd"], rng)
        sc = score(cr, w0, g.el)
        k = T.kept(base_xy, xy_of(g, pick(g, sc, area)), tc["keep_km"])
        hits["data_error"] += k
        record(k, sc)
        runs["data_error"] += 1
        tick()
    for m in sizes:
        g2 = get(h.key.replace(cell_m=m)).grid
        a2 = yersec.area_of(h, g2, ys["lonlat"], ys["radius_m"])
        hits["cell_size"] += T.kept(base_xy, xy_of(g2, pick(g2, score(g2.crit, w0, g2.el), a2)), tc["cell_keep_km"])
        runs["cell_size"] += 1
        tick()
    sc_cfg = cfg["scenarios"]
    ka, kb = params["a"], params["b"]
    wa, wb = weights_from_levels(sc_cfg[ka]["levels"]), weights_from_levels(sc_cfg[kb]["levels"])
    for w in T.blend(weights_for(h, wa)[0], weights_for(h, wb)[0], tc["scenario_steps"]):
        sc = score(g.crit, w, g.el)
        k = T.kept(base_xy, xy_of(g, pick(g, sc, area)), tc["keep_km"])
        hits["scenario"] += k
        record(k, sc)
        runs["scenario"] += 1
        tick()
    rob = T.robustness({k: v.tolist() for k, v in hits.items()}, runs, rel["good"], rel["mid"])

    # scenarios A / B: the same cell and radius with two Az / Orta / Çok presets
    pa = xy_of(g, pick(g, score(g.crit, weights_for(h, wa)[0], g.el), area))
    pb = xy_of(g, pick(g, score(g.crit, weights_for(h, wb)[0], g.el), area))
    tick()
    ina, inb = T.kept(base_xy, pa, tc["keep_km"]), T.kept(base_xy, pb, tc["keep_km"])
    common = int(T.kept(pa, pb, tc["keep_km"]).sum()) if len(pa) else 0
    dist = compare_plans(h, wa, wb, cfg["k"], cfg["d_min"], cfg["alpha"])
    tick()
    scen = {"a": ka, "b": kb, "a_label": sc_cfg[ka].get("levels_name", sc_cfg[ka]["name"]),
            "b_label": sc_cfg[kb].get("levels_name", sc_cfg[kb]["name"]),
            "sites": [{"rank": q + 1, "a": bool(ina[q]), "b": bool(inb[q])} for q in range(n)],
            "a_count": int(len(pa)), "b_count": int(len(pb)), "common": common, "different": int(max(len(pa), len(pb)) - common),
            "district": {"k": cfg["k"], "coverage": [dist["a"]["coverage"], dist["b"]["coverage"]],
                         "access_800m": [dist["a"]["access_after"]["pop_share"], dist["b"]["access_after"]["pop_share"]],
                         "access_before": dist["a"]["access_before"]["pop_share"],
                         "gini": [dist["a"]["access_after"]["gini"], dist["b"]["access_after"]["gini"]]}}

    src = params["source"]
    b = run_backtest(h, src, w0, cfg["d_min"], cfg["alpha"])
    tick()
    bt = {"source": src, "k": cfg["backtest"]["k"], "later": b["n_later"], "hits": b["hits"],
          "random_mean": round(float(b["random_mean"]), 2), "better_than_random": b["hits"] > b["random_mean"],
          "note": b["note"], "picks_lonlat": b["picks_lonlat"], "later_lonlat": b["later_lonlat"]}

    names = T.short_names([neighbourhood_name(h, c) for c in cells], base_xy)
    for site, name in zip(rob["sites"], names):
        site["name"] = name
    operator = params["operator"]
    rival = [(r, m) for r, m in params.get("rival_near", [])]
    first = {**T.first_rates(winners, np.array(run_scores).reshape(-1, n), n, tc["close_margin"]),
             "basis": "money" if use_money else "score", "final": use_money,
             "money_missing": int(mn.get("missing", n)), "money_at": mn.get("at") or {}}
    progress(1.0)
    return {"plan_id": params["plan_id"], "summary": T.summary(rob, scen, bt, operator, rival, cfg["yer_sec"]["rival_ok_m"]),
            "robustness": rob, "scenarios": scen, "backtest": bt, "operator": operator, "first": first}
