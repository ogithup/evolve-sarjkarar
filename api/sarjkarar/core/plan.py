"""Greedy site selection (demo makePlan, coverageOf).

Each step takes the open cell with the highest  alpha * score/100 + (1 - alpha) * gain/gmax,
where gain is the still-uncovered demand inside COVER_R. A pick closes every cell closer than
d_min. Ties go to the smallest index. The MILP alternative with the same objective is in select_milp.py.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from .geom import disk

F32 = np.float32


@dataclass
class PlanResult:
    picks: list[int]
    coverage: float
    mean: float
    refused_locks: list[int] = field(default_factory=list)
    status: str | None = None        # MILP only: optimal | feasible | greedy_fallback
    gap: float | None = None         # MILP only: relative gap the solver reports


def make_plan(g, sc: np.ndarray, k: int, d_min: float, alpha: float, locks=(), bans=None,
              cover_r: float = 0.6, strict_slope: bool = False) -> PlanResult:
    n, nx, ny, c = g.n, g.nx, g.ny, g.c
    cd = disk(cover_r, c)
    bd = disk(d_min * 0.999, c)
    ok = np.asarray(g.el, bool).copy()
    if bans is not None:
        ok &= ~np.asarray(bans, bool)
    gain = g.gain0.astype(F32).copy() if alpha < 1 else None
    covered = np.zeros(n, bool)
    near = np.zeros(n, bool)       # closer than d_min to a pick
    demand = g.demand
    picks: list[int] = []
    cov = 0.0
    refused: list[int] = []

    def take(i: int):
        nonlocal cov
        picks.append(i)
        x, y = i % nx, i // nx
        xx, yy = x + bd[:, 0], y + bd[:, 1]
        m = (xx >= 0) & (yy >= 0) & (xx < nx) & (yy < ny)
        ok[yy[m] * nx + xx[m]] = False
        near[yy[m] * nx + xx[m]] = True
        xx, yy = x + cd[:, 0], y + cd[:, 1]
        m = (xx >= 0) & (yy >= 0) & (xx < nx) & (yy < ny)
        js = yy[m] * nx + xx[m]
        js = js[~covered[js]]
        covered[js] = True
        ds = demand[js]
        nz = ds != 0
        js, ds = js[nz], ds[nz]
        for d in ds.tolist():   # sequential double sum, like `cov += d`
            cov += d
        if gain is not None and len(js):
            jx, jy = js % nx, js // nx
            ax = jx[:, None] + cd[None, :, 0]
            ay = jy[:, None] + cd[None, :, 1]
            mm = (ax >= 0) & (ay >= 0) & (ax < nx) & (ay < ny)
            idx = (ay * nx + ax)[mm]
            val = np.broadcast_to(ds[:, None], mm.shape)[mm].astype(F32)
            np.subtract.at(gain, idx, val)     # float32, in the demo's order

    for l in locks or ():
        if len(picks) < k and l is not None and 0 <= l < n and g.inside[l]:
            # ONB-09: a lock obeys the same hard rules as any pick (slope, excluded area, d_min)
            if strict_slope and (g.mask[l] != 0 or not g.el[l] or near[l]):
                refused.append(l)
                continue
            take(l)
    sc64 = sc.astype(np.float64)
    while len(picks) < k:
        if not ok.any():
            break
        if gain is not None:
            v = alpha * sc64 / 100 + (1 - alpha) * gain.astype(np.float64) / g.gmax
        else:
            v = sc64
        vv = np.where(ok, v, -np.inf)
        b = int(np.argmax(vv))
        if not ok[b] or not (vv[b] > -1):
            break
        take(b)
    ms = 0.0
    for p in picks:
        ms += max(0.0, float(sc[p]))
    return PlanResult(picks=picks, coverage=cov, mean=ms / len(picks) if picks else 0.0, refused_locks=refused)


def coverage_of(g, picks, cover_r: float = 0.6) -> float:
    cd = disk(cover_r, g.c)
    seen = np.zeros(g.n, bool)
    cov = 0.0
    for i in picks:
        x, y = i % g.nx, i // g.nx
        xx, yy = x + cd[:, 0], y + cd[:, 1]
        m = (xx >= 0) & (yy >= 0) & (xx < g.nx) & (yy < g.ny)
        js = yy[m] * g.nx + xx[m]
        js = js[~seen[js]]
        seen[js] = True
        for d in g.demand[js].tolist():
            cov += d
    return cov


def year_of(q: int, n_picks: int, phased: bool = True) -> int:
    """Spread over 3 years: first picks are built first."""
    if not phased or n_picks == 0:
        return 1
    import math
    return min(3, q // math.ceil(n_picks / 3) + 1)


def bans_array(g, pts) -> np.ndarray | None:
    if not pts:
        return None
    a = np.zeros(g.n, bool)
    for x, y in pts:
        i = g.at(x, y)
        if i >= 0:
            a[i] = True
    return a


def sim_xy(a, b, tol: float = 0.3) -> float:
    """Symmetric share of sites with a partner within tol km (demo simXY)."""
    a = np.asarray(a, np.float64).reshape(-1, 2)
    b = np.asarray(b, np.float64).reshape(-1, 2)
    if not len(a) or not len(b):
        return 0.0
    d = np.hypot(a[:, None, 0] - b[None, :, 0], a[:, None, 1] - b[None, :, 1])
    return float(((d <= tol).any(axis=1).mean() + (d <= tol).any(axis=0).mean()) / 2)


def jaccard(a, b) -> float:
    A, B = set(a), set(b)
    return len(A & B) / len(A | B) if A | B else 1.0
