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


def hard_rules(g, i: int, picks: list[int], d_min: float) -> list[dict]:
    """The same three rules the reason card shows (ONB-09): slope, excluded area, spacing."""
    mask = int(g.mask[i])
    others = [p for p in picks if p != i]
    gap = None
    if others:
        x, y = g.xy(i)
        ox, oy = g.xy(np.asarray(others))
        gap = float(np.hypot(ox - x, oy - y).min())
    return [
        {"key": "slope", "label": "Eğim ≤ %15", "ok": mask != 3},
        {"key": "excluded", "label": "Elenen alan dışında", "ok": mask == 0},
        {"key": "spacing", "label": "Öneriler arası en az aralık", "ok": gap is None or gap >= d_min - 0.05},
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
