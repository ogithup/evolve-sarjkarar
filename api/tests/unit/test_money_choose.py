"""money.choose: which suggestion to build from the money values saved for each one (24 Dec)."""
from sarjkarar.services.money import choose


def it(rank, y, npv=0.0, score=50, net=1.0):
    return {"rank": rank, "score": score, "result": {"payback_years": y, "npv_tl": npv, "net_year_tl": net}}


def test_shortest_payback_wins_and_is_final_when_all_saved():
    c = choose([it(1, 9.0), it(2, 6.5), it(3, 8.0)], {1, 2, 3}, {"tie_years": 0.5})
    assert c["rank"] == 2 and c["final"] and c["ranking"] == [2, 3, 1] and c["runner_up"]["rank"] == 3 and not c["tie"]


def test_close_paybacks_go_to_npv_then_score():
    c = choose([it(1, 6.0, npv=100), it(2, 6.3, npv=500), it(3, 6.4, npv=500, score=70)], {1, 2, 3}, {"tie_years": 0.5})
    assert c["ranking"][:3] == [3, 2, 1] and c["tie"]


def test_missing_and_never_paying():
    c = choose([it(1, None, net=-5), it(2, 7.0), it(3, None, net=None)], {1, 2, 3}, {"tie_years": 0.5})
    assert c["rank"] == 2 and not c["final"] and c["missing"] == [3] and c["never"] == [1] and c["ranking"] == [2, 1]
    c = choose([it(1, 7.0), it(2, 5.0)], {1}, {"tie_years": 0.5})
    assert c["rank"] == 1 and c["missing"] == [2] and not c["final"]
    assert choose([it(1, 7.0)], set(), None)["rank"] is None
