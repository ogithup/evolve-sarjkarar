"""MCLP-MILP selection (Planned Structure main model), PuLP + HiGHS, compared with the greedy `make_plan`.

It maximises the sum the greedy builds step by step,

    alpha * sum_i s_i / 100  +  (1 - alpha) * covered demand / gmax

over the choice of at most k sites, at least d_min apart. Locks that pass the hard rules are fixed. The greedy
plan is the floor: when the solver stops early with something worse, the greedy sites are returned.
"""
from __future__ import annotations

import numpy as np
import pulp

from .geom import disk
from .plan import PlanResult, coverage_of, make_plan

MAX_NEIGHBOURS = 5     # at most five points more than d apart fit inside a disc of radius d


def objective(g, sc, picks, alpha: float, cover_r: float = 0.6) -> float:
    total = sum(max(0.0, float(sc[p])) for p in picks) / 100
    return alpha * total + (1 - alpha) * coverage_of(g, picks, cover_r) / g.gmax


def _around(g, i: int, offsets: np.ndarray) -> np.ndarray:
    x, y = i % g.nx + offsets[:, 0], i // g.nx + offsets[:, 1]
    m = (x >= 0) & (y >= 0) & (x < g.nx) & (y < g.ny)
    return (y[m] * g.nx + x[m]).astype(np.int64)


def _cliques(g, cand: list[int], d_min: float) -> list[list[int]]:
    """Groups of candidates that all conflict with each other: cells inside a disc of diameter d_min."""
    r = d_min * 0.999 / 2 / g.c
    pos = {i: (i % g.nx, i // g.nx) for i in cand}
    xy = np.array([pos[i] for i in cand], np.float64)
    ids = np.array(cand)
    out = set()
    for cy in np.arange(xy[:, 1].min(), xy[:, 1].max() + 0.5, 1.0):
        row = np.abs(xy[:, 1] - cy) <= r + 1e-9
        for cx in np.arange(xy[:, 0].min(), xy[:, 0].max() + 0.5, 1.0):
            m = row & ((xy[:, 0] - cx) ** 2 + (xy[:, 1] - cy) ** 2 <= r * r + 1e-9)
            if m.sum() > 1:
                out.add(tuple(ids[m].tolist()))
    return [list(c) for c in sorted(out)]


def select_milp(g, sc, k: int, d_min: float, alpha: float, locks=(), bans=None, time_limit_s: float = 30.0,
                cover_r: float = 0.6, strict_slope: bool = False) -> PlanResult:
    """Same arguments and result as make_plan, plus status and gap."""
    opts = dict(cover_r=cover_r, strict_slope=strict_slope)
    greedy = make_plan(g, sc, k, d_min, alpha, locks=locks, bans=bans, **opts)
    greedy.status = "greedy_fallback"
    held = make_plan(g, sc, k, d_min, alpha, locks=locks, bans=np.ones(g.n, bool), **opts)    # accepted locks only

    ok = np.asarray(g.el, bool).copy()
    if bans is not None:
        ok &= ~np.asarray(bans, bool)
    conflict = disk(d_min * 0.999, g.c)
    for i in held.picks:
        ok[_around(g, i, conflict)] = False
    cand = np.flatnonzero(ok).tolist()
    free = k - len(held.picks)
    if free <= 0 or not cand:
        greedy.status = "optimal"
        return greedy

    prob = pulp.LpProblem("sites", pulp.LpMaximize)
    x = {i: pulp.LpVariable(f"x{i}", cat=pulp.LpBinary) for i in cand}
    terms = [(x[i], alpha * max(0.0, float(sc[i])) / 100) for i in cand]
    cover_rows = []
    if alpha < 1:
        reach = disk(cover_r, g.c)
        seen = np.zeros(g.n, bool)
        for i in held.picks:
            seen[_around(g, i, reach)] = True
        for j in np.flatnonzero((np.asarray(g.demand) > 0) & ~seen).tolist():
            by = [x[i] for i in _around(g, j, reach).tolist() if i in x]
            if by:
                y = pulp.LpVariable(f"y{j}", 0, 1)
                terms.append((y, (1 - alpha) * float(g.demand[j]) / g.gmax))
                cover_rows.append(pulp.LpAffineExpression([(y, 1)] + [(v, -1) for v in by]) <= 0)
    prob += pulp.LpAffineExpression(terms)
    prob += pulp.LpAffineExpression([(v, 1) for v in x.values()]) <= free
    for row in cover_rows:
        prob += row
    for group in _cliques(g, cand, d_min):
        prob += pulp.LpAffineExpression([(x[i], 1) for i in group]) <= 1
    for i in cand:      # the cliques miss a few pairs near distance d_min; this makes the spacing exact
        near = [j for j in _around(g, i, conflict).tolist() if j != i and j in x]
        if near:
            prob += pulp.LpAffineExpression([(x[j], 1) for j in near] + [(x[i], MAX_NEIGHBOURS)]) <= MAX_NEIGHBOURS

    prob.solve(pulp.HiGHS(msg=False, timeLimit=time_limit_s))
    chosen = [i for i in cand if (x[i].value() or 0) > 0.5]
    if not chosen:
        return greedy
    # order the chosen sites as the greedy would take them (phasing builds the first ones first)
    only = np.ones(g.n, bool)
    only[chosen] = False
    order = make_plan(g, sc, k, d_min, alpha, locks=locks, bans=only, **opts).picks
    res = make_plan(g, sc, k, d_min, alpha, locks=order, bans=bans, cover_r=cover_r)    # fills if fewer than k
    if objective(g, sc, res.picks, alpha, cover_r) < objective(g, sc, greedy.picks, alpha, cover_r) - 1e-12:
        return greedy
    gap = float(prob.solverModel.getInfo().mip_gap)
    res.refused_locks = greedy.refused_locks
    res.status = "optimal" if prob.sol_status == pulp.LpSolutionOptimal else "feasible"
    res.gap = gap if np.isfinite(gap) else None
    return res


def select(method: str, g, sc, time_limit_s: float = 30.0, **kw) -> PlanResult:
    """The `selection` switch of config/defaults.yaml: greedy (demo parity) or milp."""
    if method == "milp":
        return select_milp(g, sc, time_limit_s=time_limit_s, **kw)
    if method == "greedy":
        return make_plan(g, sc, **kw)
    raise ValueError(f"selection must be greedy or milp, not {method!r}")
