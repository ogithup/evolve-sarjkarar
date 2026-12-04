"""Section 9.1 step 1: the core on the demo's own crit/el/demand must reproduce the demo exactly."""
import numpy as np
import pytest

from sarjkarar.core.ahp import group, kendall_w
from sarjkarar.core.plan import make_plan
from sarjkarar.core.score import score, topsis
from tests.conftest import FxGrid, load_fixture

FIXTURES = ["cankaya_w1_100m.json", "cankaya_w1_250m.json", "kecioren_w1_100m.json"]


@pytest.mark.parametrize("name", FIXTURES)
def test_score_and_plan_exact(name):
    f = load_fixture(name)
    g = FxGrid(f)
    w = np.array(f["weights"])
    sc = score(g.crit, w, g.el)
    assert np.array_equal(sc, np.array(f["score"], sc.dtype))
    pl = f["plan"]
    p = make_plan(g, sc, pl["k"], pl["dmin"], pl["alpha"])
    assert p.picks == pl["picks"]
    assert p.coverage == pytest.approx(pl["coverage"], abs=1e-12)
    assert p.mean == pytest.approx(pl["mean"], abs=1e-9)
    assert s_top5(g, sc, pl) == f["top5"]
    s = make_plan(g, sc, pl["k"], pl["dmin"], 1.0)   # demo "simple" = score only
    assert s.picks == f["simple"]["picks"]
    assert s.coverage == pytest.approx(f["simple"]["coverage"], abs=1e-12)


def test_cankaya_golden_values(fx):
    assert fx["nIn"] == 3202 and fx["nEl"] == 2018
    assert fx["plan"]["picks"] == [293, 1446, 2902, 2149, 2762, 1329, 2916, 328, 811, 2032]
    assert round(fx["plan"]["coverage"], 4) == 0.4378
    g = FxGrid(fx)
    assert int(g.el.sum()) == 2018 and int(g.inside.sum()) == 3202


def test_group_cr_and_kendall(fx):
    w, cr = group(fx["pairs"])
    assert np.allclose(w, fx["weights"], atol=1e-15)
    assert cr == pytest.approx(fx["cr"], abs=1e-15)
    assert round(cr, 4) == 0.0087
    assert kendall_w(fx["expert_w"]) == pytest.approx(fx["kendall_w"], abs=1e-12)


def test_topsis_exact(fx):
    g = FxGrid(fx)
    t = topsis(g.crit, fx["weights"], g.el)
    ref = np.array(fx["topsis"], np.float64)
    m = g.el == 1
    assert np.allclose(np.asarray(t, np.float64)[m], ref[m], atol=1e-6)


def s_top5(g, sc, pl):
    return make_plan(g, sc, 5, pl["dmin"], 1.0).picks
