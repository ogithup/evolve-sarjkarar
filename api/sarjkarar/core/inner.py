"""The extra layers inside four criteria (config `criteria_inner`). Pure NumPy, no I/O.

  Trafik   = KGM count (when a count point is near) + bus / metro + road class proxy (the old value)
  Elektrik = substation + power line
  Ana yol  = distance to the nearest main road + its lane count (when labelled)
  Rakip    = EPDK public DC (build_grid) + chargers EPDK does not list

A part without data drops out and its weight goes to the others, so an empty layer gives exactly the old value.
Every sub-value is 0..1 (NaN = no data) and is returned, so the cards can say where a criterion value comes from.
"""
from __future__ import annotations

import numpy as np
from scipy.spatial import cKDTree

from .geom import nearest_dist

NAN = np.nan


def lin(d: np.ndarray, a: float, b: float) -> np.ndarray:
    """1 at d <= a, 0 at d >= b, linear between."""
    return np.clip((b - d) / (b - a), 0.0, 1.0)


def polyline_dist(xs: np.ndarray, ys: np.ndarray, lines: list, start: float = 9.0) -> np.ndarray:
    """Distance from each point to the nearest polyline (km). `lines` = [pts (m, 2)] or [(kv, pts)]."""
    segs = []
    for ln in lines:
        p = np.asarray(ln[1] if isinstance(ln, tuple) else ln, np.float64)
        if len(p) >= 2:
            segs.append(np.column_stack([p[:-1], p[1:]]))
    out = np.full(len(xs), start)
    if not segs:
        return out
    S = np.vstack(segs)
    ax, ay, vx, vy = S[:, 0], S[:, 1], S[:, 2] - S[:, 0], S[:, 3] - S[:, 1]
    ll = vx * vx + vy * vy
    step = max(1, 2_000_000 // len(S))
    for s in range(0, len(xs), step):
        x, y = xs[s:s + step, None], ys[s:s + step, None]
        with np.errstate(invalid="ignore", divide="ignore"):
            t = np.clip(np.where(ll > 0, ((x - ax) * vx + (y - ay) * vy) / np.where(ll > 0, ll, 1), 0.0), 0, 1)
        out[s:s + step] = np.minimum(out[s:s + step], np.hypot(x - ax - t * vx, y - ay - t * vy).min(axis=1))
    return out


def _samples(win) -> tuple[cKDTree | None, np.ndarray]:
    """A point every ~25 m on every accessible main road (class >= 2): a KD-tree and the lane count of each point."""
    tree = getattr(win, "_lane_tree", None)
    if tree is not None:
        return tree
    pts, lanes = [], []
    rl = win.road_lanes or []
    for k, (cls, acc, p) in enumerate(win.roads):
        if not (cls and cls >= 2 and acc):
            continue
        p = np.asarray(p, np.float64)
        if len(p) < 2:
            continue
        ln = int(rl[k]) if k < len(rl) else 0
        a, b = p[:-1], p[1:]
        for s0, s1 in zip(a, b):
            m = max(1, int(np.hypot(*(s1 - s0)) / 0.025))
            t = (np.arange(m) / m)[:, None]
            q = s0 + t * (s1 - s0)
            pts.append(q)
            lanes.append(np.full(m, ln))
        pts.append(p[-1:])
        lanes.append(np.array([ln]))
    if not pts:
        win._lane_tree = (None, np.zeros(0, int))
    else:
        win._lane_tree = (cKDTree(np.vstack(pts)), np.concatenate(lanes))
    return win._lane_tree


def main_road_lanes(win, xs, ys) -> np.ndarray:
    """Lane count of the nearest accessible main road for each point (0 = road not labelled, -1 = no main road)."""
    tree, lanes = _samples(win)
    if tree is None:
        return np.full(len(np.atleast_1d(xs)), -1)
    _, j = tree.query(np.column_stack([np.atleast_1d(xs), np.atleast_1d(ys)]))
    return lanes[j]


def lane_value(lanes: np.ndarray, table: dict) -> np.ndarray:
    """Lane count -> 0..1 (NaN when the road is not labelled). `table` = {lanes: value}; the top key also covers more lanes."""
    out = np.full(len(lanes), NAN)
    top = max(table)
    for k, v in table.items():
        out[lanes == k] = v
    out[lanes >= top] = table[top]
    return out


def kgm_value(win, xs, ys, inner: dict) -> np.ndarray:
    """Traffic from the nearest KGM count point within radius: aadt / aadt_full (capped at 1); NaN when none is near."""
    out = np.full(len(xs), NAN)
    if not len(win.kgm):
        return out
    cfg = inner["kgm"]
    tree = cKDTree(win.kgm[:, :2])
    dd, j = tree.query(np.column_stack([xs, ys]))
    near = dd <= cfg["radius_km"]
    out[near] = np.minimum(1.0, win.kgm[j[near], 2] / cfg["aadt_full"])
    return out


def transit_value(win, xs, ys, inner: dict) -> np.ndarray:
    """Bus / metro closeness, 0..1; NaN when the window has neither layer."""
    cfg = inner["transit"]
    has_bus, has_metro = len(win.bus) > 0, len(win.metro) > 0
    if not (has_bus or has_metro):
        return np.full(len(xs), NAN)
    bus = lin(nearest_dist(xs, ys, win.bus), *cfg["bus"]) if has_bus else None
    metro = lin(nearest_dist(xs, ys, win.metro), *cfg["metro"]) if has_metro else None
    if bus is None:
        return metro
    if metro is None:
        return bus
    s = cfg.get("bus_share", 0.6)
    return s * bus + (1 - s) * metro


def wmean(items: list[tuple[np.ndarray, np.ndarray]]) -> np.ndarray:
    """Weighted mean of (value, weight) pairs where a NaN value drops out. Weights are per cell arrays or scalars."""
    num = 0.0
    den = 0.0
    for v, w in items:
        ok = ~np.isnan(v)
        w = np.broadcast_to(np.asarray(w, np.float64), v.shape)
        num = num + np.where(ok, np.nan_to_num(v) * w, 0.0)
        den = den + np.where(ok, w, 0.0)
    return np.where(den > 0, num / np.where(den > 0, den, 1), NAN)


def traffic(win, xs, ys, road: np.ndarray, inner: dict) -> tuple[np.ndarray, dict]:
    """Trafik = KGM + bus/metro + road class. Without a count point the road class takes the KGM share."""
    w = inner["trafik"]
    kg = kgm_value(win, xs, ys, inner)
    tr = transit_value(win, xs, ys, inner)
    has_k = ~np.isnan(kg)
    val = wmean([(road, np.where(has_k, w["road"], w["road"] + w["kgm"])), (kg, w["kgm"]), (tr, w["transit"])])
    return val, {"trafik.road": road, "trafik.kgm": kg, "trafik.transit": tr}


def electricity(win, xs, ys, trafo_val: np.ndarray, line_val_fn, inner: dict) -> tuple[np.ndarray, dict]:
    w = inner["elektrik"]
    line = line_val_fn() if len(win.power) else np.full(len(xs), NAN)
    return wmean([(trafo_val, w["trafo"]), (line, w["line"])]), {"elektrik.trafo": trafo_val, "elektrik.line": line}


def main_road(win, xs, ys, dist_val: np.ndarray, inner: dict) -> tuple[np.ndarray, dict]:
    w = inner["anayol"]
    lanes = main_road_lanes(win, xs, ys)
    lv = lane_value(lanes, {int(k): v for k, v in inner["lanes_value"].items()})
    lv[lanes < 0] = NAN
    return wmean([(dist_val, w["dist"]), (lv, w["lanes"])]), {"anayol.dist": dist_val, "anayol.lanes": lv}
