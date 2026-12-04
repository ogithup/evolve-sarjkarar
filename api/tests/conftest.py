import json
import os
from pathlib import Path

import numpy as np
import pytest

from sarjkarar.core.window import Neighbourhood, WindowData

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
REFERENCE = ROOT / "reference" / "demo-v10.html"


@pytest.fixture(scope="session")
def fx():
    return json.loads((HERE / "fixtures" / "cankaya_w1_100m.json").read_text(encoding="utf-8"))


def load_fixture(name):
    return json.loads((HERE / "fixtures" / name).read_text(encoding="utf-8"))


class FxGrid:
    """A grid-like object rebuilt from a demo fixture (no layers needed)."""

    def __init__(self, f):
        self.n, self.nx, self.ny = f["n"], f["nx"], f["ny"]
        self.c = f["cell_m"] / 1000
        self.cell_m = f["cell_m"]
        self.el = np.array(f["el"], np.uint8)
        self.inside = np.array(f["inside"], np.uint8)
        self.mask = np.array(f["mask"], np.uint8)
        self.gain0 = np.array(f["gain0"], np.float32)
        self.gmax = f["gmax"]
        self.demand = np.array(f["demand"], np.float32)
        self.pop = np.array(f["pop"], np.float32)
        self.mah = np.array(f["mah"], np.uint16)
        self.crit = np.array(f["crit"], np.float32)
        self.conf = np.array(f["conf"], np.float32)
        self.people = f["people"]
        self.offset = (0.0, 0.0)
        self.road_d = np.full((4, self.n), 9.0)
        self.stations = np.array(f["stations"], np.float64)

    def xy(self, i):
        i = np.asarray(i)
        return (i % self.nx + 0.5) * self.c, (i // self.nx + 0.5) * self.c

    def at(self, x, y):
        ix, iy = int(np.floor(x / self.c)), int(np.floor(y / self.c))
        return -1 if ix < 0 or iy < 0 or ix >= self.nx or iy >= self.ny else iy * self.nx + ix


@pytest.fixture(scope="session")
def fxg(fx):
    return FxGrid(fx)


def synthetic_window(missing=(), W=3.2, H=2.6) -> WindowData:
    """Small hand-made district: one polygon, roads of each class, POI, trafo, stations, masks, pop."""
    rng = np.random.default_rng(5)
    bound = [np.array([[0.2, 0.2], [3.0, 0.3], [3.0, 2.4], [0.3, 2.4]])]
    roads = [(3, 1, np.array([[0.0, 1.3], [3.2, 1.2]])), (2, 1, np.array([[1.6, 0.0], [1.7, 2.6]])),
             (1, 0, np.array([[0.0, 0.5], [3.2, 2.2]])), (0, 0, np.array([[0.1, 0.1], [0.2, 0.2]])),
             (2, 0, np.array([[2.5, 2.5]]))]
    masks = [(1, [np.array([[0.3, 2.0], [0.8, 2.0], [0.8, 2.35], [0.3, 2.35]])]),
             (2, [np.array([[2.2, 0.4], [2.7, 0.4], [2.7, 0.8], [2.2, 0.8]])]),
             (5, [np.array([[2.4, 0.5], [2.9, 0.5], [2.9, 0.9], [2.4, 0.9]])])]
    poi = np.column_stack([rng.uniform(0.2, 3.0, 120), rng.uniform(0.2, 2.4, 120), rng.integers(0, 10, 120), rng.integers(0, 8, 120)])
    trafo = np.array([[1.0, 1.0, 154], [2.5, 2.0, 0]])
    dc = np.array([[0.6, 0.6, 120], [2.8, 2.2, 60]])
    ac = np.array([[1.5, 1.8]])
    px, py = np.meshgrid(np.arange(0.05, W, 0.1), np.arange(0.05, H, 0.1))
    pv = (50 * np.exp(-((px - 1.5) ** 2 + (py - 1.2) ** 2))).astype(np.float32)
    mah = [Neighbourhood("Merkez Mah.", 1000, [np.array([[0.2, 0.2], [1.6, 0.2], [1.6, 2.4], [0.2, 2.4]])]),
           Neighbourhood("Doğu Mah.", 800, [np.array([[1.6, 0.2], [2.6, 0.2], [2.6, 2.4], [1.6, 2.4]])])]
    places = [(2.9, 1.0, "Uç Köyü")]
    slope = lambda xs, ys: (xs > 2.85) & (ys < 1.4)
    w = WindowData(name="Örnek", W=W, H=H, bound=bound, roads=[] if "roads" in missing else roads,
                   masks=masks, poi=np.zeros((0, 4)) if "poi" in missing else poi,
                   trafo=np.zeros((0, 3)) if "trafo" in missing else trafo, dc_pub=np.zeros((0, 3)) if "stations" in missing else dc,
                   ac_pub=ac, pop_px=np.zeros(0) if "pop" in missing else px.ravel(), pop_py=np.zeros(0) if "pop" in missing else py.ravel(),
                   pop_pv=np.zeros(0, np.float32) if "pop" in missing else pv.ravel(), pop_pw=0.1, pop_ph=0.1, mah=mah, places=places,
                   slope_at=slope, lonlat=lambda x, y: (32 + np.asarray(x) / 85, 40 - np.asarray(y) / 111), missing=())
    return w


@pytest.fixture
def swin():
    return synthetic_window()


def has_reference():
    return REFERENCE.exists()


def db_url():
    return os.environ.get("DATABASE_URL")
