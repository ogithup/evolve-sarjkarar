"""Recommendations inside an area (ONB-17/18). Pure NumPy, no I/O.

The area is a set of grid cells (a circle or a drawn polygon). Suggestions are the highest scoring eligible
cells inside it, at least d_min apart, picked by the same greedy selection as a plan. A clearly better cell
outside the area is reported separately, with the criteria that make it better.
"""
from __future__ import annotations

import numpy as np

from .geom import fill_rings
from .plan import make_plan
from .score import contrib


def circle_mask(g, x: float, y: float, radius_km: float) -> np.ndarray:
    """Cells whose centre is within radius_km of (x, y) in the window frame."""
    cx, cy = g.xy(np.arange(g.n))
    return np.hypot(cx - x, cy - y) <= radius_km + 1e-9


def polygon_mask(g, ring_xy: np.ndarray) -> np.ndarray:
    """Cells whose centre falls inside the drawn ring (window frame, km)."""
    m = np.zeros(g.n, bool)
    ring = np.asarray(ring_xy, np.float64) - np.asarray(g.offset)
    m[fill_rings([ring], g.nx, g.ny, g.c)] = True
    return m


def pick(g, sc: np.ndarray, area: np.ndarray, count: int, d_min: float, alpha: float = 1.0,
         cover_r: float = 0.6) -> list[int]:
    """Up to `count` eligible cells of the area; fewer when the area cannot hold that many d_min apart."""
    return make_plan(g, sc, count, d_min, alpha, bans=~area, cover_r=cover_r).picks


def nearest_first(xy: np.ndarray, ok: np.ndarray, score: np.ndarray, origin, seed: int | None,
                  count: int, d_min: float) -> list[int]:
    """Yer seç (#94): the picked cell `seed` when it is suitable (`ok`), then up to `count` suitable cells
    nearest to `origin`, every one at least d_min from those already taken. Same distance: higher score first."""
    taken = [int(seed)] if seed is not None and ok[seed] else []
    wanted = count + len(taken)
    cells = np.flatnonzero(ok)
    dist = np.hypot(xy[cells, 0] - origin[0], xy[cells, 1] - origin[1])
    for j in np.lexsort((-score[cells], np.round(dist, 6))):
        if len(taken) >= wanted:
            break
        i = int(cells[j])
        if i != seed and spaced(xy[i], [xy[t] for t in taken], d_min):
            taken.append(i)
    return taken


def spaced(xy, others, d_min: float) -> bool:
    """True when the point is at least d_min from every other point (same threshold as the greedy selection)."""
    return all(float(np.hypot(xy[0] - x, xy[1] - y)) >= d_min * 0.999 - 1e-9 for x, y in others)


def hard_rules(g, i: int, others: list, d_min: float, xy=None) -> list[dict]:
    """The three rules of a recommendation (ONB-09): slope, excluded area, spacing.

    `i` is the cell of the pin, `xy` the pin itself (cell centre when not given), `others` the other pins (km).
    """
    mask = int(g.mask[i])
    here = g.xy(i) if xy is None else xy
    return [
        {"key": "slope", "label": "Eğim ≤ %15", "ok": mask != 3},
        {"key": "excluded", "label": "Elenen alan dışında", "ok": mask == 0},
        {"key": "spacing", "label": "Öneriler arası en az aralık", "ok": spaced(here, others, d_min)},
    ]


def top_parts(crit: np.ndarray, w, i: int, names: list[str], n: int = 3) -> list[str]:
    """The criteria that give the cell most of its points, as short sentences."""
    parts, _ = contrib(crit, w, i)
    order = sorted(range(len(parts)), key=lambda k: -parts[k])
    return [f"{names[k]}: {parts[k]} puan" for k in order[:n] if parts[k] > 0]


def better_outside(g, sc: np.ndarray, area: np.ndarray, picks: list[int], w, names: list[str],
                   margin: float = 5.0) -> dict | None:
    """Best eligible cell outside the area, if it beats the best suggestion inside by at least `margin` points."""
    out = np.flatnonzero((np.asarray(g.el) == 1) & ~area)
    if not len(out):
        return None
    j = int(out[int(np.argmax(sc[out]))])
    if not picks:
        return {"cell": j, "gain": None, "why": "Seçilen alanda uygun kare yok; en yüksek puanlı kare alanın dışında."}
    best = max(picks, key=lambda i: sc[i])
    gain = float(sc[j]) - float(sc[best])
    if gain < margin:
        return None
    there, _ = contrib(g.crit, w, j)
    here, _ = contrib(g.crit, w, best)
    diff = [there[k] - here[k] for k in range(len(there))]
    order = sorted(range(len(diff)), key=lambda k: -diff[k])
    reasons = [f"{names[k]} +{diff[k]}" for k in order[:2] if diff[k] > 0]
    why = f"Alandaki en iyi yerden {round(gain)} puan yüksek"
    return {"cell": j, "gain": round(gain, 2), "why": why + (": " + ", ".join(reasons) if reasons else "") + "."}
