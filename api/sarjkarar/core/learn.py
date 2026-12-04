"""Learn weights from A/B choices (demo learnW): logistic fit with a pull towards equal weights."""
from __future__ import annotations

import math

import numpy as np

NK = 7


def learn_w(diffs) -> list[float]:
    """diffs: criterion differences (chosen minus rejected) of each A/B answer."""
    if not len(diffs):
        return [1 / NK] * NK
    w = [1 / NK] * NK
    for _ in range(300):
        gr = [0.0] * NK
        for d in diffs:
            z = 0.0
            for k in range(NK):
                z += w[k] * d[k]
            p = 1 / (1 + math.exp(-8 * z))
            for k in range(NK):
                gr[k] += (1 - p) * 8 * d[k]
        w = [max(0.01, v + 0.03 * (gr[k] / len(diffs) - 4 * (v - 1 / NK))) for k, v in enumerate(w)]
        s = 0.0
        for v in w:
            s += v
        w = [v / s for v in w]
    return w


def next_pair(sc: np.ndarray, el: np.ndarray, n_done: int) -> tuple[int, int]:
    """Two comparable eligible cells (demo nextEx)."""
    from .rng import mulberry32
    rnd = mulberry32(100 + n_done * 13)
    idx = np.flatnonzero(el)
    g = 0
    while True:
        a = int(idx[int(rnd() * len(idx))])
        b = int(idx[int(rnd() * len(idx))])
        g += 1
        if not (g < 61 and (a == b or abs(sc[a] - sc[b]) > 22 or sc[a] < 25 or sc[b] < 25)):
            return a, b
