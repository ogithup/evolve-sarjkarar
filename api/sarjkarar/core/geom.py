"""Small planar helpers shared by the core (demo: disk, fillRings, inR, dPts, cellXY, cellAt)."""
from __future__ import annotations

import math
from functools import lru_cache

import numpy as np


@lru_cache(maxsize=256)
def _disk(r_over_c: float) -> np.ndarray:
    R = r_over_c
    m = math.ceil(R)
    o = [(dx, dy) for dy in range(-m, m + 1) for dx in range(-m, m + 1) if dx * dx + dy * dy <= R * R + 1e-9]
    a = np.array(o, dtype=np.int64).reshape(-1, 2)
    a.flags.writeable = False
    return a


def disk(r_km: float, c_km: float) -> np.ndarray:
    """Integer (dx, dy) offsets of a disc of radius r (km) on a grid of cell size c (km), demo order."""
    return _disk(r_km / c_km)


def disk_indices(i: int, nx: int, ny: int, d: np.ndarray) -> np.ndarray:
    """Flat indices of the disc offsets around cell i that fall on the grid (demo order kept)."""
    x, y = i % nx, i // nx
    xx = x + d[:, 0]
    yy = y + d[:, 1]
    ok = (xx >= 0) & (yy >= 0) & (xx < nx) & (yy < ny)
    return (yy[ok] * nx + xx[ok]).astype(np.int64)


def fill_rings(rings: list[np.ndarray], nx: int, ny: int, c: float) -> list[int]:
    """Cells whose centres fall inside the rings (even-odd rule), in the demo's scan order."""
    if not rings:
        return []
    y0 = min(float(r[:, 1].min()) for r in rings if len(r))
    y1 = max(float(r[:, 1].max()) for r in rings if len(r))
    r0 = max(0, math.ceil(y0 / c - 0.5))
    r1 = min(ny - 1, math.floor(y1 / c - 0.5))
    out: list[int] = []
    edges = []
    for r in rings:
        if len(r) < 2:
            continue
        xi, yi = r[:, 0], r[:, 1]
        xj, yj = np.roll(xi, 1), np.roll(yi, 1)  # j = previous vertex, as in the JS loop
        edges.append((xi, yi, xj, yj))
    for iy in range(r0, r1 + 1):
        y = (iy + 0.5) * c
        xs_parts = []
        for xi, yi, xj, yj in edges:
            sel = (yi > y) != (yj > y)
            if sel.any():
                a, b, aj, bj = xi[sel], yi[sel], xj[sel], yj[sel]
                xs_parts.append(a + (y - b) * (aj - a) / (bj - b))
        if not xs_parts:
            continue
        xs = np.sort(np.concatenate(xs_parts))
        for k in range(0, len(xs) - 1, 2):
            a = max(0, math.ceil(xs[k] / c - 0.5))
            b = min(nx - 1, math.floor(xs[k + 1] / c - 0.5))
            base = iy * nx
            out.extend(range(base + a, base + b + 1))
    return out


def in_rings(x: float, y: float, rings: list[np.ndarray]) -> bool:
    """Even-odd point in polygon over all rings (demo inR)."""
    c = False
    for p in rings:
        n = len(p)
        j = n - 1
        for i in range(n):
            xi, yi, xj, yj = p[i, 0], p[i, 1], p[j, 0], p[j, 1]
            if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
                c = not c
            j = i
    return c


def nearest_dist(x: np.ndarray, y: np.ndarray, pts: np.ndarray, start: float = 9.0) -> np.ndarray:
    """Distance from each (x, y) to the nearest point in pts[:, :2]; `start` if none is closer (demo dPts)."""
    x = np.atleast_1d(np.asarray(x, dtype=np.float64))
    y = np.atleast_1d(np.asarray(y, dtype=np.float64))
    out = np.full(x.shape, start)
    if pts is None or len(pts) == 0:
        return out
    px, py = pts[:, 0].astype(np.float64), pts[:, 1].astype(np.float64)
    step = max(1, 4_000_000 // max(1, len(px)))
    for s in range(0, len(x), step):
        d = np.hypot(x[s:s + step, None] - px[None, :], y[s:s + step, None] - py[None, :]).min(axis=1)
        out[s:s + step] = np.minimum(out[s:s + step], d)
    return out


def cell_xy(i, nx: int, c: float):
    i = np.asarray(i)
    return (i % nx + 0.5) * c, (i // nx + 0.5) * c


def cell_at(x: float, y: float, nx: int, ny: int, c: float) -> int:
    ix, iy = math.floor(x / c), math.floor(y / c)
    return -1 if ix < 0 or iy < 0 or ix >= nx or iy >= ny else iy * nx + ix


def cell_name(i: int, nx: int) -> str:
    """Spreadsheet-like name, e.g. 'AB-07' (demo cellName)."""
    x = i % nx
    s = ""
    while True:
        s = chr(65 + x % 26) + s
        x = x // 26 - 1
        if x < 0:
            break
    return f"{s}-{i // nx + 1:02d}"


def cell_index(name: str, nx: int, ny: int) -> int:
    """Inverse of cell_name: 'AB-07' -> index; a plain number is taken as the index. -1 when not on the grid."""
    s = str(name).strip().upper()
    if s.isdigit():
        i = int(s)
        return i if 0 <= i < nx * ny else -1
    col, _, row = s.partition("-")
    if not col.isalpha() or not col.isascii() or not row.isdigit():
        return -1
    x = 0
    for ch in col:
        x = x * 26 + (ord(ch) - 64)
    x -= 1
    y = int(row) - 1
    return y * nx + x if 0 <= x < nx and 0 <= y < ny else -1
