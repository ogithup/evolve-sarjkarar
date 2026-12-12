"""MILP selection against the greedy one (#20). No database."""
import numpy as np
import pytest

from sarjkarar.core.plan import make_plan
from sarjkarar.core.select_milp import objective, select, select_milp
from tests.unit.test_properties import RandomGrid, spaced


def line(scores):
    """One row of 100 m cells with the given scores."""
    g = RandomGrid(len(scores), 1, 0, 0.0)
    return g, np.array(scores, np.float32)


def test_milp_beats_greedy_when_the_best_cell_blocks_two_good_ones():
    g, sc = line([60, 0, 0, 90, 0, 0, 60])
    greedy = make_plan(g, sc, 2, 0.4, 1.0)
    milp = select_milp(g, sc, 2, 0.4, 1.0)
    assert greedy.picks[0] == 3 and sorted(milp.picks) == [0, 6]
    assert milp.status == "optimal" and objective(g, sc, milp.picks, 1.0) > objective(g, sc, greedy.picks, 1.0)


@pytest.mark.parametrize("alpha", [0.0, 0.6, 1.0])
def test_milp_is_never_worse_than_greedy_and_keeps_the_rules(alpha):
    for seed in range(4):
        g = RandomGrid(10, 8, seed, 0.3)
        sc = (100 * g.crit[0]).astype(np.float32)
        sc[g.el == 0] = -1
        greedy = make_plan(g, sc, 5, 0.3, alpha)
        milp = select_milp(g, sc, 5, 0.3, alpha)
        assert objective(g, sc, milp.picks, alpha) >= objective(g, sc, greedy.picks, alpha) - 1e-9
        assert spaced(g, milp.picks, 0.3) and all(g.el[i] for i in milp.picks) and len(milp.picks) <= 5


def test_locks_and_bans_hold():
    g, sc = line([60, 0, 0, 90, 0, 0, 60])
    res = select_milp(g, sc, 2, 0.4, 1.0, locks=[3], strict_slope=True)
    assert 3 in res.picks and spaced(g, res.picks, 0.4)
    bans = np.zeros(g.n, bool)
    bans[0] = True
    assert 0 not in select_milp(g, sc, 2, 0.4, 1.0, bans=bans).picks
    g.el[5], g.mask[5] = 0, 3
    refused = select_milp(g, sc, 2, 0.4, 1.0, locks=[5], strict_slope=True)
    assert refused.refused_locks == [5] and 5 not in refused.picks


def test_nothing_left_to_choose():
    g, sc = line([60, 0, 90])
    assert select_milp(g, sc, 1, 0.4, 1.0, locks=[0]).picks == [0]
    g.el[:] = 0
    assert select_milp(g, sc, 2, 0.4, 1.0).picks == []


def test_greedy_is_the_floor_when_the_solver_gives_nothing(monkeypatch):
    g, sc = line([60, 0, 0, 90, 0, 0, 60])
    monkeypatch.setattr("pulp.LpProblem.solve", lambda self, solver=None: 0)
    res = select_milp(g, sc, 2, 0.4, 1.0)
    assert res.status == "greedy_fallback" and res.picks == make_plan(g, sc, 2, 0.4, 1.0).picks


def test_switch():
    g, sc = line([60, 0, 0, 90, 0, 0, 60])
    kw = dict(k=2, d_min=0.4, alpha=1.0)
    assert select("greedy", g, sc, **kw).status is None
    assert select("milp", g, sc, **kw).status == "optimal"
    with pytest.raises(ValueError):
        select("magic", g, sc, **kw)
