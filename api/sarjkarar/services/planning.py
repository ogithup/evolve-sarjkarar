"""Plan computations shared by the routers and the job runner."""
from __future__ import annotations

import time

import numpy as np

from ..core import explain, robust
from ..core.ahp import group
from ..core.plan import make_plan, sim_xy, year_of
from ..core.score import contrib, effective_weights, score
from ..core.select_milp import select
from ..settings import config
from .grids import GridHandle, GridKey, get


def cells_of(h: GridHandle, pts) -> list[int]:
    return [c for c in (h.cell_of(p[0], p[1]) for p in (pts or [])) if c >= 0]


def bans_of(h: GridHandle, pts):
    cells = cells_of(h, pts)
    if not cells:
        return None
    a = np.zeros(h.grid.n, bool)
    a[cells] = True
    return a


def weights_for(h: GridHandle, w) -> tuple[np.ndarray, list[str]]:
    we, off = effective_weights(w, h.grid.available)
    warn = list(h.grid.warnings)
    if off:
        warn.append("weights_renormalised:" + ",".join(map(str, off)))
    return we, warn


def plan_kw(h: GridHandle, k: int, d_min: float, alpha: float, locks=None, bans=None) -> dict:
    return dict(k=k, d_min=d_min, alpha=alpha, locks=cells_of(h, locks), bans=bans_of(h, bans),
                cover_r=h.params.cover_r, strict_slope=h.params.strict_slope)


def neighbourhood_name(h: GridHandle, i: int) -> str:
    m = int(h.grid.mah[i])
    if m == 0:
        return ""
    if m <= len(h.win.mah):
        return h.win.mah[m - 1].name
    j = m - len(h.win.mah) - 1
    return h.win.places[j][2] if 0 <= j < len(h.win.places) else ""


def pick_rows(h: GridHandle, sc, picks, phased: bool, power_idx: int) -> list[dict]:
    g = h.grid
    power = config()["POWER"][power_idx]
    out = []
    for q, i in enumerate(picks):
        lon, lat = h.lonlat(i)
        ch = explain.charger_type(g, i, h.params.charger_rule)
        out.append({"seq": q + 1, "cell": int(i), "lonlat": [round(lon, 6), round(lat, 6)], "score": round(float(sc[i]), 2),
                    "year": year_of(q, len(picks), phased), "neighbourhood": neighbourhood_name(h, i),
                    "charger": ch, "power": power, "slope_ok": bool(g.mask[i] != 3),
                    "confidence": float(g.conf[i])})
    return out


def selection_method() -> str:
    return config().get("selection", "greedy")


def choose(g, sc, kw: dict, method: str | None = None):
    """The plan's site selection with the configured method. Robustness tests stay greedy (thousands of runs)."""
    return select(method or selection_method(), g, sc, time_limit_s=config().get("milp_time_limit_s", 30), **kw)


def refusals(g, cells: list[int]) -> list[str]:
    """Why locked cells were refused (hard rules, ONB-09)."""
    names = set()
    for i in cells:
        names.add("lock_on_slope_refused" if g.mask[i] == 3 else
                  "lock_on_excluded_refused" if g.mask[i] != 0 or not g.el[i] else "lock_too_close_refused")
    return sorted(names)


def pareto(h: GridHandle, w, k: int, d_min: float, locks=None, bans=None, step: float = 0.1,
           method: str | None = None) -> dict:
    """Coverage and mean score of the plan for alpha 0 .. 1 (OFR-07)."""
    g = h.grid
    we, warn = weights_for(h, w)
    sc = score(g.crit, we, g.el)
    method = method or selection_method()
    alphas = sorted({round(min(1.0, i * step), 4) for i in range(int(1 / step + 1e-9) + 1)} | {1.0})
    points = []
    for a in alphas:
        p = choose(g, sc, plan_kw(h, k, d_min, a, locks, bans), method)
        points.append({"alpha": a, "coverage": p.coverage, "mean_score": p.mean, "picks": p.picks})
    for q in points:      # efficient: no other alpha is at least as good on both and better on one
        q["efficient"] = not any(o["coverage"] >= q["coverage"] and o["mean_score"] >= q["mean_score"]
                                 and (o["coverage"] > q["coverage"] or o["mean_score"] > q["mean_score"]) for o in points)
    return {"grid_id": h.id, "weights": we.tolist(), "selection": method, "points": points, "warnings": warn}


def preview(h: GridHandle, w, k: int, d_min: float, alpha: float, locks=None, bans=None,
            phased: bool = True, power_idx: int = 1, method: str | None = None) -> dict:
    t = time.perf_counter()
    g = h.grid
    we, warn = weights_for(h, w)
    sc = score(g.crit, we, g.el)
    kw = plan_kw(h, k, d_min, alpha, locks, bans)
    method = method or selection_method()
    p = choose(g, sc, kw, method)
    simple = make_plan(g, sc, k, d_min, 1.0, cover_r=h.params.cover_r)
    free = choose(g, sc, dict(k=k, d_min=d_min, alpha=alpha, cover_r=h.params.cover_r), method) if (kw["locks"] or kw["bans"] is not None) else p
    top5 = make_plan(g, sc, 5, d_min, 1.0, cover_r=h.params.cover_r)
    warn.extend(refusals(g, p.refused_locks))
    return {"grid_id": h.id, "weights": we.tolist(), "picks": pick_rows(h, sc, p.picks, phased, power_idx),
            "coverage": p.coverage, "mean_score": p.mean, "simple_coverage": simple.coverage,
            "unconstrained_coverage": free.coverage, "top5": top5.picks,
            "grid_load_mw": len(p.picks) * config()["POWER"][power_idx]["kw"] / 1000,
            "refused_locks": p.refused_locks, "warnings": warn,
            "selection": method, "solver": {"status": p.status, "gap": p.gap} if method == "milp" else None,
            "elapsed_ms": round((time.perf_counter() - t) * 1000, 1)}


def run_tests_job(params: dict, progress) -> dict:
    h = get(GridKey.decode(params["grid_id"]))
    g = h.grid
    we, _ = weights_for(h, params["weights"])
    sc = score(g.crit, we, g.el)
    kw = plan_kw(h, params["k"], params["d_min"], params["alpha"], params.get("locks"), params.get("bans"))
    base = choose(g, sc, kw, params.get("selection"))
    out: dict = {}
    total_steps = 3

    def stage(si):
        return lambda d, t: progress((si + d / max(t, 1)) / total_steps)

    mc = robust.monte_carlo(g, we, kw, h.params, progress=stage(0))
    out["mc"] = {"done": mc["done"], "total": mc["total"],
                 "stability_b64": _b64f(mc["map"]),
                 "sites": [{"seq": q + 1, "cell": i, "rate": robust.stab_at(g, mc["counts"], mc["done"], i, h.params.stab_r),
                            "label": robust.reliability(robust.stab_at(g, mc["counts"], mc["done"], i, h.params.stab_r), h.params)}
                           for q, i in enumerate(base.picks)]}
    if not params.get("mc_only"):
        T = robust.run_tests(g, sc, base, we, kw, h.params, rebuild=lambda m: get(h.key.replace(cell_m=m)).grid,
                             progress=stage(1))
        nm = T.pop("noise_map", None)
        out["tests"] = T
        if nm is not None:
            out["noise_stability_b64"] = _b64f(nm)
        out["morris"] = robust.morris_screening(g, we, kw, n_traj=params.get("morris_traj", 10))
        out["offset"] = robust.offset_test(g, we, kw, lambda off: get(h.key.replace(offset=off)).grid)
        progress(1.0)
    return out


def _b64f(a) -> str:
    import base64
    return base64.b64encode(np.asarray(a, np.float32).tobytes()).decode()


def whatif_job(params: dict, progress) -> dict:
    h = get(GridKey.decode(params["grid_id"]))
    g = h.grid
    we, _ = weights_for(h, params["weights"])
    kw = plan_kw(h, params["k"], params["d_min"], params["alpha"], params.get("locks"), params.get("bans"))
    res = explain.what_if(g, we, kw, params["cell"], progress=lambda d, t: progress(d / t) is not False)
    return {"cell": params["cell"], "result": res}


def group_weights(pairs_list, method: str = "geomean") -> tuple[list[float], float]:
    w, cr = group(pairs_list, method)
    return w.tolist(), cr


def similarity(h1: GridHandle, p1: list[int], h2: GridHandle, p2: list[int], tol: float = 0.3) -> float:
    a = np.array([h1.lonlat(i) for i in p1]).reshape(-1, 2)
    b = np.array([h2.lonlat(i) for i in p2]).reshape(-1, 2)
    # compare in the first grid's km frame
    ax, ay = h1.frame.xy(a[:, 0], a[:, 1]) if len(a) else (np.zeros(0), np.zeros(0))
    bx, by = h1.frame.xy(b[:, 0], b[:, 1]) if len(b) else (np.zeros(0), np.zeros(0))
    return sim_xy(np.column_stack([ax, ay]), np.column_stack([bx, by]), tol)


def contrib_card(h: GridHandle, w, i: int) -> dict:
    parts, total = contrib(h.grid.crit, w, i)
    return {"parts": parts, "total": total}


# ------------------------------------------------------------------ shared by /scenarios/compare, /backtest and /trust

def compare_plans(h: GridHandle, wa, wb, k: int, d_min: float, alpha: float) -> dict:
    """Two district plans with weights a and b: coverage, 800 m access, Gini, TOPSIS check, common sites."""
    from ..core.equity import access
    from ..core.score import topsis
    g = h.grid
    out = {}
    stations = g.stations[:, :2] if len(g.stations) else np.zeros((0, 2))
    before = access(g, stations, h.params.access_r)
    for lab, w in (("a", wa), ("b", wb)):
        we, _ = weights_for(h, w)
        sc = score(g.crit, we, g.el)
        pl = make_plan(g, sc, k, d_min, alpha, cover_r=h.params.cover_r)
        xy = np.column_stack(g.xy(np.asarray(pl.picks))) if pl.picks else np.zeros((0, 2))
        after = access(g, np.vstack([stations, xy]), h.params.access_r)
        tp = topsis(g.crit, we, g.el)
        t5 = make_plan(g, tp, 5, d_min, 1.0)
        s5 = make_plan(g, sc, 5, d_min, 1.0)
        txy = np.column_stack(g.xy(np.asarray(t5.picks))) if t5.picks else np.zeros((0, 2))
        sxy = np.column_stack(g.xy(np.asarray(s5.picks))) if s5.picks else np.zeros((0, 2))
        same5 = int(sum((np.hypot(*(txy - u).T) <= h.params.sim_tol_km).any() for u in sxy)) if len(txy) else 0
        out[lab] = {"weights": we.tolist(), "picks": [{"cell": i, "lonlat": list(h.lonlat(i)), "score": float(sc[i])} for i in pl.picks],
                    "coverage": pl.coverage, "mean": pl.mean, "access_before": before, "access_after": after,
                    "topsis_same_top5": same5}
    xa = np.column_stack(g.xy(np.asarray([q["cell"] for q in out["a"]["picks"]]))) if out["a"]["picks"] else np.zeros((0, 2))
    xb = np.column_stack(g.xy(np.asarray([q["cell"] for q in out["b"]["picks"]]))) if out["b"]["picks"] else np.zeros((0, 2))
    common = int(sum((np.hypot(*(xb - u).T) <= 0.3).any() for u in xa)) if len(xb) else 0
    out["common"] = common
    out["different"] = len(xa) - common
    out["similarity"] = sim_xy(xa, xb)
    return out


def run_backtest(h0: GridHandle, src: str, weights, d_min: float, alpha: float) -> dict:
    """Pick sites with the 'old' stations only, count how many later stations they hit (vs random picks)."""
    from ..core import backtest as BT
    if src not in ("epdk",) and not src.startswith("ocm"):
        raise ValueError("source must be ocm2023, ocm2025 or epdk")
    h = get(h0.key.replace(stations=src))
    win = h.win
    if src == "epdk":
        old, later, n_old = BT.split_seq(h.sites_xy, win.bound, win.W, win.H, config()["backtest"]["epdk_seq_cut"])
    else:
        from .layers import provider
        O = provider().ocm(h.frame.box(1.6))
        if len(O):
            x, y = h.frame.xy(O[:, 0], O[:, 1])
            O = np.column_stack([x, y, O[:, 2], O[:, 3]])
        old, later, n_old = BT.split_ocm(O, h.sites_xy, win.bound, win.W, win.H, int(src[3:]))
    bt = config()["backtest"]
    we, _ = weights_for(h, weights)
    res = BT.run(h.grid, we, later, bt["k"], d_min, alpha, bt["hit_r"], bt["random_trials"], bt["seed"])
    res["picks_lonlat"] = [list(h.lonlat(i)) for i in res["picks"]]
    res["later_lonlat"] = [list(map(float, h.frame.lonlat(x, y))) for x, y in later]
    res["n_old"] = n_old
    res["source"] = src
    res["note"] = ("EPDK numarası ≤ 8.500 (≈ 2023 sonu, tahmin)" if src == "epdk"
                   else f"Open Charge Map'e {src[3:]} öncesinde eklenen kayıtlar (OCM tarihi siteye eklenme günüdür)")
    return res
