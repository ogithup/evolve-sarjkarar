"""LN-22: invariants of scoring and selection, checked on random small grids (Hypothesis)."""
from types import SimpleNamespace

import numpy as np
from hypothesis import given, settings
from hypothesis import strategies as st

from sarjkarar.core.plan import make_plan
from sarjkarar.core.rng import mulberry32
from sarjkarar.core.score import effective_weights, score

CELL = 0.1
RUNS = settings(max_examples=60, deadline=None)


class RandomGrid:
    """A grid-like object with random criteria, demand and excluded cells."""

    def __init__(self, nx: int, ny: int, seed: int, excluded: float):
        rng = np.random.default_rng(seed)
        self.nx, self.ny, self.n, self.c = nx, ny, nx * ny, CELL
        self.crit = rng.random((7, self.n)).astype(np.float32)
        self.demand = rng.random(self.n).astype(np.float32)
        self.demand /= self.demand.sum()
        self.inside = np.ones(self.n, np.uint8)
        self.mask = np.where(rng.random(self.n) < excluded, rng.integers(1, 4, self.n), 0).astype(np.uint8)
        self.el = (self.mask == 0).astype(np.uint8)
        self.gain0 = self.demand.copy()
        self.gmax = float(self.demand.max())

    def xy(self, i):
        i = np.asarray(i)
        return (i % self.nx + 0.5) * CELL, (i // self.nx + 0.5) * CELL


grids = st.builds(RandomGrid, st.integers(4, 14), st.integers(4, 14), st.integers(0, 10_000), st.floats(0, 0.7))
weights = st.lists(st.floats(0, 1), min_size=7, max_size=7).filter(lambda w: sum(w) > 1e-3).map(
    lambda w: np.array(w) / sum(w))
plans = st.fixed_dictionaries({"k": st.integers(1, 8), "d_min": st.sampled_from([0.3, 0.5, 0.8]),
                               "alpha": st.sampled_from([0.0, 0.3, 0.6, 1.0])})


def spaced(g, cells, d_min):
    xy = [tuple(float(v) for v in g.xy(i)) for i in cells]
    return all(np.hypot(a[0] - b[0], a[1] - b[1]) >= d_min * 0.999 - 1e-9 for n, a in enumerate(xy) for b in xy[n + 1:])


@RUNS
@given(w=weights, available=st.lists(st.booleans(), min_size=7, max_size=7).filter(any))
def test_weights_sum_to_one(w, available):
    we, off = effective_weights(w, available)
    assert np.isclose(we.sum(), 1.0) and (we >= 0).all()
    assert off == [k for k, a in enumerate(available) if not a] and all(we[k] == 0 for k in off)


@RUNS
@given(g=grids, w=weights, p=plans)
def test_a_masked_cell_is_never_selected(g, w, p):
    res = make_plan(g, score(g.crit, w, g.el), **p)
    assert all(g.el[i] == 1 and g.mask[i] == 0 for i in res.picks)


@RUNS
@given(g=grids, w=weights, p=plans, locks=st.lists(st.integers(0, 195), max_size=4))
def test_sites_keep_d_min_and_locks_obey_the_rules(g, w, p, locks):
    res = make_plan(g, score(g.crit, w, g.el), locks=[i for i in locks if i < g.n], strict_slope=True, **p)
    assert len(res.picks) == len(set(res.picks)) <= p["k"]
    assert spaced(g, res.picks, p["d_min"]) and all(g.mask[i] == 0 for i in res.picks)
    assert not set(res.refused_locks) & set(res.picks) or len(locks) != len(set(locks))


@RUNS
@given(g=grids, w=weights, k=st.integers(0, 6), raise_by=st.floats(0, 1))
def test_raising_one_criterion_never_lowers_a_score(g, w, k, raise_by):
    before = score(g.crit, w, g.el)
    crit = g.crit.copy()
    crit[k] = np.minimum(1.0, crit[k] + np.float32(raise_by))
    assert (score(crit, w, g.el) >= before).all()


@RUNS
@given(nx=st.integers(4, 14), ny=st.integers(4, 14), seed=st.integers(0, 10_000), w=weights, p=plans)
def test_same_seed_gives_the_same_plan(nx, ny, seed, w, p):
    runs = []
    for _ in range(2):
        g = RandomGrid(nx, ny, seed, 0.3)
        r = mulberry32(seed)
        noisy = w * np.array([0.9 + 0.2 * r() for _ in range(7)])
        res = make_plan(g, score(g.crit, noisy / noisy.sum(), g.el), **p)
        runs.append(SimpleNamespace(picks=res.picks, coverage=res.coverage, mean=res.mean))
    assert runs[0] == runs[1]
