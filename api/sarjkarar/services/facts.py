"""The surroundings of a pin or a cell, as facts the cards turn into sentences (Yer seç card, Gerekçe kartı, Güven ve onay).

Everything is measured from the window data the score already uses, so a sentence and the score never disagree.
A fact is a small dict with its distance and, when it is a place on the map, `lonlat` + `from` (a click shows it with a line).
A missing layer gives None (the card then says "veri yok"); an empty result within reach gives a fact with `dist_m` None
where that matters ("yakında durak yok" is a different sentence from "durak verisi yok").
"""
from __future__ import annotations

import numpy as np
from shapely.geometry import Point, Polygon

from ..core import inner as IN
from ..core.params import CRITERIA
from . import yersec as Y

LAND_LABEL = {1: "konut", 2: "sanayi", 3: "ticaret"}
# OSM POI categories the sentences name (web/src/lib/popup.ts): 1 AVM, 2 süpermarket, 6 otopark, 7 akaryakıt
POI_KIND = {"avm": (1,), "market": (2,), "park": (6,), "fuel": (7,)}
NEAR_BUS_M, NEAR_METRO_M, NEAR_KGM_M, REACH_KM = 400, 800, 400, 1.0


def _nearest(P: np.ndarray, x: float, y: float):
    if not len(P):
        return None
    d = np.hypot(P[:, 0] - x, P[:, 1] - y)
    j = int(np.argmin(d))
    return float(d[j]), j, d


def nearest_on_lines(lines, x: float, y: float):
    """(km, (qx, qy), index) of the nearest point on a list of [(kv, pts)] / [pts] polylines, or None."""
    best = None
    for k, ln in enumerate(lines):
        p = np.asarray(ln[1] if isinstance(ln, tuple) else ln, np.float64)
        if len(p) < 2:
            continue
        a, b = p[:-1], p[1:]
        v = b - a
        ll = (v * v).sum(1)
        t = np.clip(np.where(ll > 0, ((x - a[:, 0]) * v[:, 0] + (y - a[:, 1]) * v[:, 1]) / np.where(ll > 0, ll, 1), 0), 0, 1)
        qx, qy = a[:, 0] + t * v[:, 0], a[:, 1] + t * v[:, 1]
        d = np.hypot(qx - x, qy - y)
        j = int(np.argmin(d))
        if best is None or d[j] < best[0]:
            best = (float(d[j]), (float(qx[j]), float(qy[j])), k)
    return best


def _place(h, lonlat, xy, dist_km: float, **kw) -> dict:
    return {"dist_m": round(dist_km * 1000), "lonlat": Y._ll(h, xy), "from": list(lonlat), **kw}


def _val(a, i):
    v = float(a[i])
    return None if np.isnan(v) else round(v, 3)


def facts_for(h, sites, lonlat, cell: int) -> dict:
    """Facts around `lonlat` (the pin); the values of the criteria parts are read at `cell` (the grid cell of the pin)."""
    w, g = h.win, h.grid
    x, y = Y._km_xy(h, lonlat)
    cx, cy = (float(v) for v in g.xy(cell))
    out: dict = {}

    # --- traffic: bus stop, metro entrance, KGM count point
    bus, metro = getattr(w, "bus", np.zeros((0, 2))), getattr(w, "metro", np.zeros((0, 2)))
    tr: dict = {"has_layer": bool(len(bus) or len(metro)), "bus": None, "metro": None}
    r = _nearest(bus, x, y)
    if r:
        tr["bus"] = _place(h, lonlat, bus[r[1], :2], r[0], count=int((r[2] * 1000 <= NEAR_BUS_M).sum()), near_m=NEAR_BUS_M)
    r = _nearest(metro, x, y)
    if r:
        tr["metro"] = _place(h, lonlat, metro[r[1], :2], r[0], near_m=NEAR_METRO_M)
    out["transit"] = tr
    kg = getattr(w, "kgm", np.zeros((0, 3)))
    r = _nearest(kg, x, y)
    out["kgm"] = None
    if r and r[0] <= REACH_KM:
        roads = getattr(w, "kgm_road", [])
        out["kgm"] = _place(h, lonlat, kg[r[1], :2], r[0], aadt=int(kg[r[1], 2]), road=roads[r[1]] if r[1] < len(roads) else "",
                            in_score=r[0] * 1000 <= NEAR_KGM_M)

    # --- road: the main road the DC rule measures, its lanes
    rd = Y.nearest_main_road(h, cx, cy)
    out["road"] = None
    if rd:
        lanes = int(IN.main_road_lanes(w, np.array([cx]), np.array([cy]))[0])
        out["road"] = {"dist_m": rd["dist_m"], "lonlat": Y._ll(h, rd["xy"]), "from": Y._ll(h, (cx, cy)), "lanes": lanes if lanes > 0 else None}

    # --- electricity: substation, power line
    t = Y.nearest_trafo(h, x, y)
    out["trafo"] = t and {"dist_m": t["dist_m"], "kv": t["kv"], "lonlat": Y._ll(h, t["xy"]), "from": list(lonlat)}
    power = getattr(w, "power", [])
    ln = nearest_on_lines(power, x, y)
    out["line"] = ln and _place(h, lonlat, ln[1], ln[0], kv=power[ln[2]][0] or None)

    # --- waiting place, rivals
    o = Y.opt()
    wp = Y.nearest_wait(h, sites, x, y, o["wait_search_m"] / 1000)
    out["poi"] = {}
    P = w.poi
    for kind, cats in POI_KIND.items():
        m = np.isin(P[:, 2].astype(int), cats) if len(P) else np.zeros(0, bool)
        r = _nearest(P[m], x, y) if m.any() else None
        out["poi"][kind] = r and _place(h, lonlat, P[m][r[1], :2], r[0], name=None)
    out["wait"] = wp and {"dist_m": wp["dist_m"], "kind": wp["kind"], "label": wp["label"], "name": wp.get("name"), "source": wp["source"],
                          "lonlat": Y._ll(h, wp["xy"]), "from": list(lonlat)}
    rv = Y.nearest_rival(h, x, y)
    out["rival"] = rv and {"dist_m": rv["dist_m"], "kw": rv["kw"], "lonlat": Y._ll(h, rv["xy"]), "from": list(lonlat)}
    un = getattr(w, "unreg", np.zeros((0, 3)))
    r = _nearest(un, x, y)
    out["unreg"] = None
    if r:
        out["unreg"] = _place(h, lonlat, un[r[1], :2], r[0], source="OSM" if un[r[1], 2] == 0 else "OCM",
                              count=int((r[2] <= REACH_KM).sum()))

    # --- land use: only a fact (not in the score); None when no polygon covers the pin
    out["land"] = None
    pt = Point(x, y)
    for kind, ring in getattr(w, "landuse", []):
        ring = np.asarray(ring)
        if len(ring) >= 3 and Polygon(ring).buffer(0).contains(pt):
            out["land"] = {"kind": int(kind), "label": LAND_LABEL.get(int(kind), "diğer")}
            break

    # --- the parts of the criteria values at the cell (0..1 before the min-max scaling, None = no data)
    out["values"] = {k: _val(v, cell) for k, v in (g.parts or {}).items()}
    out["crit"] = {k: round(float(g.crit[q, cell]), 3) for q, k in enumerate(CRITERIA)}
    out["inner"] = bool(h.params.inner)
    return out
