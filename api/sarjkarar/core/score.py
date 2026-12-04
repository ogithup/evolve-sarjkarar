"""Score and its parts (demo scoreOf, contrib, topsis)."""
from __future__ import annotations

import math

import numpy as np

F32 = np.float32


def effective_weights(w, available) -> tuple[np.ndarray, list[int]]:
    """ONFR-07: a question whose layer is missing gets weight 0; the rest are renormalised."""
    w = np.asarray(w, np.float64).copy()
    off = [k for k, a in enumerate(available) if not a]
    if not off:
        return w, []
    w[off] = 0.0
    s = w.sum()
    if s <= 0:
        w = np.array([0.0 if k in off else 1.0 for k in range(len(w))])
        s = w.sum() or 1.0
    return w / s, off


def score(crit: np.ndarray, w, el: np.ndarray) -> np.ndarray:
    """100 * sum_k w_k * crit_k, accumulated in criterion order like the demo; eliminated = -1."""
    v = np.zeros(crit.shape[1])
    for k in range(crit.shape[0]):
        v = v + float(w[k]) * crit[k].astype(np.float64)
    s = (100 * v).astype(F32)
    s[np.asarray(el) == 0] = -1
    return s


def _jsround(x: float) -> int:
    return math.floor(x + 0.5)


def contrib(crit: np.ndarray, w, i: int) -> tuple[list[int], int]:
    """Whole-number parts that add up exactly to the rounded score (largest remainder)."""
    raw = [100 * float(w[k]) * float(crit[k][i]) for k in range(len(w))]
    s = 0.0
    for x in raw:
        s += x
    total = _jsround(s)
    fl = [math.floor(x) for x in raw]
    rem = total - sum(fl)
    order = sorted(range(len(raw)), key=lambda k: -(raw[k] - fl[k]))  # stable, like Array.sort
    for k in order:
        if rem > 0:
            fl[k] += 1
            rem -= 1
    return fl, total


def topsis(crit: np.ndarray, w, el: np.ndarray) -> np.ndarray:
    el = np.asarray(el).astype(bool)
    nk = crit.shape[0]
    nrm, best, worst = [], [], []
    for k in range(nk):
        v = crit[k][el].astype(np.float64)
        s = 0.0
        for x in (v * v).tolist():
            s += x
        hi = v.max() if len(v) else -1.0
        lo = v.min() if len(v) else 9.0
        n_ = math.sqrt(s) or 1.0
        nrm.append(n_)
        best.append(float(w[k]) * hi / n_)
        worst.append(float(w[k]) * lo / n_)
    dp = np.zeros(crit.shape[1])
    dm = np.zeros(crit.shape[1])
    for k in range(nk):
        v = float(w[k]) * crit[k].astype(np.float64) / nrm[k]
        dp = dp + (v - best[k]) ** 2
        dm = dm + (v - worst[k]) ** 2
    den = np.sqrt(dp) + np.sqrt(dm)
    o = (100 * np.sqrt(dm) / np.where(den > 0, den, 1)).astype(F32)
    o[~el] = -1
    return o
