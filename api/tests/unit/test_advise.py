"""Recommendations inside an area (core/advise.py) and the ignored-station window (ONB-04). No database."""
from dataclasses import dataclass

import numpy as np

from sarjkarar.core import advise as A
from sarjkarar.services.grids import GridKey, without_ignored

NAMES = ["t", "n", "m", "a", "e", "r", "s"]


@dataclass
class FakeGrid:
    """10 x 10 cells of 100 m; criterion 0 grows to the east, criterion 1 to the south."""
    nx: int = 10
    ny: int = 10
    c: float = 0.1
    offset: tuple = (0.0, 0.0)

    def __post_init__(self):
        self.n = self.nx * self.ny
        i = np.arange(self.n)
        self.crit = np.zeros((7, self.n), np.float32)
        self.crit[0] = (i % self.nx) / (self.nx - 1)
        self.crit[1] = (i // self.nx) / (self.ny - 1)
        self.el = np.ones(self.n, np.uint8)
        self.mask = np.zeros(self.n, np.uint8)
        self.inside = np.ones(self.n, np.uint8)
        self.gain0 = np.zeros(self.n, np.float32)
        self.gmax = 1.0
        self.demand = np.full(self.n, 1 / self.n, np.float32)

    def xy(self, i):
        i = np.asarray(i)
        return (i % self.nx + 0.5) * self.c, (i // self.nx + 0.5) * self.c


W = [0.5, 0.5, 0, 0, 0, 0, 0]


def score_of(g):
    sc = (100 * (W[0] * g.crit[0] + W[1] * g.crit[1])).astype(np.float32)
    sc[g.el == 0] = -1
    return sc


def test_circle_and_polygon_masks():
    g = FakeGrid()
    circle = A.circle_mask(g, 0.05, 0.05, 0.1)
    assert set(np.flatnonzero(circle)) == {0, 1, 10}
    square = np.array([[0, 0], [0.3, 0], [0.3, 0.2], [0, 0.2]])
    assert set(np.flatnonzero(A.polygon_mask(g, square))) == {0, 1, 2, 10, 11, 12}
    assert not A.polygon_mask(g, square + 5).any()          # drawn outside the window


def test_picks_stay_inside_and_apart():
    g = FakeGrid()
    area = A.circle_mask(g, 0.25, 0.25, 0.3)
    picks = A.pick(g, score_of(g), area, 3, d_min=0.3)
    assert picks and all(area[i] for i in picks)
    for i in picks:
        rules = A.hard_rules(g, i, [g.xy(p) for p in picks if p != i], 0.3)
        assert [r["key"] for r in rules] == ["slope", "excluded", "spacing"]
        assert all(r["ok"] for r in rules)


def test_picks_skip_excluded_cells_and_empty_area():
    g = FakeGrid()
    g.el[:] = 0
    g.mask[:] = 2
    assert A.pick(g, score_of(g), np.ones(g.n, bool), 3, d_min=0.3) == []
    assert [r["ok"] for r in A.hard_rules(g, 0, [], 0.3)] == [True, False, True]
    g.mask[:] = 3
    assert A.hard_rules(g, 0, [g.xy(1)], 0.3)[0]["ok"] is False      # steep
    assert A.hard_rules(g, 0, [g.xy(1)], 0.3)[2]["ok"] is False      # too close


def test_better_place_outside_is_reported_with_the_reason():
    g = FakeGrid()
    sc = score_of(g)
    area = A.circle_mask(g, 0.05, 0.05, 0.15)                     # worst corner
    picks = A.pick(g, sc, area, 1, d_min=0.3)
    out = A.better_outside(g, sc, area, picks, W, NAMES, margin=5)
    assert out["cell"] == 99 and out["gain"] > 5
    assert "puan yüksek" in out["why"] and ("t +" in out["why"] or "n +" in out["why"])
    assert A.better_outside(g, sc, area, picks, W, NAMES, margin=500) is None
    assert A.better_outside(g, sc, np.ones(g.n, bool), picks, W, NAMES) is None      # nothing outside
    assert A.better_outside(g, sc, area, [], W, NAMES)["gain"] is None
    assert A.top_parts(g.crit, W, 99, NAMES) == ["t: 50 puan", "n: 50 puan"]


@dataclass
class FakeWindow:
    dc_pub: np.ndarray
    ac_pub: np.ndarray


def test_ignored_stations_leave_both_rival_sets():
    site = lambda seq, dc, pub=1: {"seq": seq, "x": float(seq), "y": 0.0, "kw": 100, "dc": dc, "pub": pub}
    sites = [site(1, 1), site(2, 1), site(3, 0), site(4, 1, pub=0)]
    win = FakeWindow(dc_pub=np.zeros((2, 3)), ac_pub=np.zeros((1, 2)))
    assert without_ignored(win, sites, ()) is win                     # nothing ignored: the demo's window
    out = without_ignored(win, sites, (2, 3))
    assert out.dc_pub.tolist() == [[1.0, 0.0, 100.0]] and out.ac_pub.shape == (0, 2)
    assert without_ignored(win, sites, (1, 2)).dc_pub.shape == (0, 3)


def test_grid_id_carries_the_ignore_list_and_old_ids_still_decode():
    plain = GridKey(district=1, lon=32.8, lat=39.9)
    assert GridKey.decode(plain.encode()).ignored == ()
    key = plain.replace(ignored=(12, 40))
    assert GridKey.decode(key.encode()) == key and key.encode() != plain.encode()
