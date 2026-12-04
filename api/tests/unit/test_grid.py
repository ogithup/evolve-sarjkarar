"""Grid build on a small hand-made window: masks, criteria range, ONFR-07, switches, offset, field masks."""
import numpy as np
import pytest

from sarjkarar.core import geom
from sarjkarar.core.grid import build_base, build_grid, dims, road_dist
from sarjkarar.core.params import CoreParams, PlanParams
from tests.conftest import synthetic_window

LAYERS = ["roads", "poi", "trafo", "stations", "pop"]


def test_basic_grid(swin):
    g = build_grid(swin, 100)
    c, nx, ny = dims(swin.W, swin.H, 100)
    assert (g.nx, g.ny, g.n) == (nx, ny, nx * ny) and g.c == pytest.approx(0.1)
    assert g.n_in == int(g.inside.sum()) > 0
    assert set(np.unique(g.mask)) >= {0, 1, 2, 5}
    assert 3 in set(np.unique(g.mask))                     # slope (centre test)
    assert g.n_el == int(((g.inside == 1) & (g.mask == 0)).sum())
    ins = g.inside == 1
    for k in range(7):
        v = g.crit[k][ins]
        assert v.min() >= 0 and v.max() <= 1 + 1e-6
    assert g.demand.sum() == pytest.approx(1, abs=1e-4)
    assert g.gmax > 0 and g.gain0[g.el == 1].max() == pytest.approx(g.gmax, rel=1e-6)
    assert g.warnings == [] and all(g.available)
    i = int(np.flatnonzero(g.el)[0])
    assert g.at(*g.xy(i)) == i and g.at(-1, 0) == -1 and g.at(0, 99) == -1


def test_cell_sizes(swin):
    for m in (50, 250):
        g = build_grid(swin, m)
        assert g.cell_m == m and g.n_el > 0


@pytest.mark.parametrize("layer", LAYERS)
def test_missing_layer_does_not_crash(layer):
    """ONFR-07: remove each layer in turn; criterion is switched off with a warning, no exception."""
    g = build_grid(synthetic_window(missing=(layer,)), 100)
    assert layer in g.warnings or layer == "pop"
    if layer != "pop":
        k = g.available.index(False)
        assert not g.crit[k].any()


def test_all_missing():
    g = build_grid(synthetic_window(missing=tuple(LAYERS)), 100)
    assert not any(g.available[k] for k in (0, 2, 3, 4, 5))


def test_fuzzy_and_near_dc_and_ac():
    w = synthetic_window()
    g0 = build_grid(w, 100)
    p = CoreParams(distance_fn="fuzzy", mask_near_dc_km=1.0, rival_ac_share=0.5)
    g = build_grid(w, 100, p=p)
    assert (g.mask == 6).any() and g.n_el < g0.n_el           # kind 6 = within 1 km of a public DC
    assert not np.allclose(g.crit[5], g0.crit[5])
    pf = CoreParams(distance_fn="fuzzy", fuzzy={"trafik": (0.5, 0.5)})
    build_grid(w, 100, p=pf)                                  # degenerate a == b branch


def test_offset_and_field_masks(swin):
    g = build_grid(swin, 100, offset=(0.05, 0.05))
    assert g.offset == (0.05, 0.05)
    i = int(np.flatnonzero(g.el)[10])
    x, y = g.xy(i)
    assert g.at(x, y) == i
    g2 = build_grid(swin, 100, field_masks=[(float(x), float(y)), (-5, -5)], offset=(0.05, 0.05))
    assert g2.mask[i] == 4 and g2.el[i] == 0


def test_explicit_stations_and_empty(swin):
    b = build_base(swin, 100)
    g = build_grid(swin, 100, base=b, stations=np.array([[1.0, 1.0, 50]]))
    assert len(g.stations) == 1
    g = build_grid(swin, 100, base=b, stations=np.zeros((0, 3)))
    assert "stations" in g.warnings and not g.available[5]


def test_road_dist_shape(swin):
    xs, ys = np.array([0.5, 1.6, 3.1]), np.array([1.3, 0.1, 2.5])
    d = road_dist(swin, xs, ys)
    assert d.shape == (4, 3) and d[0, 0] < 0.2


def test_params_from_config():
    cfg = {"MC": {"runs": 10, "seed": 1}, "fuzzy": {"trafik": [0.1, 1.0]}, "mask_priority": {"1": 3},
           "charger_rule": None, "window_km": [6.4, 5.2]}
    p = CoreParams.from_config(cfg)
    assert p.mc_runs == 10 and p.fuzzy["trafik"] == (0.1, 1.0) and p.mask_priority == {1: 3}
    assert p.charger_rule["dc_kw"] == 120
    assert PlanParams().k == 10


def test_geom_helpers():
    d = geom.disk(0.6, 0.1)
    assert len(d) > 100 and (np.hypot(d[:, 0], d[:, 1]) <= 6 + 1e-9).all()
    idx = geom.disk_indices(0, 10, 10, geom.disk(0.2, 0.1))
    assert idx.min() >= 0 and 0 in idx
    sq = [np.array([[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]])]
    assert geom.in_rings(0.5, 0.5, sq) and not geom.in_rings(1.5, 0.5, sq)
    cells = geom.fill_rings(sq, 20, 20, 0.1)
    assert len(cells) == 100
    nd = geom.nearest_dist(np.array([0.0]), np.array([0.0]), np.array([[3.0, 4.0]]))
    assert nd[0] == pytest.approx(5)
    assert geom.nearest_dist(np.array([0.0]), np.array([0.0]), None)[0] == 9.0
    assert geom.cell_at(0.15, 0.05, 10, 10, 0.1) == 1 and geom.cell_at(-1, 0, 10, 10, 0.1) == -1
    x, y = geom.cell_xy(11, 10, 0.1)
    assert (x, y) == pytest.approx((0.15, 0.15))
    assert isinstance(geom.cell_name(11, 10), str)
