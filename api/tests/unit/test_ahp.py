import numpy as np
import pytest

from sarjkarar.core import ahp as A

EXP_W = [[0.36, 0.14, 0.10, 0.18, 0.05, 0.12, 0.05], [0.12, 0.34, 0.24, 0.07, 0.07, 0.06, 0.10],
         [0.22, 0.16, 0.10, 0.10, 0.16, 0.08, 0.18]]


def test_synthetic_experts_and_group(fx):
    pairs = [A.pairs_from_w(w) for w in EXP_W]
    assert pairs == fx["pairs"]
    w, cr = A.group(pairs)
    assert list(w) == fx["weights"]                 # exact
    assert cr == fx["cr"]
    assert round(cr, 4) == 0.0087                   # PDF golden value
    ws = [A.ahp(A.matrix(p))[0] for p in pairs]
    assert [A.ahp(A.matrix(p))[1] for p in pairs] == fx["expert_cr"]
    assert A.kendall_w(ws) == fx["kendall_w"]
    assert np.allclose(np.array(fx["expert_w"]), np.array(ws), atol=0, rtol=0)


def test_eigen_close_to_geomean():
    for w in EXP_W:
        pv = A.pairs_from_w(w)
        g, crg = A.ahp(A.matrix(pv), "geomean")
        e, cre = A.ahp(A.matrix(pv), "eigen")
        assert np.abs(g - e).max() < 0.01
        assert abs(crg - cre) < 0.02


def test_matrix_reciprocal_and_scale():
    pv = [0] * 21
    pv[0] = -4   # trafik 9x nufus
    pv[1] = 2    # market 5x trafik
    M = A.matrix(pv)
    assert M[0, 1] == 9 and M[1, 0] == pytest.approx(1 / 9)
    assert M[0, 2] == pytest.approx(1 / 5) and M[2, 0] == 5
    assert np.allclose(M * M.T, 1)


def test_consistent_identity():
    w, cr = A.ahp(A.matrix([0] * 21))
    assert np.allclose(w, 1 / 7) and cr == 0.0


def test_worst_pair_and_ranges_disagreement(fxg):
    pv = [0] * 21
    pv[0], pv[1], pv[6] = -4, 4, -4        # 0 >> 1, 2 >> 0, 1 >> 2: a cycle
    q = A.worst_pair(pv)
    assert 0 <= q < 21
    assert A.worst_pair([0] * 21) == 0
    r = A.ranges(EXP_W)
    assert r[0] == (0.12, 0.36)
    d = A.disagreement(fxg.crit, EXP_W, fxg.el)
    assert d.max() == pytest.approx(1.0) and d[fxg.el == 0].max() == 0
    assert A.disagreement(fxg.crit, [EXP_W[0], EXP_W[0]], fxg.el).max() == 0
    assert A.kendall_w([EXP_W[0]]) == 1.0
    assert A.kendall_w([EXP_W[0], EXP_W[0]]) == pytest.approx(1.0)
