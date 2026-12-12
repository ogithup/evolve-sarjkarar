"""Builds the /advise answer from a cached grid. Numbers come from the core; unknown values stay null."""
from __future__ import annotations

import numpy as np

from ..core import advise as A
from ..core import explain, finance, snap
from ..core.geom import cell_name
from ..core.score import contrib, score
from ..settings import config
from .grids import GridHandle
from .planning import neighbourhood_name, weights_for


def _area(h: GridHandle, body) -> tuple[np.ndarray, tuple[float, float], bool]:
    """(cells of the area, reference point in km, True when the area reaches outside the work window)."""
    g = h.grid
    W, H = g.nx * g.c, g.ny * g.c
    if body.polygon:
        lon = np.array([q[0] for q in body.polygon])
        lat = np.array([q[1] for q in body.polygon])
        x, y = h.frame.xy(lon, lat)
        ring = np.column_stack([x, y])
        clipped = bool((x < 0).any() or (y < 0).any() or (x > W).any() or (y > H).any())
        return A.polygon_mask(g, ring), (float(x.mean()), float(y.mean())), clipped
    x, y = (float(v) for v in h.frame.xy(body.center[0], body.center[1]))
    r = body.radius_m / 1000
    clipped = x - r < 0 or y - r < 0 or x + r > W or y + r > H
    return A.circle_mask(g, x, y, r), (x, y), clipped


def _charger(h: GridHandle, i: int, choice: str) -> dict:
    ch = explain.charger_type(h.grid, i, h.params.charger_rule)
    if choice == "auto":
        return ch
    cur = choice.upper()
    return {**ch, "current": cur, "kw": ch["rule"][choice + "_kw"], "why": "user_choice"}


def _money(body, kw: float) -> tuple[dict, list[str]]:
    base = dict(config().get("finance") or {})
    given = body.finance.model_dump(exclude_none=True) if body.finance else {}
    inp = {**base, **given}
    notes = []
    if body.site != "buy":
        inp["land_tl_per_m2"] = None          # no land is bought: rented or already owned
    if body.site == "rent":
        notes.append("Kira bedeli: veri aranıyor (hesaba girmedi).")
    res = finance.evaluate(finance.FinanceInputs.from_dict(inp), kw)
    if body.site == "buy" and not res["land_included"]:
        notes.append("Arsa fiyatı: veri aranıyor (kurulum tutarında arsa yok).")
    return res, notes


def _budget(body, money: list[dict]) -> dict | None:
    if body.budget_max is None and body.budget_min is None:
        return None
    capex = [m["capex_tl"] for m in money]
    total = sum(capex) if capex and all(c is not None for c in capex) else None
    if total is not None and body.site == "buy" and not all(m["land_included"] for m in money):
        total = None
    within = None if total is None or body.budget_max is None else total <= body.budget_max
    return {"min_tl": body.budget_min, "max_tl": body.budget_max, "total_capex_tl": total, "within": within,
            "basis": "kurulum", "status": "ok" if total is not None else "veri aranıyor"}


NO_POLYGON = "Poligon yok: karenin merkezi gösteriliyor."
NONE_FITS = "Yakındaki poligonlar kurallara uymuyor: karenin merkezi gösteriliyor."


def _pin(h: GridHandle, sites, i: int, area, others, d_min: float, near_km: float):
    """(pin in km, cell of the pin, polygon or None, note). A polygon is taken only if its pin obeys the rules."""
    g = h.grid
    x, y = (float(v) for v in g.xy(i))
    found = snap.candidates(sites, x, y, near_km)
    for pin, site in found:
        j = g.at(*pin)
        if j >= 0 and area[j] and g.el[j] and g.mask[j] == 0 and A.spaced(pin, others, d_min):
            return pin, j, site.info, None
    return (x, y), i, None, NONE_FITS if found else NO_POLYGON


def advise(h: GridHandle, body, weights, sites=()) -> dict:
    g = h.grid
    cfg = config()
    opt = cfg["advise"]
    names = [cfg["criteria_meta"][k]["name"] for k in cfg["criteria"]]
    we, warn = weights_for(h, weights)
    sc = score(g.crit, we, g.el)
    d_min = body.d_min or cfg["d_min"]
    count = body.count or opt["count"]
    area, ref, clipped = _area(h, body)
    picks = A.pick(g, sc, area, count, d_min, body.alpha, h.params.cover_r)

    def place(i: int, pin, polygon, polygon_note) -> dict:
        lon, lat = h.frame.lonlat(*pin)
        mah, name = neighbourhood_name(h, i), cell_name(i, g.nx)
        return {"cell": int(i), "name": f"{mah} · {name}" if mah else name, "neighbourhood": mah,
                "lonlat": [round(float(lon), 6), round(float(lat), 6)], "score": round(float(sc[i]), 2),
                "distance_m": round(float(np.hypot(pin[0] - ref[0], pin[1] - ref[1])) * 1000),
                "polygon": polygon, "polygon_note": polygon_note}

    # snap in rank order; a pin must stay d_min away from the pins before it and the cells after it
    near_km = opt["snap_near_m"] / 1000
    pins = [tuple(float(v) for v in g.xy(i)) for i in picks]
    snapped = []
    for n, i in enumerate(picks):
        pin, j, polygon, why_not = _pin(h, sites, i, area, pins[:n] + pins[n + 1:], d_min, near_km)
        pins[n] = pin
        snapped.append((j, polygon, why_not))

    suggestions, money, money_notes = [], [], []
    for rank, i in enumerate(picks, 1):
        j, polygon, why_not = snapped[rank - 1]
        others = pins[:rank - 1] + pins[rank:]
        charger = _charger(h, i, body.type)
        res, notes = _money(body, body.kw or charger["kw"])
        money.append(res)
        money_notes = notes
        parts, _ = contrib(g.crit, we, i)
        suggestions.append({"rank": rank, **place(i, pins[rank - 1], polygon, why_not), "parts": parts, "charger": charger,
                            "why": A.top_parts(g.crit, we, i, names),
                            "rules": A.hard_rules(g, j, others, d_min, xy=pins[rank - 1]),
                            "money": res, "confidence": round(float(g.conf[i]), 3)})

    outside = A.better_outside(g, sc, area, picks, we, names, opt["better_margin"])
    if outside:
        i = outside["cell"]
        pin, j, polygon, why_not = _pin(h, sites, i, ~area, pins, d_min, near_km)
        outside = {**place(i, pin, polygon, why_not), "why": outside["why"], "gain": outside["gain"],
                   "rules": A.hard_rules(g, j, pins, d_min, xy=pin)}

    notes = list(money_notes)
    if not area.any():
        notes.append("Seçilen alan çalışma penceresinin dışında.")
    elif clipped:
        notes.append("Alanın bir kısmı çalışma penceresinin dışında; yalnız pencere içi arandı.")
    if area.any() and len(picks) < count:
        notes.append(f"Alanda en az {str(d_min).replace('.', ',')} km aralıkla {len(picks)} yer bulunabildi "
                     f"(istenen {count}).")
    return {"status": "ok", "grid_id": h.id, "weights": we.tolist(), "warnings": warn,
            "area": {"type": "polygon" if body.polygon else "circle", "cells": int(area.sum()),
                     "eligible_cells": int((area & (np.asarray(g.el) == 1)).sum()), "clipped": clipped},
            "requested": count, "d_min": d_min, "suggestions": suggestions, "better_outside": outside,
            "budget": _budget(body, money), "notes": notes, "note": " ".join(notes)}
