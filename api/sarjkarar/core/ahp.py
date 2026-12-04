"""AHP from 21 pairwise answers (demo matOf, ahp, geoMean, worstPair, kendallW, pairsFromW)."""
from __future__ import annotations

import math

import numpy as np

NK = 7
PAIRS = [(i, j) for i in range(NK) for j in range(i + 1, NK)]
SAATY = (1, 3, 5, 7, 9)


def matrix(pv, saaty=SAATY) -> np.ndarray:
    """pv: 21 ints in -4..4; v <= 0 means the left criterion is (v=0: equally) important."""
    A = np.ones((NK, NK))
    for q, (i, j) in enumerate(PAIRS):
        m = saaty[abs(int(pv[q]))]
        a = m if pv[q] <= 0 else 1 / m
        A[i, j] = a
        A[j, i] = 1 / a
    return A


def geo_mean(mats) -> np.ndarray:
    n = len(mats)
    out = np.empty((NK, NK))
    for i in range(NK):
        for j in range(NK):
            s = 0.0
            for m in mats:
                s += math.log(m[i][j])
            out[i, j] = math.exp(s / n)
    return out


def ahp(A, method: str = "geomean", ri: float = 1.32) -> tuple[np.ndarray, float]:
    A = np.asarray(A, np.float64)
    n = len(A)
    if method == "eigen":
        vals, vecs = np.linalg.eig(A)
        k = int(np.argmax(vals.real))
        w = np.abs(vecs[:, k].real)
        w = w / w.sum()
    else:
        gm = []
        for r in A:
            s = 0.0
            for v in r:
                s += math.log(v)
            gm.append(math.exp(s / n))
        t = 0.0
        for v in gm:
            t += v
        w = np.array([v / t for v in gm])
    lam = 0.0
    for i in range(n):
        s = 0.0
        for j in range(n):
            s += A[i, j] * w[j]
        lam += s / w[i]
    lam /= n
    return w, float(max(0.0, (lam - n) / (n - 1) / ri))


def worst_pair(pv, method: str = "geomean") -> int:
    A = matrix(pv)
    w, _ = ahp(A, method)
    b, bv = 0, 0.0
    for q, (i, j) in enumerate(PAIRS):
        e = abs(math.log(A[i, j] / (w[i] / w[j])))
        if e > bv:
            bv, b = e, q
    return b


def group(pairs_list, method: str = "geomean") -> tuple[np.ndarray, float]:
    return ahp(geo_mean([matrix(p) for p in pairs_list]), method)


def kendall_w(ws) -> float:
    m = len(ws)
    if m < 2:
        return 1.0
    ranks = []
    for w in ws:
        order = sorted(range(NK), key=lambda k: -w[k])   # stable: ties keep criterion order
        r = [0] * NK
        for q, k in enumerate(order):
            r[k] = q + 1
        ranks.append(r)
    mean = m * (NK + 1) / 2
    s = 0.0
    for k in range(NK):
        s += (sum(r[k] for r in ranks) - mean) ** 2
    return 12 * s / (m * m * (NK ** 3 - NK))


def pairs_from_w(w) -> list[int]:
    """Synthetic expert answers from a weight vector (seed and tests only)."""
    out = []
    for i, j in PAIRS:
        r = w[i] / w[j]
        t = r if r >= 1 else 1 / r
        b = 0
        for q, s in enumerate(SAATY):
            if abs(s - t) < abs(SAATY[b] - t):
                b = q
        out.append(-b if r >= 1 else b)
    return out


def ranges(ws) -> list[tuple[float, float]]:
    """Per-criterion min-max over experts (LF-22)."""
    a = np.asarray(ws)
    return [(float(a[:, k].min()), float(a[:, k].max())) for k in range(NK)]


def disagreement(crit, ws, el) -> np.ndarray:
    """Std of the experts' scores per eligible cell, divided by its maximum (0..1)."""
    from .score import score
    S = np.stack([score(crit, w, el).astype(np.float64) for w in ws])
    sd = S.std(axis=0)
    sd[np.asarray(el) == 0] = 0
    mx = sd.max()
    return sd / mx if mx > 0 else sd
