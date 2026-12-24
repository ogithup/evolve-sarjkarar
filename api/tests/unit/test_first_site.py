"""Güven ve onay: how often each suggestion comes out first in the trust runs (win rate)."""
import numpy as np

from sarjkarar.core import trust as T


def test_largest_remainder_adds_up_to_100():
    assert T.largest_remainder([1 / 3, 1 / 3, 1 / 3]) == [34, 33, 33]
    assert sum(T.largest_remainder([0.575, 0.275, 0.15])) == 100
    assert T.largest_remainder([0.0, 0.0]) == [0, 0]
    assert T.largest_remainder([1.0, 0.0, 0.0]) == [100, 0, 0]


def test_winner_by_score_ignores_dropped_suggestions():
    sc = np.array([50.0, 70.0, 60.0])
    assert T.winner_by_score(np.array([True, False, True]), sc) == 2
    assert T.winner_by_score(np.array([True, True, True]), sc) == 1
    assert T.winner_by_score(np.array([False, False, False]), sc) == -1
    assert T.winner_by_score(np.array([True, True]), np.array([60.0, 60.0])) == 0     # tie: smaller number


def test_rates_sum_to_100_and_highest_percent_is_first():
    winners = [2, 2, 0, 2, 1, 2, -1, 0]
    scores = np.tile([40.0, 50.0, 60.0], (len(winners), 1))
    f = T.first_rates(winners, scores, 3, 10)
    assert f["runs"] == 7 and sum(s["percent"] for s in f["sites"]) == 100
    assert f["order"] == [3, 1, 2] and f["sites"][2]["percent"] == max(s["percent"] for s in f["sites"])
    assert f["sites"][2]["win_rate"] == round(4 / 7, 3)


def test_percent_never_ranks_against_the_order():
    # three equal win counts: the extra whole percents go in the order of the list, so the first one has the most
    f = T.first_rates([0, 1, 2], np.array([[50.0, 60.0, 55.0]] * 3), 3, 10)
    by = {s["rank"]: s["percent"] for s in f["sites"]}
    assert f["order"] == [2, 3, 1] and by == {2: 34, 3: 33, 1: 33}
    rng = np.random.default_rng(3)
    for _ in range(200):
        n = int(rng.integers(2, 7))
        w = [int(x) for x in rng.integers(-1, n, 101)]
        g = T.first_rates(w, rng.uniform(30, 70, (101, n)), n, 10)
        pc = [g["sites"][r - 1]["percent"] for r in g["order"]]
        assert sum(pc) == 100 and pc == sorted(pc, reverse=True) or g["runs"] == 0


def test_a_suggestion_that_always_drops_out_gets_zero():
    f = T.first_rates([0, 1, 0, 1], np.zeros((4, 3)), 3, 10)
    assert f["sites"][2]["percent"] == 0 and f["order"][-1] == 3


def test_ties_go_to_the_higher_mean_score_then_the_smaller_number():
    scores = np.array([[50.0, 60.0], [50.0, 60.0]])
    assert T.first_rates([0, 1], scores, 2, 10)["order"] == [2, 1]
    assert T.first_rates([0, 1], np.full((2, 2), 55.0), 2, 10)["order"] == [1, 2]


def test_close_margin_uses_the_whole_percent_gap():
    s = np.zeros((10, 2))
    assert T.first_rates([0] * 5 + [1] * 5, s, 2, 10)["close"] is True
    assert T.first_rates([0] * 7 + [1] * 3, s, 2, 10)["close"] is False       # 70 / 30
    assert T.first_rates([0] * 6 + [1] * 4, s, 2, 10)["close"] is False


def test_no_run_with_a_winner_gives_no_percent():
    f = T.first_rates([-1, -1], np.zeros((2, 2)), 2, 10)
    assert f["runs"] == 0 and [s["percent"] for s in f["sites"]] == [0, 0] and f["close"] is False


def test_money_factors_are_shared_except_the_sessions():
    f = T.money_factors(0.2, 4, np.random.default_rng(5))
    assert all(0.8 <= f[k] <= 1.2 for k in ("tariff", "energy", "capex")) and len(f["sessions"]) == 4
    assert ((f["sessions"] >= 0.8) & (f["sessions"] <= 1.2)).all()
    g = T.money_factors(0.2, 4, np.random.default_rng(5))
    assert f["tariff"] == g["tariff"] and (f["sessions"] == g["sessions"]).all()
