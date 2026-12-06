"""Reliability tests (demo startMC, startTests, stab, stabAt) + Planned Structure additions.

Every function takes a `progress(done, total) -> bool` callback; returning False cancels the run.
"""
from __future__ import annotations

import math
from typing import Callable

import numpy as np

from .geom import disk
from .params import NK, CoreParams
from .plan import coverage_of, jaccard, make_plan, sim_xy
from .rng import gauss, mulberry32
from .score import score

F32 = np.float32
Progress = Callable[[int, int], bool]


def _noop(done, total):
    return True


def shift_w(w, k: int, to: float) -> np.ndarray:
    """Set weight k to `to`, scale the others proportionally (demo shiftW)."""
    w = list(map(float, w))
    rest = 1 - w[k]
    return np.array([to if q == k else (x * (1 - to) / rest if rest > 0 else (1 - to) / (len(w) - 1))
                     for q, x in enumerate(w)])


def jitter_w(w, sigma: float, ga) -> np.ndarray:
    o = [x * math.exp(sigma * ga()) for x in w]
    s = 0.0
    for x in o:
        s += x
    return np.array([x / s for x in o])


def stab_map(g, counts: np.ndarray, done: int, R: float = 0.5) -> np.ndarray:
    """Confidence map: triangular kernel of radius R over the pick counts, / done, capped at 1."""
    d = disk(R, g.c)
    o = np.zeros(g.n, F32)
    wts = (1 - np.hypot(d[:, 0], d[:, 1]) * g.c / R)
    for i in np.flatnonzero(counts):
        x, y = i % g.nx, i // g.nx
        xx, yy = x + d[:, 0], y + d[:, 1]
        m = (xx >= 0) & (yy >= 0) & (xx < g.nx) & (yy < g.ny)
        js = yy[m] * g.nx + xx[m]
        m2 = g.inside[js] == 1
        np.add.at(o, js[m2], (counts[i] * wts[m][m2]).astype(F32))
    return np.minimum(1, o / max(done, 1)).astype(F32)


def stab_at(g, counts, done: int, i: int, R: float = 0.2) -> float:
    d = disk(R, g.c)
    x, y = i % g.nx, i // g.nx
    xx, yy = x + d[:, 0], y + d[:, 1]
    m = (xx >= 0) & (yy >= 0) & (xx < g.nx) & (yy < g.ny)
    return float(min(1.0, counts[yy[m] * g.nx + xx[m]].sum() / max(done, 1)))


def reliability(v: float, p: CoreParams) -> str:
    return "good" if v >= p.rel_good else "mid" if v >= p.rel_mid else "low"


def monte_carlo(g, w, plan_kw: dict, p: CoreParams, progress: Progress = _noop, chunk: int = 50) -> dict:
    """Weight perturbation: 1,000 runs, w'_k = w_k exp(0.4 N(0,1)) normalised (or Dirichlet(beta w))."""
    counts = np.zeros(g.n, np.float64)
    done = 0
    if p.mc_mode == "dirichlet":
        rng = np.random.default_rng(p.mc_seed)
        alpha_vec = np.maximum(1e-6, p.mc_beta * np.asarray(w, np.float64))
        draw = lambda: rng.dirichlet(alpha_vec)
    else:
        ga = gauss(mulberry32(p.mc_seed))
        draw = lambda: jitter_w(w, p.mc_sigma, ga)
    for r in range(p.mc_runs):
        wj = draw()
        for i in make_plan(g, score(g.crit, wj, g.el), **plan_kw).picks:
            counts[i] += 1
        done += 1
        if done % chunk == 0 and not progress(done, p.mc_runs):
            break
    return {"counts": counts, "done": done, "total": p.mc_runs,
            "map": stab_map(g, counts, done, p.stab_kernel_r)}


def xy_of(g, picks) -> np.ndarray:
    if not len(picks):
        return np.zeros((0, 2))
    x, y = g.xy(np.asarray(picks))
    return np.column_stack([x, y])


def run_tests(g, sc, base, w, plan_kw: dict, p: CoreParams, rebuild: Callable[[int], object] | None = None,
              progress: Progress = _noop) -> dict:
    """The demo's 7 tests + Jaccard in the noise test. `rebuild(cell_m)` returns a grid for the cell-size test."""
    w = np.asarray(w, np.float64)
    bxy = xy_of(g, base.picks)
    T = {"curve": [], "backup": None, "oat": [None] * NK, "sens": None, "dist": [], "cell": [],
         "noise": {"n": 0, "sim": 0.0, "jaccard": 0.0, "kept": [0] * len(base.picks)}}
    noise_counts = np.zeros(g.n, np.float32)
    tasks: list[Callable[[], None]] = []

    def same(pl):
        return len(pl.picks) == len(base.picks) and all(i in base.picks for i in pl.picks)

    for a in range(11):
        def t(a=a):
            pl = make_plan(g, sc, **{**plan_kw, "alpha": a / 10})
            T["curve"].append({"alpha": a / 10, "mean": pl.mean, "coverage": pl.coverage})
        tasks.append(t)

    def backup():
        worst, wi = 0.0, 0
        for q in range(len(base.picks)):
            d = base.coverage - coverage_of(g, [x for r, x in enumerate(base.picks) if r != q], p.cover_r)
            if d > worst:
                worst, wi = d, q
        T["backup"] = {"drop": worst, "seq": wi}
    tasks.append(backup)

    for k in range(NK):
        def t(k=k):
            T["oat"][k] = [sim_xy(bxy, xy_of(g, make_plan(g, score(g.crit, shift_w(w, k, w[k] * (1 + 0.2 * sg)), g.el),
                                                         **plan_kw).picks)) for sg in (-1, 1)]
        tasks.append(t)
    for k in range(NK):
        def t(k=k):
            for d in range(1, 16):
                if not same(make_plan(g, score(g.crit, shift_w(w, k, w[k] + d / 100), g.el), **plan_kw)):
                    if T["sens"] is None or d < T["sens"]["d"]:
                        T["sens"] = {"k": k, "d": d}
                    return
        tasks.append(t)
    for dm in (0.8, 1.2):
        tasks.append(lambda dm=dm: T["dist"].append(
            [dm, sim_xy(bxy, xy_of(g, make_plan(g, sc, **{**plan_kw, "d_min": dm}).picks))]))
    if rebuild is not None:
        for m in (50, 100, 250):
            if m != g.cell_m:
                def t(m=m):
                    g2 = rebuild(m)
                    kw = {k: v for k, v in plan_kw.items() if k != "locks"}
                    kw["bans"] = None
                    pl = make_plan(g2, score(g2.crit, w, g2.el), **kw)
                    T["cell"].append([m, sim_xy(bxy, xy_of(g2, pl.picks), p.cell_test_tol_km)])
                tasks.append(t)
    ga = gauss(mulberry32(p.noise_seed))
    for _ in range(p.noise_runs):
        def t():
            noise = ga.block(g.crit.shape[0] * g.n).reshape(g.crit.shape)
            cr = (g.crit.astype(np.float64) * (1 + p.noise_rel_sd * noise)).astype(F32)
            pl = make_plan(g, score(cr, w, g.el), **plan_kw)
            nxy = xy_of(g, pl.picks)
            nz = T["noise"]
            nz["sim"] += sim_xy(bxy, nxy)
            nz["jaccard"] += jaccard(base.picks, pl.picks)
            nz["n"] += 1
            noise_counts[list(pl.picks)] += 1
            if len(nxy):
                for q, u in enumerate(bxy):
                    if (np.hypot(nxy[:, 0] - u[0], nxy[:, 1] - u[1]) <= p.sim_tol_km).any():
                        nz["kept"][q] += 1
        tasks.append(t)
    total = len(tasks)
    for done, t in enumerate(tasks, 1):
        t()
        if not progress(done, total):
            T["cancelled"] = True
            break
    nz = T["noise"]
    if nz["n"]:
        nz["sim_mean"] = nz["sim"] / nz["n"]
        nz["jaccard_mean"] = nz["jaccard"] / nz["n"]
        T["noise_map"] = stab_map(g, noise_counts, nz["n"], p.stab_kernel_r)
    return T


# ---------------------------------------------------------------- Planned Structure additions

def morris_screening(g, w, plan_kw: dict, n_traj: int = 20, seed: int = 1, levels: int = 4) -> dict:
    """Morris elementary effects (SALib) of the 7 weights (each 0.5x..1.5x, renormalised) on coverage."""
    from SALib.analyze import morris as ma
    from SALib.sample import morris as ms
    problem = {"num_vars": NK, "names": [f"w{k}" for k in range(NK)], "bounds": [[0.5, 1.5]] * NK}
    X = ms.sample(problem, n_traj, num_levels=levels, seed=seed)
    w = np.asarray(w, np.float64)
    Y = np.empty(len(X))
    for r, f in enumerate(X):
        wj = w * f
        wj = wj / wj.sum()
        Y[r] = make_plan(g, score(g.crit, wj, g.el), **plan_kw).coverage
    res = ma.analyze(problem, X, Y, num_levels=levels, seed=seed)
    return {"mu_star": [float(v) for v in res["mu_star"]], "sigma": [float(v) for v in res["sigma"]], "runs": len(X)}


def offset_test(g, w, plan_kw: dict, rebuild_offset: Callable[[tuple[float, float]], object], tol: float = 0.35) -> dict:
    """Shift the grid by half a cell (c/2, c/2) and compare plans (ONFR-12)."""
    base = make_plan(g, score(g.crit, w, g.el), **plan_kw)
    g2 = rebuild_offset((g.c / 2, g.c / 2))
    kw = {k: v for k, v in plan_kw.items() if k not in ("locks", "bans")}
    p2 = make_plan(g2, score(g2.crit, w, g2.el), **kw)
    return {"offset_km": g.c / 2, "similarity": sim_xy(xy_of(g, base.picks), xy_of(g2, p2.picks), tol)}
