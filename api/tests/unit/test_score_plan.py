import numpy as np
import pytest

from sarjkarar.core.plan import bans_array, coverage_of, jaccard, make_plan, sim_xy, year_of
from sarjkarar.core.score import contrib, effective_weights, score, topsis


def test_contrib_parts_sum_to_total(fxg, fx):
    w = fx["weights"]
    for i in np.flatnonzero(fxg.el)[:300]:
        parts, total = contrib(fxg.crit, w, int(i))
        assert sum(parts) == total
        assert total == int(np.floor(sum(100 * w[k] * float(fxg.crit[k][i]) for k in range(7)) + 0.5))


def test_effective_weights():
    w, off = effective_weights([0.3, 0.2, 0.1, 0.1, 0.1, 0.1, 0.1], [True] * 7)
    assert off == [] and w.sum() == pytest.approx(1)
    w, off = effective_weights([0.3, 0.2, 0.1, 0.1, 0.1, 0.1, 0.1], [False, True, True, True, True, True, True])
    assert off == [0] and w[0] == 0 and w.sum() == pytest.approx(1)
    w, off = effective_weights([1, 0, 0, 0, 0, 0, 0], [False, True, True, True, True, True, True])
    assert w[0] == 0 and w.sum() == pytest.approx(1)


def test_dmin_bans_locks(fxg, fx):
    w = np.array(fx["weights"])
    sc = score(fxg.crit, w, fxg.el)
    p = make_plan(fxg, sc, 10, 1.0, 0.6)
    x, y = fxg.xy(np.array(p.picks))
    d = np.hypot(x[:, None] - x[None], y[:, None] - y[None]) + np.eye(len(x)) * 9
    assert d.min() >= 1.0 * 0.999 - 1e-9
    assert coverage_of(fxg, p.picks) == pytest.approx(p.coverage, rel=1e-12)
    bans = np.zeros(fxg.n, bool)
    bans[p.picks[0]] = True
    p2 = make_plan(fxg, sc, 10, 1.0, 0.6, bans=bans)
    assert p.picks[0] not in p2.picks
    lock = int(np.flatnonzero(fxg.el)[5])
    p3 = make_plan(fxg, sc, 10, 1.0, 0.6, locks=[lock])
    assert p3.picks[0] == lock
    steep = int(np.flatnonzero(fxg.mask == 3)[0])
    p4 = make_plan(fxg, sc, 10, 1.0, 0.6, locks=[steep], strict_slope=True)
    assert steep not in p4.picks and p4.refused_locks == [steep]
    p5 = make_plan(fxg, sc, 10, 1.0, 0.6, locks=[steep], strict_slope=False)   # the demo bypass (ONB-09 bug)
    assert p5.picks[0] == steep
    out = int(np.flatnonzero((fxg.mask != 0) & (fxg.mask != 3) & (fxg.inside == 1))[0])    # excluded area
    p6 = make_plan(fxg, sc, 10, 1.0, 0.6, locks=[out], strict_slope=True)
    assert out not in p6.picks and p6.refused_locks == [out]
    p7 = make_plan(fxg, sc, 10, 1.0, 0.6, locks=[lock, lock + 1], strict_slope=True)     # 100 m apart
    assert p7.picks[0] == lock and lock + 1 not in p7.picks and p7.refused_locks == [lock + 1]
    huge = make_plan(fxg, sc, 500, 3.0, 1.0)
    assert len(huge.picks) < 500         # runs out of open cells and stops
    assert make_plan(fxg, sc, 0, 1.0, 0.6).mean == 0.0


def test_helpers(fxg):
    assert year_of(0, 10) == 1 and year_of(9, 10) == 3 and year_of(5, 10, phased=False) == 1 and year_of(0, 0) == 1
    assert jaccard([1, 2], [2, 3]) == pytest.approx(1 / 3) and jaccard([], []) == 1.0
    assert sim_xy([[0, 0]], [[0.1, 0]]) == 1.0 and sim_xy([], [[0, 0]]) == 0.0
    assert bans_array(fxg, []) is None
    b = bans_array(fxg, [(0.05, 0.05), (99, 99)])
    assert b[0] and b.sum() == 1


def test_topsis_range(fxg, fx):
    t = topsis(fxg.crit, fx["weights"], fxg.el)
    assert np.allclose(t, np.array(fx["topsis"], np.float32), atol=1e-4)
    assert t[fxg.el == 1].min() >= 0 and t[fxg.el == 1].max() <= 100
