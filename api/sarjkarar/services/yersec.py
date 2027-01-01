"""Yer seç (#71) and the reason card checks (#72).

Yer seç is a thin layer over `advising.advise()`: the chosen cell is the centre, the radius is the area,
`d_min` is fixed at 300 m and the weights come from the Az / Orta / Çok levels. The answer is re-sorted by
distance to the chosen cell. The operator checks only read data we already have (OSM transformers, OSM
waiting places, EPDK rivals); what we do not have stays "unknown" / "veri aranıyor".
"""
from __future__ import annotations

import numpy as np

from ..core import advise as A
from ..core import explain
from ..core import warnings as W
from ..core.geom import cell_index, cell_name
from ..core.levels import levels_of, weights_from_levels
from ..core.params import CRITERIA
from ..core.score import contrib, score
from ..settings import config
from . import advising
from .grids import GridHandle
from .planning import neighbourhood_name, weights_for

# OSM POI category -> waiting place kind (pipeline/fetch_osm.py POI_CAT)
POI_WAIT = {1: "avm", 2: "market", 6: "otopark", 7: "akaryakit", 9: "dinlenme"}
# parking_site.kind -> waiting place kind (parcels and plain buildings are not places to wait)
SITE_WAIT = {"parking": "otopark", "otopark": "otopark", "mall": "avm", "avm": "avm", "fuel": "akaryakit"}
DATIVE = {0: "'a", 1: "'e", 2: "'ye", 3: "'e", 4: "'e", 5: "'e", 6: "'ya", 7: "'ye", 8: "'e", 9: "'a"}   # Öneri 2'ye
WAIT_LABEL = {"avm": "AVM", "market": "market", "otopark": "otopark", "akaryakit": "akaryakıt", "dinlenme": "dinlenme tesisi"}


def opt() -> dict:
    return config()["yer_sec"]


def find_cell(h: GridHandle, cell_id: str) -> int:
    """Cell index for 'AY-14' (or a plain index). ValueError when it is not a cell of the work window."""
    g = h.grid
    i = cell_index(cell_id, g.nx, g.ny)
    if i < 0 or not g.inside[i]:
        raise ValueError(f"kare bulunamadı: {cell_id}")
    return i


def weights_of(levels: dict | None, weights) -> tuple[np.ndarray, dict | None]:
    """(weights in criterion order, levels written out). Levels win over weights; neither = all Orta."""
    if levels:
        return weights_from_levels(levels), levels_of(levels)
    if weights is not None:
        w = np.asarray(weights, np.float64)
        return w / w.sum(), None
    return weights_from_levels({}), levels_of({})


def wdict(w) -> dict:
    return {k: round(float(w[q]), 3) for q, k in enumerate(CRITERIA)}


def _km_xy(h: GridHandle, lonlat) -> tuple[float, float]:
    x, y = h.frame.xy(lonlat[0], lonlat[1])
    return float(x), float(y)


def nearest_wait(h: GridHandle, sites, x: float, y: float, max_km: float) -> dict | None:
    """Nearest place to wait while charging (OSM POI or a loaded parking / mall polygon) within max_km."""
    from shapely.geometry import Point
    best = None
    P = h.win.poi
    if len(P):
        cats = P[:, 2].astype(int)
        m = np.isin(cats, list(POI_WAIT))
        if m.any():
            d = np.hypot(P[m, 0] - x, P[m, 1] - y)
            j = int(np.argmin(d))
            if d[j] <= max_km:
                best = (float(d[j]), POI_WAIT[int(cats[m][j])], None, "OSM", (float(P[m, 0][j]), float(P[m, 1][j])))
    p = Point(x, y)
    for s in sites or ():
        kind = SITE_WAIT.get(str(s.kind).lower())
        if kind is None:
            continue
        d = float(s.geom.distance(p))
        if d <= max_km and (best is None or d < best[0]):
            from shapely.ops import nearest_points
            q = nearest_points(s.geom, p)[0]
            best = (d, kind, s.info.get("name"), s.info.get("source") or "parking_site", (float(q.x), float(q.y)))
    if best is None:
        return None
    return {"kind": best[1], "label": WAIT_LABEL[best[1]], "dist_m": round(best[0] * 1000), "name": best[2], "source": best[3],
            "xy": best[4]}


def nearest_trafo(h: GridHandle, x: float, y: float) -> dict | None:
    T = h.win.trafo
    if not len(T):
        return None
    d = np.hypot(T[:, 0] - x, T[:, 1] - y)
    j = int(np.argmin(d))
    return {"dist_m": round(float(d[j]) * 1000), "kv": float(T[j, 2]) or None, "xy": (float(T[j, 0]), float(T[j, 1]))}


def nearest_rival(h: GridHandle, x: float, y: float) -> dict | None:
    D = h.win.dc_pub
    if not len(D):
        return None
    d = np.hypot(D[:, 0] - x, D[:, 1] - y)
    j = int(np.argmin(d))
    return {"dist_m": round(float(d[j]) * 1000), "kw": float(D[j, 2]) or None, "xy": (float(D[j, 0]), float(D[j, 1]))}


def nearest_unreg(h: GridHandle, x: float, y: float) -> dict | None:
    """Nearest charger EPDK does not list (OSM-only or OCM without an EPDK site); a weaker rival than an EPDK DC."""
    U = getattr(h.win, "unreg", None)
    if U is None or not len(U):
        return None
    d = np.hypot(U[:, 0] - x, U[:, 1] - y)
    j = int(np.argmin(d))
    return {"dist_m": round(float(d[j]) * 1000), "xy": (float(U[j, 0]), float(U[j, 1])), "source": "OSM" if U[j, 2] == 0 else "OCM"}


def nearest_main_road(h: GridHandle, x: float, y: float) -> dict | None:
    """The point on the nearest accessible main road (class >= 2), the road the DC rule measures."""
    best = None
    for cls, acc, pts in h.win.roads:
        if not (cls and cls >= 2 and acc):
            continue
        p = np.asarray(pts, dtype=np.float64)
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
            best = (float(d[j]), float(qx[j]), float(qy[j]))
    return None if best is None else {"dist_m": round(best[0] * 1000), "xy": (best[1], best[2])}


def _ll(h: GridHandle, xy) -> list[float]:
    lon, lat = h.frame.lonlat(xy[0], xy[1])
    return [round(float(lon), 6), round(float(lat), 6)]


def places_of(h: GridHandle, sites, lonlat, cell: int, others=()) -> dict:
    """Places that the sentences name, with coordinates (24 Dec: a click shows them on the map with a line).
    Each one is measured from the same point as its distance: the pin for trafo / rival / waiting place / other
    suggestions, the cell centre for the main road (the DC rule's input)."""
    o = opt()
    x, y = _km_xy(h, lonlat)
    out: dict = {}
    tr = nearest_trafo(h, x, y)
    if tr:
        out["trafo"] = {"lonlat": _ll(h, tr["xy"]), "from": list(lonlat), "dist_m": tr["dist_m"],
                        "label": "Trafo (konum OSM)" + (f" · {tr['kv']:g} kV" if tr.get("kv") else ""), "source": "OSM"}
    rv = nearest_rival(h, x, y)
    if rv:
        out["rival"] = {"lonlat": _ll(h, rv["xy"]), "from": list(lonlat), "dist_m": rv["dist_m"],
                        "label": "Rakip DC istasyon (EPDK)" + (f" · {rv['kw']:g} kW" if rv.get("kw") else ""), "source": "EPDK"}
    wp = nearest_wait(h, sites, x, y, o["wait_search_m"] / 1000)
    if wp:
        out["wait"] = {"lonlat": _ll(h, wp["xy"]), "from": list(lonlat), "dist_m": wp["dist_m"],
                       "label": (wp.get("name") or wp["label"].capitalize()) + f" ({wp['source']})", "source": wp["source"]}
    cx, cy = (float(v) for v in h.grid.xy(cell))
    rd = nearest_main_road(h, cx, cy)
    if rd:
        out["road"] = {"lonlat": _ll(h, rd["xy"]), "from": _ll(h, (cx, cy)), "dist_m": rd["dist_m"], "label": "Ana yol (OSM)", "source": "OSM"}
    near = sorted(((float(np.hypot(*(np.subtract(_km_xy(h, q["lonlat"]), (x, y))))), q) for q in others), key=lambda t: t[0])
    if near:
        d, q = near[0]
        out["spacing"] = {"lonlat": list(q["lonlat"]), "from": list(lonlat), "dist_m": round(d * 1000),
                          "label": f"Öneri {q['seq']}", "rank": q["seq"]}
    return out


def warn_limits() -> dict:
    """The limits the pin marks use (server rules + the browser's money / robustness rules)."""
    o = opt()
    return ({k: o[k] for k in ("trafo_search_m", "trafo_warn_m", "min_score", "edge_margin", "rival_ok_m", "wait_ok_m")}
            | {"trafo_far_level": o.get("trafo_far_level", "u")} | dict(o.get("warnings") or {}))


def site_warnings(h: GridHandle, sites, lonlat, score_value: float) -> dict:
    """Transformer / rival / waiting place distances of one pin and the warnings built from them."""
    o = opt()
    x, y = _km_xy(h, lonlat)
    tr, rv = nearest_trafo(h, x, y), nearest_rival(h, x, y)
    wp = nearest_wait(h, sites, x, y, o["wait_search_m"] / 1000)
    un = nearest_unreg(h, x, y)
    # a charger EPDK does not list counts as a rival too; the nearer of the two is the distance the rule checks
    rival = [v["dist_m"] for v in (rv, un) if v]
    d = {"trafo_m": tr and tr["dist_m"], "rival_m": min(rival) if rival else None, "wait_m": wp and wp["dist_m"],
         "rival_dc_m": rv and rv["dist_m"], "rival_unreg_m": un and un["dist_m"]}
    ws = W.suggestion_warnings(d["trafo_m"], score_value, d["rival_m"], d["wait_m"], warn_limits())
    for w in ws:
        if w["code"] == "rival_near":     # which rival is the nearest: an EPDK DC or a charger EPDK does not list
            w["src"] = "unreg" if rv is None or (un is not None and un["dist_m"] < rv["dist_m"]) else "dc"
    return d | {"warnings": ws}


def plan_warnings(h: GridHandle, plan: dict, sites=()) -> dict:
    """GET /yer-sec/{pid}/warnings: the pin marks of every suggestion of a saved Yer seç plan."""
    we, _ = weights_for(h, plan["weights"])
    items = []
    for p in plan["picks"]:
        _, total = contrib(h.grid.crit, we, p["cell"])
        items.append({"rank": p["seq"], **site_warnings(h, sites, p["lonlat"], total),
                      "places": places_of(h, sites, p["lonlat"], p["cell"], [q for q in plan["picks"] if q["seq"] != p["seq"]])})
    return {"plan_id": plan["id"], "limits": warn_limits(), "items": items}


def select(g, sc: np.ndarray, area: np.ndarray, origin, seed: int | None,
           count: int) -> tuple[list[int], int | None]:
    """(cells in walk order, the pick when it is one of them) for scores `sc` of grid `g` (#94)."""
    o = opt()
    points = np.floor(sc.astype(np.float64) + 0.5)                     # the whole score the screens show
    ok = area & (np.asarray(g.el) == 1) & (points >= o["min_score"])
    xy = np.column_stack(g.xy(np.arange(g.n)))
    if seed is not None and seed >= 0:
        ok[seed] = bool(g.el[seed]) and points[seed] >= o["min_score"]    # the pick counts even outside a tiny radius
    else:
        seed = None
    cells = A.nearest_first(xy, ok, points, origin, seed, count, o["d_min_km"])
    return cells, (seed if cells and seed is not None and cells[0] == seed else None)


def reasons(g, i: int, total: int) -> list[str]:
    """Why the picked cell is not suitable; empty when it is."""
    mask, low = int(g.mask[i]), opt()["min_score"]
    if mask == 3:
        return ["eğim %15 üstü"]
    if mask:
        return [f"elenen alan: {config()['mask_kinds'].get(mask)}"]
    if not g.el[i]:
        return ["uygun alan dışında"]
    return [f"puan {total} < {low}"] if total < low else []


def cell_card(h: GridHandle, i: int, we, sites=()) -> dict:
    from . import facts
    g = h.grid
    lon, lat = h.lonlat(i)
    _, total = contrib(g.crit, we, i)
    mask = int(g.mask[i])
    why = reasons(g, i, int(total))
    return {"suitable": not why, "reasons": why, "id": cell_name(i, g.nx), "index": int(i), "mahalle": neighbourhood_name(h, i),
            "score": int(total), "lonlat": [round(lon, 6), round(lat, 6)],
            "checks": {"eligible": bool(g.el[i]), "slope_ok": mask != 3, "not_excluded": mask == 0},
            "mask": mask, "mask_reason": config()["mask_kinds"].get(mask) if mask else None,
            "facts": facts.facts_for(h, sites, [round(lon, 6), round(lat, 6)], i)}


def _setup(ch: dict) -> dict:
    return {"type": ch["current"], "kw": ch["kw"], "why": ch["why"],
            "rule": {"road_m": round(ch["inputs"]["road_km"] * 1000), "road_max_m": round(ch["rule"]["road_km_max"] * 1000),
                     "traffic": ch["inputs"]["traffic"], "traffic_min": ch["rule"]["traffic_min"]},
            "checks": ch["checks"]}


def run(h: GridHandle, req, sites=()) -> dict:
    """POST /yer-sec answer. `req` has cell_id, radius_m, count, levels, weights."""
    from . import facts
    g = h.grid
    o = opt()
    i = find_cell(h, req.cell_id)
    w_in, levels = weights_of(req.levels, req.weights)
    we, warn = weights_for(h, w_in)
    sc = score(g.crit, we, g.el)
    lon, lat = h.lonlat(i)
    cx, cy = (float(v) for v in g.xy(i))
    area = area_of(h, g, [lon, lat], req.radius_m)
    cells, pick = select(g, sc, area, (cx, cy), i, req.count)

    # a suggestion other than the pick moves to a parking / fuel polygon when its pin still keeps the rules
    near_km = config()["advise"]["snap_near_m"] / 1000
    pins = [tuple(float(v) for v in g.xy(c)) for c in cells]
    placed = []
    for n, c in enumerate(cells):
        if c == pick:
            placed.append((pins[n], c, None, advising.NO_POLYGON))
            continue
        pin, j, polygon, note = advising._pin(h, sites, c, area, pins[:n] + pins[n + 1:], o["d_min_km"], near_km)
        pins[n] = pin
        placed.append((pin, j, polygon, note))

    def dist_m(n: int) -> int:
        return round(float(np.hypot(pins[n][0] - cx, pins[n][1] - cy)) * 1000)

    out = []
    order = sorted(range(len(cells)), key=lambda n: (cells[n] != pick, dist_m(n), -sc[cells[n]]))
    for rank, n in enumerate(order, 1):
        c, (pin, j, polygon, note) = cells[n], placed[n]
        plon, plat = (round(float(v), 6) for v in h.frame.lonlat(*pin))
        x, y = _km_xy(h, [plon, plat])
        ch = explain.charger_type(g, c, h.params.charger_rule)
        parts, total = contrib(g.crit, we, c)
        sw = site_warnings(h, sites, [plon, plat], total)
        out.append({"rank": rank, "is_pick": c == pick, "cell_id": cell_name(c, g.nx), "cell": int(c),
                    "mahalle": neighbourhood_name(h, c), "score": int(total), "score_exact": round(float(sc[c]), 2),
                    "dist_m": dist_m(n), "lonlat": [plon, plat],
                    "charger": {"type": ch["current"], "kw": ch["kw"], "why": ch["why"], **_setup(ch)["rule"], **ch["checks"]},
                    "wait_place": nearest_wait(h, sites, x, y, o["wait_search_m"] / 1000),
                    "parts": dict(zip(CRITERIA, parts)),
                    "rules": A.hard_rules(g, j, pins[:n] + pins[n + 1:], o["d_min_km"], xy=pin),
                    "polygon": polygon, "polygon_note": note, "confidence": round(float(g.conf[c]), 3),
                    "facts": facts.facts_for(h, sites, [plon, plat], c), **sw})

    others = [{"seq": q["rank"], "lonlat": q["lonlat"]} for q in out]
    for q in out:
        q["places"] = places_of(h, sites, q["lonlat"], q["cell"], [x for x in others if x["seq"] != q["rank"]])
    status, reason, notes = "ok", None, list(warn)
    spacing = round(o["d_min_km"] * 1000)
    if not out:
        status = "empty"
        reason = (f"{req.radius_m} m içinde puanı en az {o['min_score']} olan uygun kare yok "
                  f"(eğim, elenen alan, {spacing} m aralık). Yarıçapı büyütün ya da başka bir kare seçin.")
    elif len(out) - (pick is not None) < req.count:
        notes.append(f"{req.radius_m} m içinde puanı en az {o['min_score']} olan, {spacing} m aralıklı "
                     f"{len(out)} yer bulundu.")
    return {"status": status, "reason": reason, "grid_id": h.id, "weights": wdict(we), "weights_list": we.tolist(),
            "levels": levels, "min_score": o["min_score"],
            "cell": cell_card(h, i, we, sites), "center_km": [cx, cy], "radius_m": req.radius_m, "count": req.count,
            "suggestions": out, "min_spacing_m": spacing, "notes": notes, "warn_limits": warn_limits(),
            "operator_view": config().get("operator_view")}


def as_plan(h: GridHandle, res: dict) -> dict:
    """The Yer seç answer in the shape POST /plans stores (same keys as planning.preview)."""
    from ..core.plan import coverage_of
    g = h.grid
    w = list(res["weights_list"])
    cells = [q["cell"] for q in res["suggestions"]]
    picks = [{"seq": q["rank"], "cell": q["cell"], "lonlat": q["lonlat"], "score": q["score_exact"], "year": 1,
              "neighbourhood": q["mahalle"], "charger": {"current": q["charger"]["type"], "kw": q["charger"]["kw"]},
              "slope_ok": bool(g.mask[q["cell"]] != 3)} for q in res["suggestions"]]
    cov = coverage_of(g, cells, h.params.cover_r) if cells else 0.0
    mean = float(np.mean([q["score_exact"] for q in res["suggestions"]])) if cells else 0.0
    return {"weights": w, "picks": picks, "coverage": cov, "mean_score": mean, "simple_coverage": cov,
            "unconstrained_coverage": cov, "warnings": res["notes"], "selection": "yer_sec"}


def _state(ok: bool | None) -> str:
    return "unknown" if ok is None else "ok" if ok else "warn"


def checks(h: GridHandle, plan: dict, rank: int, sites=()) -> dict:
    """GET /yer-sec/{pid}/suggestions/{rank}/checks. `plan` is plans.plan_dict() of a Yer seç plan."""
    from . import facts
    g = h.grid
    o = opt()
    ys = plan["yer_sec"]
    picks = plan["picks"]
    me = next(p for p in picks if p["seq"] == rank)
    we, _ = weights_for(h, plan["weights"])
    i = me["cell"]
    x, y = _km_xy(h, me["lonlat"])
    others = [(p["seq"], _km_xy(h, p["lonlat"])) for p in picks if p["seq"] != rank]
    d_min = o["d_min_km"]
    dist = sorted(((float(np.hypot(px - x, py - y)), seq) for seq, (px, py) in others))
    spacing_ok = all(d >= d_min * 0.999 - 1e-9 for d, _ in dist)
    ch = explain.charger_type(g, i, h.params.charger_rule)
    parts, total = contrib(g.crit, we, i)
    mask = int(g.mask[i])
    lon, lat = me["lonlat"]
    cell = ys["cell"]
    cx, cy = (float(v) for v in g.xy(cell))

    rows = []
    tr = nearest_trafo(h, x, y)
    if tr is None:
        rows.append({"key": "grid", "text": "en yakın trafo", "value_m": None, "state": "unknown", "note": "veri aranıyor"})
    else:
        rows.append({"key": "grid", "text": "en yakın trafo", "value_m": tr["dist_m"], "state": "ask",
                     "note": "konum OSM, kapasite bilinmiyor", "ask": "Başkent EDAŞ"})
    wp = nearest_wait(h, sites, x, y, o["wait_search_m"] / 1000)
    if wp is None:
        rows.append({"key": "wait", "text": "bekleme yeri", "value_m": None, "state": "warn",
                     "note": f"{o['wait_search_m']} m içinde market / AVM / otopark / akaryakıt yok (OSM)"})
    else:
        rows.append({"key": "wait", "text": f"bekleme yeri: {wp['label']}", "value_m": wp["dist_m"],
                     "state": _state(wp["dist_m"] <= o["wait_ok_m"]), "limit_m": o["wait_ok_m"]})
    rv = nearest_rival(h, x, y)
    if rv is None:
        rows.append({"key": "rival", "text": "en yakın rakip DC", "value_m": None, "state": "ok",
                     "note": "çalışma penceresinde halka açık DC yok (EPDK)"})
    else:
        rows.append({"key": "rival", "text": "en yakın rakip DC", "value_m": rv["dist_m"],
                     "state": _state(rv["dist_m"] >= o["rival_ok_m"]), "limit_m": o["rival_ok_m"]})
    if dist:
        d, seq = dist[0]
        rows.append({"key": "spacing", "text": f"Öneri {seq}{DATIVE[seq % 10]}", "value_m": round(d * 1000), "rank": seq,
                     "state": _state(d >= d_min * 0.999), "limit_m": round(d_min * 1000)})
    else:
        rows.append({"key": "spacing", "text": "başka öneri yok", "value_m": None, "state": "ok"})
    rows.append({"key": "park", "text": "park yerinin işgal riski", "value_m": None, "state": "unknown", "note": "veri aranıyor"})

    # "Seçtiğin kare neden 1. değil?": the chosen cell against the best suggestion
    best = max(picks, key=lambda p: p["score"])
    cparts, ctotal = contrib(g.crit, we, cell)
    bparts, btotal = contrib(g.crit, we, best["cell"])
    diff = [(CRITERIA[k], cparts[k] - bparts[k]) for k in range(len(CRITERIA))]
    main = [[k, v] for k, v in sorted(diff, key=lambda t: t[1]) if v < 0][:3]
    why_cell = {"cell_id": cell_name(cell, g.nx), "cell_score": ctotal, "best_rank": best["seq"], "best_score": btotal,
                "is_suggestion": any(p["cell"] == cell for p in picks), "main_diff": main,
                "cell_rules": {"eligible": bool(g.el[cell]), "slope_ok": int(g.mask[cell]) != 3, "not_excluded": int(g.mask[cell]) == 0},
                "mask_reason": config()["mask_kinds"].get(int(g.mask[cell])) if g.mask[cell] else None}
    nxt = next((p for p in picks if p["seq"] == (rank % len(picks)) + 1 and p["seq"] != rank), None)
    compare = None
    if nxt is not None:
        oparts, ototal = contrib(g.crit, we, nxt["cell"])
        compare = {"rank": nxt["seq"], "score": ototal, "contributions": dict(zip(CRITERIA, oparts)),
                   "diff": {k: parts[q] - oparts[q] for q, k in enumerate(CRITERIA)}}
    ov = config().get("operator_view") or {}
    return {"plan_id": plan["id"], "rank": rank, "of": len(picks), "is_pick": i == cell, "cell_id": cell_name(i, g.nx), "cell": i,
            "mahalle": me["neighbourhood"], "lonlat": [lon, lat], "score": total,
            "dist_to_cell_m": round(float(np.hypot(x - cx, y - cy)) * 1000), "chosen_cell_id": cell_name(cell, g.nx),
            "setup": _setup(ch),
            "hard_rules": {"slope_ok": mask != 3, "not_excluded": mask == 0, "spacing_ok": spacing_ok,
                           "spacing_min_m": round(d_min * 1000)},
            "contributions": dict(zip(CRITERIA, parts)), "operator_checks": rows, "why_cell_not_first": why_cell,
            "places": places_of(h, sites, me["lonlat"], i, [p for p in picks if p["seq"] != rank]),
            "facts": facts.facts_for(h, sites, me["lonlat"], i),
            "chosen_facts": facts.facts_for(h, sites, list(h.lonlat(cell)), cell),
            "best_facts": facts.facts_for(h, sites, best["lonlat"], best["cell"]),
            "compare": compare, "tkgm_url": f"https://parselsorgu.tkgm.gov.tr/#ara/cografi/{lat:.6f}/{lon:.6f}",
            "money_notes": ov.get("money_notes"), "checks_note": ov.get("checks_note"), "sources": ov.get("sources", [])}


def search(h: GridHandle, q: str, limit: int = 10) -> list[dict]:
    """GET /cells/search: a cell id ('AY-14') or part of a neighbourhood name (Turkish letters folded)."""
    g = h.grid
    q = (q or "").strip()
    if not q:
        return []
    out = []
    i = cell_index(q, g.nx, g.ny)
    if i >= 0 and g.inside[i]:
        out.append(i)
    key = fold(q)
    if len(key) >= 2:
        names = [m.name for m in h.win.mah]
        for k, name in enumerate(names):
            if key in fold(name):
                cells = np.flatnonzero((g.mah == k + 1) & (g.inside == 1))
                if not len(cells):
                    continue
                el = cells[g.el[cells] == 1]
                pool = el if len(el) else cells
                x, y = g.xy(pool)
                c = int(pool[int(np.argmin(np.hypot(x - x.mean(), y - y.mean())))])   # the cell nearest the middle
                if c not in out:
                    out.append(c)
            if len(out) >= limit:
                break
    res = []
    for c in out[:limit]:
        lon, lat = h.lonlat(c)
        res.append({"cell_id": cell_name(c, g.nx), "cell": int(c), "mahalle": neighbourhood_name(h, c),
                    "lonlat": [round(lon, 6), round(lat, 6)], "eligible": bool(g.el[c])})
    return res


def fold(s: str) -> str:
    tr = str.maketrans("çğıöşüÇĞİIÖŞÜâîû", "cgiosucgiiosuaiu")
    return s.translate(tr).lower()


def area_of(h: GridHandle, g, cell_lonlat, radius_m: int) -> np.ndarray:
    """The search circle on grid g (another cell size of the same window keeps the same km frame)."""
    x, y = h.frame.xy(cell_lonlat[0], cell_lonlat[1])
    return A.circle_mask(g, float(x), float(y), radius_m / 1000)
