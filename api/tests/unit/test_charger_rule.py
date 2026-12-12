"""ONB-19 rule v2: verdict unchanged, plus the inputs, thresholds and which test failed."""
import numpy as np

from sarjkarar.core.explain import charger_type

RULE = {"road_km": 0.3, "traffic_min": 0.6, "dc_kw": 120, "ac_kw": 22}


class G:
    def __init__(self, road, traffic):
        self.road_d = np.array([[road], [9.0], [9.0], [9.0]])
        self.crit = np.array([[traffic]], np.float32)


def test_dc_when_near_main_road_and_busy():
    c = charger_type(G(0.2, 0.8), 0, RULE)
    assert (c["current"], c["kw"], c["why"]) == ("DC", 120, "main_road_traffic")
    assert c["checks"] == {"road_ok": True, "traffic_ok": True}
    assert c["inputs"] == {"road_km": 0.2, "traffic": 0.8}
    assert c["rule"] == {"road_km_max": 0.3, "traffic_min": 0.6, "dc_kw": 120, "ac_kw": 22}


def test_ac_and_the_failed_test_is_named():
    far = charger_type(G(0.9, 0.9), 0, RULE)
    assert far["current"] == "AC" and far["kw"] == 22 and far["why"] == "local_stop"
    assert far["checks"] == {"road_ok": False, "traffic_ok": True}
    quiet = charger_type(G(0.1, 0.3), 0, RULE)
    assert quiet["checks"] == {"road_ok": True, "traffic_ok": False}


def test_boundaries_are_inclusive_and_rule_is_configurable():
    assert charger_type(G(0.3, 0.6), 0, RULE)["current"] == "DC"
    assert charger_type(G(0.3, 0.6), 0, {**RULE, "traffic_min": 0.7})["current"] == "AC"
    assert charger_type(G(0.5, 0.6), 0, {**RULE, "road_km": 0.5, "dc_kw": 150})["kw"] == 150
    assert charger_type(G(0.5, 0.6), 0, {})["current"] == "AC"      # defaults when the rule is empty
