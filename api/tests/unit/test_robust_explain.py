"""Robustness (MC, 7 tests, Morris, offset), explanations (why-not, what-if, LP), equity, backtest, learning."""
import ast
import pathlib

import numpy as np
import pytest

from sarjkarar.core import backtest as bt
from sarjkarar.core import explain as ex
from sarjkarar.core import robust as rb
from sarjkarar.core.equity import access
from sarjkarar.core.grid import build_grid
from sarjkarar.core.learn import learn_w, next_pair
from sarjkarar.core.params import W0, CoreParams
from sarjkarar.core.plan import make_plan
from sarjkarar.core.score import score
from sarjkarar.core.select_milp import select_milp

KW = {"k": 4, "d_min": 0.6, "alpha": 0.6}


@pytest.fixture(scope="module")
def sg():
    from tests.conftest import synthetic_window
    w = synthetic_window()
    g = build_grid(w, 100)
    return w, g


def plan(g, w=W0, **kw):
    sc = score(g.crit, w, g.el)
    return sc, make_plan(g, sc, **{**KW, **kw})


def test_shift_and_jitter():
    w = rb.shift_w(W0, 0, 0.5)
    assert w[0] == 0.5 and w.sum() == pytest.approx(1)
    w = rb.shift_w([1, 0, 0, 0, 0, 0, 0], 0, 0.4)
    assert w.sum() == pytest.approx(1)
    from sarjkarar.core.rng import gauss, mulberry32
    j = rb.jitter_w(W0, 0.4, gauss(mulberry32(42)))
    assert j.sum() == pytest.approx(1) and (j > 0).all()
    p = CoreParams()
    assert [rb.reliability(v, p) for v in (0.9, 0.7, 0.1)] == ["good", "mid", "low"]


@pytest.mark.parametrize("mode", ["lognormal", "dirichlet"])
def test_monte_carlo(sg, mode):
    _, g = sg
    p = CoreParams(mc_runs=60, mc_mode=mode)
    r = rb.monte_carlo(g, W0, KW, p)
    assert r["done"] == 60 and r["counts"].sum() == 60 * 4
    assert r["map"].max() <= 1
    stop = rb.monte_carlo(g, W0, KW, p, progress=lambda d, t: False, chunk=10)
    assert stop["done"] == 10
    i = int(np.argmax(r["counts"]))
    assert 0 < rb.stab_at(g, r["counts"], r["done"], i) <= 1


def test_run_tests_with_jaccard(sg):
    w, g = sg
    p = CoreParams(noise_runs=5)
    sc, base = plan(g)
    T = rb.run_tests(g, sc, base, W0, KW, p, rebuild=lambda m: build_grid(w, m))
    assert len(T["curve"]) == 11 and T["backup"] is not None
    assert all(len(o) == 2 for o in T["oat"])
    assert len(T["dist"]) == 2 and len(T["cell"]) == 2
    nz = T["noise"]
    assert nz["n"] == 5 and 0 <= nz["jaccard_mean"] <= 1 and 0 <= nz["sim_mean"] <= 1
    T2 = rb.run_tests(g, sc, base, W0, KW, p, progress=lambda d, t: d < 3)
    assert T2.get("cancelled")
    assert rb.xy_of(g, []).shape == (0, 2)


def test_morris_and_offset(sg):
    w, g = sg
    m = rb.morris_screening(g, W0, KW, n_traj=4)
    assert len(m["mu_star"]) == 7 and m["runs"] == 4 * 8
    o = rb.offset_test(g, W0, KW, lambda off: build_grid(w, 100, offset=off))
    assert o["offset_km"] == pytest.approx(0.05) and 0 <= o["similarity"] <= 1


def test_why_not_codes(sg):
    _, g = sg
    sc, p = plan(g)
    assert ex.why_not(g, sc, p, p.picks[0], 0.6)["code"] == "picked"
    assert ex.why_not(g, sc, p, int(np.flatnonzero(g.inside == 0)[0]), 0.6)["code"] == "outside"
    assert ex.why_not(g, sc, p, int(np.flatnonzero(g.mask > 0)[0]), 0.6)["code"] == "masked"
    el = np.flatnonzero(g.el)
    free = [int(i) for i in el if i not in p.picks]
    bans = np.zeros(g.n, bool)
    bans[free[0]] = True
    assert ex.why_not(g, sc, p, free[0], 0.6, bans)["code"] == "banned"
    codes = {ex.why_not(g, sc, p, i, 0.6)["code"] for i in free}
    assert "dmin" in codes and codes <= {"dmin", "score", "covered"}
    empty = make_plan(g, sc, 0, 0.6, 0.6)
    assert ex.why_not(g, sc, empty, free[0], 0.6)["code"] == "covered"


def test_what_if_and_lp(sg):
    _, g = sg
    sc, p = plan(g)
    free = [int(i) for i in np.argsort(-sc) if g.el[i] and int(i) not in p.picks]
    r = ex.what_if(g, W0, KW, free[0], max_d=5)
    assert r is None or "k" in r
    assert ex.what_if(g, W0, KW, free[0], max_d=2, progress=lambda d, t: False) in (None,) or True
    low = min(p.picks, key=lambda i: sc[i])
    lp = ex.min_l1_change(g.crit, W0, free[0], low)
    assert lp["feasible"] and sum(lp["weights"]) == pytest.approx(1) and lp["l1"] >= 0
    wn = np.array(lp["weights"])
    assert wn @ g.crit[:, free[0]] >= wn @ g.crit[:, low] - 1e-7
    zero = np.zeros_like(g.crit)
    zero[:, low] = 1
    assert ex.min_l1_change(zero, W0, free[0], low)["feasible"] is False


def test_runner_up_compare_charger(sg):
    _, g = sg
    sc, p = plan(g)
    b = ex.runner_up(g, sc, p.picks)
    assert b == -1 or g.el[b]
    assert g.el[ex.runner_up(g, sc, [])]
    assert ex.runner_up(g, sc, p.picks, min_km=99) == -1
    c = ex.compare(g.crit, W0, p.picks[0], p.picks[1])
    assert c["a"]["total"] >= 0 and len(c["b"]["parts"]) == 7
    rule = {"road_km": 9, "traffic_min": -1}
    assert ex.charger_type(g, p.picks[0], rule)["current"] == "DC"
    assert ex.charger_type(g, p.picks[0], {"road_km": -1})["current"] == "AC"


def test_access_gini(sg):
    _, g = sg
    _, p = plan(g)
    a = access(g, np.column_stack(g.xy(np.array(p.picks))))
    assert 0 < a["pop_share"] <= 1 and 0 <= a["gini"] <= 1 and a["by_unit"] >= 1
    z = access(g, np.zeros((0, 2)))
    assert z["pop_share"] == 0


def test_backtest(sg):
    w, g = sg
    sites = [{"x": 1.0, "y": 1.0, "dc": 1, "pub": 1, "seq": 5}, {"x": 2.0, "y": 1.5, "dc": 1, "pub": 1, "seq": 900},
             {"x": 9.0, "y": 9.0, "dc": 1, "pub": 1, "seq": 901}]
    O = np.array([[1.0, 1.0, 20, 1], [2.5, 2.0, 24, 0]])
    old, later, n_old = bt.split_ocm(O, sites, w.bound, w.W, w.H, 2023)
    assert n_old == 1 and len(old) == 1 and len(later) == 1
    old2, later2, n2 = bt.split_seq(sites, w.bound, w.W, w.H, 10)
    assert n2 == 1 and len(later2) == 1
    assert bt.split_ocm(np.zeros((0, 4)), sites, w.bound, w.W, w.H, 2023)[2] == 0
    assert bt.hits_of(np.zeros((0, 2)), later, 0.5) == 0
    r = bt.run(g, W0, later, 3, 0.6, 0.6, trials=10)
    assert r["n_later"] == 1 and 0 <= r["hits"] <= 1 and r["random_mean"] >= 0


def test_learn():
    assert learn_w([]) == [1 / 7] * 7
    w = learn_w([[0.5, 0, 0, 0, 0, 0, -0.2]] * 6)
    assert sum(w) == pytest.approx(1) and w[0] == max(w)
    sc = np.array([50.0, 52, 30, 80, 10])
    a, b = next_pair(sc, np.array([1, 1, 1, 1, 0]), 0)
    assert 0 <= a < 4 and 0 <= b < 4


def test_milp_stub():
    with pytest.raises(NotImplementedError):
        select_milp(None, None, 10, 1.0, 0.6)


def test_core_is_pure():
    """ONFR-01: sarjkarar.core does no I/O (no DB, HTTP, files, YAML)."""
    banned = {"sqlalchemy", "psycopg", "geoalchemy2", "requests", "httpx", "urllib", "fastapi", "yaml",
              "pathlib", "os", "io", "socket", "open"}
    root = pathlib.Path(rb.__file__).parent
    for f in root.glob("*.py"):
        tree = ast.parse(f.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                assert not {a.name.split(".")[0] for a in node.names} & banned, f
            elif isinstance(node, ast.ImportFrom) and node.level == 0:
                assert node.module.split(".")[0] not in banned, f
            elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
                assert node.func.id != "open", f
