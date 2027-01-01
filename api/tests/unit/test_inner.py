"""Çevre unsurlarının kriter içi puanı (config criteria_inner): boş katman eski değeri verir, dolu katman değeri oynatır."""
from types import SimpleNamespace

import numpy as np
import yaml
from pathlib import Path

from sarjkarar.core import inner as IN

INNER = yaml.safe_load((Path(__file__).resolve().parents[3] / "config" / "defaults.yaml").read_text(encoding="utf-8"))["criteria_inner"]
Z2 = np.zeros((0, 2))


def win(**kw):
    base = dict(bus=Z2, metro=Z2, power=[], kgm=np.zeros((0, 3)), road_lanes=[], roads=[], unreg=np.zeros((0, 3)), landuse=[])
    base.update(kw)
    return SimpleNamespace(**base)


XS, YS = np.array([0.0, 2.0]), np.array([0.0, 0.0])


def test_empty_layers_keep_the_road_class_value():
    road = np.array([0.4, 0.8])
    val, parts = IN.traffic(win(), XS, YS, road, INNER)
    assert np.allclose(val, road)
    assert np.isnan(parts["trafik.kgm"]).all() and np.isnan(parts["trafik.transit"]).all()


def test_bus_stop_next_door_raises_traffic():
    road = np.array([0.4, 0.4])
    val, parts = IN.traffic(win(bus=np.array([[0.05, 0.0]])), XS, YS, road, INNER)
    assert val[0] > 0.4 > val[1]          # next to a stop: up; far from every stop: down (the layer exists, the stop is not near)
    assert parts["trafik.transit"][0] > 0.9


def test_kgm_count_point_within_radius_only():
    w = win(kgm=np.array([[0.1, 0.0, 11000.0]]))
    kg = IN.kgm_value(w, XS, YS, INNER)
    assert np.isclose(kg[0], 0.5) and np.isnan(kg[1])
    big = IN.kgm_value(win(kgm=np.array([[0.0, 0.0, 99000.0]])), XS, YS, INNER)
    assert big[0] == 1.0


def test_without_kgm_the_road_class_takes_its_share():
    road = np.array([0.5, 0.5])
    with_k, _ = IN.traffic(win(kgm=np.array([[0.0, 0.0, 22000.0]])), XS, YS, road, INNER)
    assert with_k[0] > 0.5 and np.isclose(with_k[1], 0.5)


def test_lane_value_unlabelled_is_nan_and_top_key_covers_more():
    v = IN.lane_value(np.array([0, 1, 2, 4, 6]), {1: 0.25, 2: 0.5, 3: 0.75, 4: 1.0})
    assert np.isnan(v[0]) and list(v[1:]) == [0.25, 0.5, 1.0, 1.0]


def test_main_road_lanes_follow_the_nearest_labelled_road():
    roads = [(3, True, np.array([[-1.0, 0.0], [1.0, 0.0]])), (3, True, np.array([[-1.0, 5.0], [1.0, 5.0]]))]
    w = win(roads=roads, road_lanes=[2, 0])
    lanes = IN.main_road_lanes(w, np.array([0.0, 0.0]), np.array([0.2, 4.8]))
    assert list(lanes) == [2, 0]
    dist_val = np.array([0.9, 0.9])
    val, parts = IN.main_road(w, np.array([0.0, 0.0]), np.array([0.2, 4.8]), dist_val, INNER)
    assert np.isclose(val[1], 0.9)                                            # unlabelled: distance alone
    assert np.isclose(val[0], 0.8 * 0.9 + 0.2 * 0.5)


def test_power_line_only_counts_when_the_window_has_one():
    trafo = np.array([0.6, 0.6])
    val, _ = IN.electricity(win(), XS, YS, trafo, lambda: None, INNER)
    assert np.allclose(val, trafo)
    line = np.array([1.0, 0.0])
    val, parts = IN.electricity(win(power=[(154.0, np.array([[0, 0], [0, 1]]))]), XS, YS, trafo, lambda: line, INNER)
    assert val[0] > val[1] and np.isclose(val[0], 0.7 * 0.6 + 0.3 * 1.0)


def test_polyline_dist():
    d = IN.polyline_dist(np.array([0.0, 3.0]), np.array([1.0, 0.0]), [np.array([[0.0, 0.0], [2.0, 0.0]])])
    assert np.allclose(d, [1.0, 1.0])
