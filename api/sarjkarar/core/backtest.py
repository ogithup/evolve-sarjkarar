"""Backtest with real data (demo runBacktestReal / ANK.backtest / backtestSeq)."""
from __future__ import annotations

import numpy as np

from .geom import in_rings
from .plan import make_plan
from .rng import mulberry32
from .score import score


def split_ocm(ocm_xy_yr_dc: np.ndarray, sites: list[dict], bound, W, H, cut_year: int):
    """'old' = OCM records added before cut_year; 'later' = public DC sites in the window not within 100 m of an old one."""
    O = ocm_xy_yr_dc
    old = O[(O[:, 2] > 0) & (2000 + O[:, 2] < cut_year)] if len(O) else np.zeros((0, 4))
    later = []
    for s in sites:
        if s["dc"] and s["pub"] and 0 <= s["x"] <= W and 0 <= s["y"] <= H and in_rings(s["x"], s["y"], bound):
            if not len(old) or not (np.hypot(old[:, 0] - s["x"], old[:, 1] - s["y"]) <= 0.1).any():
                later.append((s["x"], s["y"]))
    old_dc = old[old[:, 3] > 0][:, :2] if len(old) else np.zeros((0, 2))
    return old_dc, np.array(later).reshape(-1, 2), len(old)


def split_seq(sites: list[dict], bound, W, H, seq_cut: int):
    """'old' = EPDK record number <= seq_cut (about the end of 2023; an estimate)."""
    is_old = lambda s: 0 < s["seq"] <= seq_cut
    old = [s for s in sites if is_old(s)]
    later = [(s["x"], s["y"]) for s in sites if s["dc"] and s["pub"] and not is_old(s)
             and 0 <= s["x"] <= W and 0 <= s["y"] <= H and in_rings(s["x"], s["y"], bound)]
    old_dc = np.array([(s["x"], s["y"]) for s in old if s["dc"] and s["pub"]]).reshape(-1, 2)
    return old_dc, np.array(later).reshape(-1, 2), len(old)


def hits_of(pts: np.ndarray, later: np.ndarray, r: float) -> int:
    if not len(later) or not len(pts):
        return 0
    d = np.hypot(later[:, None, 0] - pts[None, :, 0], later[:, None, 1] - pts[None, :, 1])
    return int((d <= r).any(axis=1).sum())


def run(g, w, later: np.ndarray, k: int, d_min: float, alpha: float, hit_r: float = 0.5,
        trials: int = 300, seed: int = 99) -> dict:
    sc = score(g.crit, w, g.el)
    p = make_plan(g, sc, k, d_min, alpha)
    rec = np.column_stack(g.xy(np.asarray(p.picks))) if p.picks else np.zeros((0, 2))
    rnd = mulberry32(seed)
    elig = np.flatnonzero(g.el)
    tot = 0
    if len(elig):
        for _ in range(trials):
            pts: list[tuple[float, float]] = []
            guard = 0
            while len(pts) < k and guard < 200:
                guard += 1
                j = elig[int(rnd() * len(elig))]
                xy = g.xy(j)
                if all(np.hypot(o[0] - xy[0], o[1] - xy[1]) >= d_min for o in pts):
                    pts.append((float(xy[0]), float(xy[1])))
            tot += hits_of(np.array(pts).reshape(-1, 2), later, hit_r)
    return {"picks": p.picks, "hits": hits_of(rec, later, hit_r), "n_later": int(len(later)),
            "random_mean": tot / trials if len(elig) else 0.0}
