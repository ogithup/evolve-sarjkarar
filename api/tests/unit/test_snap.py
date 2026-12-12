"""Snapping recommendations to polygons (#19), through the whole /advise answer. No database."""
import numpy as np
from shapely.geometry import Point, box

from sarjkarar.core.grid import build_grid
from sarjkarar.core.params import CoreParams
from sarjkarar.core.snap import Site, candidates, pin_in
from sarjkarar.schemas import AdviseIn
from sarjkarar.services import advising, planning
from sarjkarar.services.frames import Frame
from sarjkarar.services.grids import GridHandle, GridKey


def test_pin_and_candidate_order():
    lot = box(1.0, 1.0, 1.2, 1.2)
    assert pin_in(lot, 1.1, 1.1) == (1.1, 1.1)
    x, y = pin_in(lot, 1.3, 1.1)
    assert lot.covers(Point(x, y)) and np.isclose(x, 1.195) and np.isclose(y, 1.1)
    sites = [Site(box(1.0, 1.0, 1.2, 1.2), "parcel", 900), Site(box(1.0, 1.0, 1.2, 1.2), "parking", 100),
             Site(box(1.0, 1.0, 1.2, 1.2), "parking", 500), Site(box(1.25, 1.0, 1.3, 1.2), "parking", 9999),
             Site(box(5, 5, 6, 6), "parking", 1), Site(box(1.0, 1.0, 1.2, 1.2), "depo", 1)]
    got = [(s.kind, s.area_m2) for _, s in candidates(sites, 1.1, 1.1, near_km=0.2)]
    assert got == [("parking", 500), ("parking", 100), ("parcel", 900), ("depo", 1), ("parking", 9999)]


def handle(swin):
    key = GridKey(district=0, lon=32.8, lat=39.9, frame="demo_local")
    return GridHandle(key=key, grid=build_grid(swin, 100), win=swin, frame=Frame("demo_local", 32.8, 39.9, swin.W, swin.H),
                      params=CoreParams(), sites_xy=[])


def ask(h, sites=(), **kw):
    lon, lat = h.frame.lonlat(1.6, 1.3)
    body = AdviseIn(grid_id=h.id, center=[float(lon), float(lat)], radius_m=700, count=2, d_min=0.3, **kw)
    return advising.advise(h, body, [0.28, 0.22, 0.16, 0.12, 0.07, 0.10, 0.05], sites)


def lot(h, cell, dx=0.0, kind="parking", ident=1):
    x, y = (float(v) for v in h.grid.xy(cell))
    geom = box(x + dx - 0.03, y - 0.03, x + dx + 0.03, y + 0.03)
    return Site(geom, kind, 3600.0, info={"id": ident, "kind": kind})


def test_without_polygons_the_cell_centre_is_the_pin(swin):
    h = handle(swin)
    r = ask(h)
    assert len(r["suggestions"]) == 2
    for q in r["suggestions"]:
        lon, lat = h.lonlat(q["cell"])
        assert q["lonlat"] == [round(lon, 6), round(lat, 6)]
        assert q["polygon"] is None and q["polygon_note"] == advising.NO_POLYGON
        assert [x["ok"] for x in q["rules"]] == [True, True, True]


def test_the_pin_moves_into_a_nearby_polygon(swin):
    h = handle(swin)
    first = ask(h)["suggestions"][0]
    r = ask(h, [lot(h, first["cell"], dx=0.1)])
    q = r["suggestions"][0]
    assert q["polygon"] == {"id": 1, "kind": "parking"} and q["polygon_note"] is None
    assert q["lonlat"] != first["lonlat"] and all(x["ok"] for x in q["rules"])
    assert r["suggestions"][1]["polygon"] is None


def test_a_polygon_that_breaks_a_rule_is_not_taken(swin):
    h = handle(swin)
    base = ask(h)["suggestions"]
    # a lot on top of the second recommendation, offered to the first one: too close to it
    a, b = (np.array(h.grid.xy(q["cell"]), float) for q in base)
    near_other = Site(box(b[0] - 0.02, b[1] - 0.02, b[0] + 0.02, b[1] + 0.02), "parking", 1.0, info={"id": 9})
    found = candidates([near_other], a[0], a[1], near_km=5)
    assert found
    pin, _, polygon, note = advising._pin(h, [near_other], base[0]["cell"], np.ones(h.grid.n, bool), [tuple(b)], 0.3, 5)
    assert polygon is None and note == advising.NONE_FITS and pin == (a[0], a[1])


def test_better_place_outside_also_has_pin_polygon_and_rules(swin):
    h = handle(swin)
    lon, lat = h.frame.lonlat(9.0, 9.0)          # nothing of the area is inside the window
    body = AdviseIn(grid_id=h.id, center=[float(lon), float(lat)], radius_m=200)
    out = advising.advise(h, body, [1 / 7] * 7, [])["better_outside"]
    assert out["polygon"] is None and out["polygon_note"] == advising.NO_POLYGON
    assert out["lonlat"] and [x["key"] for x in out["rules"]] == ["slope", "excluded", "spacing"]


def test_pareto_sweep_and_lock_reasons(swin):
    h = handle(swin)
    w = [0.28, 0.22, 0.16, 0.12, 0.07, 0.10, 0.05]
    r = planning.pareto(h, w, 4, 0.5, step=0.25)
    assert [q["alpha"] for q in r["points"]] == [0.0, 0.25, 0.5, 0.75, 1.0] and r["selection"] == "greedy"
    assert any(q["efficient"] for q in r["points"])
    best_cov = max(q["coverage"] for q in r["points"])
    assert any(q["coverage"] == best_cov and q["efficient"] for q in r["points"])
    for q in r["points"]:
        same = planning.preview(h, w, 4, 0.5, q["alpha"])
        assert (same["coverage"], same["mean_score"]) == (q["coverage"], q["mean_score"])
    assert [q["alpha"] for q in planning.pareto(h, w, 2, 0.5, step=0.3)["points"]] == [0.0, 0.3, 0.6, 0.9, 1.0]

    g = h.grid
    steep = int(np.flatnonzero((g.mask == 3) & (g.inside == 1))[0])
    water = int(np.flatnonzero((g.mask == 1) & (g.inside == 1))[0])
    a = int(np.flatnonzero(g.el)[0])
    lonlats = [list(h.lonlat(i)) for i in (a, a + 1, steep, water)]
    r = planning.preview(h, w, 4, 0.5, 0.6, locks=lonlats)
    assert r["refused_locks"] == [a + 1, steep, water]
    assert {"lock_too_close_refused", "lock_on_slope_refused", "lock_on_excluded_refused"} <= set(r["warnings"])
    milp = planning.preview(h, w, 4, 0.5, 0.6, method="milp")
    assert milp["selection"] == "milp" and milp["solver"]["status"] in ("optimal", "feasible", "greedy_fallback")
