"""Access within ACCESS_R and Gini over neighbourhoods (demo access)."""
from __future__ import annotations

import numpy as np


def access(g, pts: np.ndarray, R: float = 0.8) -> dict:
    pts = np.asarray(pts, np.float64).reshape(-1, 2)
    m = int(g.mah.max()) + 1 if len(g.mah) else 1
    tot = np.zeros(m)
    cov = np.zeros(m)
    idx = np.flatnonzero(g.pop > 0)
    x, y = g.xy(idx)
    if len(pts):
        d = np.full(len(idx), 9.0)
        for s in range(0, len(idx), 2000):
            d[s:s + 2000] = np.hypot(x[s:s + 2000, None] - pts[None, :, 0], y[s:s + 2000, None] - pts[None, :, 1]).min(axis=1)
    else:
        d = np.full(len(idx), 9.0)
    p = g.pop[idx].astype(np.float64)
    np.add.at(tot, g.mah[idx], p)
    hit = d <= R
    np.add.at(cov, g.mah[idx][hit], p[hit])
    share = float(p[hit].sum())
    r = np.sort(cov[tot > 0] / tot[tot > 0])
    n = len(r)
    mu = r.mean() if n else 0.0
    gini = float(((2 * np.arange(1, n + 1) - n - 1) * r).sum() / (n * n * mu)) if mu else 0.0
    return {"pop_share": share, "people": share * g.people, "gini": gini, "by_unit": int(n)}
