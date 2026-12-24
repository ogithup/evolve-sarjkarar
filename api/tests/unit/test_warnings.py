"""Pin warning marks (draft 24 Dec): levels and limits."""
from sarjkarar.core.warnings import suggestion_warnings, worst

LIM = {"trafo_search_m": 2000, "trafo_warn_m": 1000, "min_score": 40, "edge_margin": 5, "rival_ok_m": 500, "wait_ok_m": 300}


def codes(ws):
    return [(w["level"], w["code"]) for w in ws]


def test_clean_site_has_no_warning():
    ws = suggestion_warnings(400, 70, 900, 120, LIM)
    assert ws == [] and worst(ws) is None


def test_transformer_levels():
    assert codes(suggestion_warnings(None, 70, None, 100, LIM)) == [("u", "grid_far")]
    assert codes(suggestion_warnings(3021, 70, None, 100, {**LIM, "trafo_far_level": "r"})) == [("r", "grid_far")]
    assert worst(suggestion_warnings(3021, 70, None, 100, LIM)) is None            # "bilinmiyor" is not a mark
    assert codes(suggestion_warnings(2000, 70, None, 100, LIM)) == [("o", "grid_mid")]
    assert codes(suggestion_warnings(1000, 70, None, 100, LIM)) == []


def test_edge_score_rival_and_wait_are_dikkat():
    ws = suggestion_warnings(3021, 44, 300, None, LIM)
    assert codes(ws) == [("o", "edge"), ("o", "rival_near"), ("o", "wait_far"), ("u", "grid_far")]
    assert worst(ws) == "o" and ws[0]["value"] == 44
    assert codes(suggestion_warnings(500, 45, 500, 300, LIM)) == []      # limits themselves pass
    assert codes(suggestion_warnings(500, 39, 900, 301, LIM)) == [("o", "wait_far")]   # below the threshold is not "edge"


def test_limits_come_from_the_argument():
    assert codes(suggestion_warnings(1500, 70, None, 100, {**LIM, "trafo_warn_m": 1600})) == []
