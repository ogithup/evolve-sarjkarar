"""Warning marks on the suggestion pins (draft 24 Dec 2026, "öneri iğnelerinde uyarı işaretleri"). Pure, no I/O.

Each suggestion gets a list of warnings built only from values the app already computes: the distance to the
nearest transformer (OSM), the score against the suitability threshold, the nearest public DC rival (EPDK) and
the nearest waiting place (OSM). Three levels:

  "r" (ciddi)  can block or make the installation expensive.
  "u" (bilinmiyor, 24 Dec) no transformer recorded on the map (OSM) within trafo_search_m. OSM misses many small
               distribution transformers, so this is "ask Başkent EDAŞ", not a verdict (config trafo_far_level;
               set it to "r" for the old ciddi mark).
  "o" (dikkat) possible, but something is weak: transformer between trafo_warn_m and trafo_search_m,
               score below min_score + edge_margin, a DC rival closer than rival_ok_m, no waiting place
               within wait_ok_m.

Money (payback) and robustness (Güven) warnings are added in the browser, because both are computed there or
only on demand. The limits come from config yer_sec; nothing here reorders the suggestions.
"""
from __future__ import annotations

LEVEL_ORDER = {"r": 0, "o": 1, "u": 2}


def suggestion_warnings(trafo_m: float | None, score: float, rival_m: float | None, wait_m: float | None,
                        lim: dict) -> list[dict]:
    """[{level, code, value}] most serious first. `None` distances mean "nothing found in the search radius"
    (no transformer / no rival / no waiting place)."""
    out: list[dict] = []
    if trafo_m is None or trafo_m > lim["trafo_search_m"]:
        out.append({"level": lim.get("trafo_far_level", "u"), "code": "grid_far", "value": trafo_m})
    elif trafo_m > lim["trafo_warn_m"]:
        out.append({"level": "o", "code": "grid_mid", "value": trafo_m})
    if lim["min_score"] <= score < lim["min_score"] + lim["edge_margin"]:
        out.append({"level": "o", "code": "edge", "value": round(float(score), 1)})
    if rival_m is not None and rival_m < lim["rival_ok_m"]:
        out.append({"level": "o", "code": "rival_near", "value": rival_m})
    if wait_m is None or wait_m > lim["wait_ok_m"]:
        out.append({"level": "o", "code": "wait_far", "value": wait_m})
    out.sort(key=lambda w: LEVEL_ORDER[w["level"]])
    return out


def worst(warnings: list[dict]) -> str | None:
    """'r', 'o' or None (no warning); 'u' (unknown) is not a mark."""
    return min((w["level"] for w in warnings if w["level"] != "u"), key=LEVEL_ORDER.__getitem__, default=None)
