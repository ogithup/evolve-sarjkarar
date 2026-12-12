"""Grid cache and the stateless grid id: everything needed to rebuild a grid is in the id."""
from __future__ import annotations

import base64
import json
import threading
from collections import OrderedDict
from dataclasses import dataclass, replace

import numpy as np

from ..core.grid import Base, Grid, build_base, build_grid
from ..core.params import CoreParams
from ..core.window import WindowData
from ..settings import config, core_params
from .frames import Frame
from .layers import provider
from .window import build_window


@dataclass(frozen=True)
class GridKey:
    district: int
    lon: float
    lat: float
    cell_m: int = 100
    src: str = "seffaf"
    frame: str = "epsg5255"
    snapshot: int = 0
    offset: tuple[float, float] = (0.0, 0.0)
    stations: str = "now"            # now | ocm<year> | epdk  (backtest variants)
    field_masks: tuple[tuple[float, float], ...] = ()
    missing: tuple[str, ...] = ()
    overrides: tuple[tuple[str, object], ...] = ()
    ignored: tuple[int, ...] = ()    # EPDK record numbers that do not count as rivals (ONB-04)

    def encode(self) -> str:
        d = {"d": self.district, "c": [self.lon, self.lat], "m": self.cell_m, "s": self.src, "f": self.frame,
             "v": self.snapshot}
        if self.offset != (0.0, 0.0):
            d["o"] = list(self.offset)
        if self.stations != "now":
            d["st"] = self.stations
        if self.field_masks:
            d["fm"] = [list(p) for p in self.field_masks]
        if self.missing:
            d["x"] = list(self.missing)
        if self.overrides:
            d["p"] = dict(self.overrides)
        if self.ignored:
            d["ig"] = list(self.ignored)
        return base64.urlsafe_b64encode(json.dumps(d, separators=(",", ":")).encode()).decode().rstrip("=")

    @classmethod
    def decode(cls, s: str) -> "GridKey":
        d = json.loads(base64.urlsafe_b64decode(s + "=" * (-len(s) % 4)))
        return cls(district=d["d"], lon=d["c"][0], lat=d["c"][1], cell_m=d["m"], src=d.get("s", "seffaf"),
                   frame=d.get("f", "epsg5255"), snapshot=d.get("v", 0), offset=tuple(d.get("o", (0.0, 0.0))),
                   stations=d.get("st", "now"), field_masks=tuple(tuple(p) for p in d.get("fm", [])),
                   missing=tuple(d.get("x", [])), overrides=tuple(sorted(d.get("p", {}).items())),
                   ignored=tuple(d.get("ig", [])))

    def replace(self, **kw) -> "GridKey":
        return replace(self, **kw)


@dataclass
class GridHandle:
    key: GridKey
    grid: Grid
    win: WindowData
    frame: Frame
    params: CoreParams
    sites_xy: list[dict]

    @property
    def id(self) -> str:
        return self.key.encode()

    def lonlat(self, i) -> tuple[float, float]:
        x, y = self.grid.xy(i)
        lon, lat = self.frame.lonlat(x, y)
        return float(lon), float(lat)

    def cell_of(self, lon: float, lat: float) -> int:
        x, y = self.frame.xy(lon, lat)
        return self.grid.at(float(x), float(y))


_lock = threading.Lock()
_wins: OrderedDict = OrderedDict()
_bases: OrderedDict = OrderedDict()
_grids: OrderedDict = OrderedDict()
MAX = 24


def _lru(d: OrderedDict, k, make):
    with _lock:
        if k in d:
            d.move_to_end(k)
            return d[k]
    v = make()
    with _lock:
        d[k] = v
        while len(d) > MAX:
            d.popitem(last=False)
    return v


def clear() -> None:
    with _lock:
        _wins.clear()
        _bases.clear()
        _grids.clear()


def _window(key: GridKey):
    W, H = config()["window_km"]
    k = (key.district, key.lon, key.lat, key.src, key.frame, key.snapshot, key.missing)
    return _lru(_wins, k, lambda: build_window(provider(), key.district, key.lon, key.lat, key.frame, W, H,
                                               key.src, key.missing))


def _sites_xy(win_fr) -> list[dict]:
    win, fr = win_fr
    out = []
    for s in provider().sites(fr.box(1.6)):
        x, y = fr.xy(s["lon"], s["lat"])
        out.append({**s, "x": float(x), "y": float(y)})
    return out


def _stations_for(key: GridKey, win: WindowData, fr: Frame, sites: list[dict]) -> np.ndarray | None:
    if key.stations == "now":
        return None
    from ..core import backtest as bt
    if key.stations == "epdk":
        old, _, _ = bt.split_seq(sites, win.bound, win.W, win.H, config()["backtest"]["epdk_seq_cut"])
    else:
        year = int(key.stations[3:])
        O = provider().ocm(fr.box(1.6))
        if len(O):
            x, y = fr.xy(O[:, 0], O[:, 1])
            O = np.column_stack([x, y, O[:, 2], O[:, 3]])
        old, _, _ = bt.split_ocm(O, sites, win.bound, win.W, win.H, year)
    return np.column_stack([old, np.zeros(len(old))]) if len(old) else np.zeros((0, 3))


def without_ignored(win: WindowData, sites: list[dict], ignored: tuple[int, ...]) -> WindowData:
    """The same window with the ignored stations removed from both rival sets (the roads etc. are untouched)."""
    if not ignored:
        return win
    skip = set(ignored)
    kept = [s for s in sites if s["seq"] not in skip]
    dc = np.array([(s["x"], s["y"], s["kw"]) for s in kept if s["dc"] and s["pub"]], np.float64).reshape(-1, 3)
    ac = np.array([(s["x"], s["y"]) for s in kept if s["pub"] and not s["dc"]], np.float64).reshape(-1, 2)
    return replace(win, dc_pub=dc, ac_pub=ac)


def get(key: GridKey) -> GridHandle:
    def make():
        win, fr = _window(key)
        params = core_params(dict(key.overrides))
        bk = (key.district, key.lon, key.lat, key.src, key.frame, key.snapshot, key.missing, key.cell_m, key.offset,
              key.overrides)
        base: Base = _lru(_bases, bk, lambda: build_base(win, key.cell_m, params, key.offset))
        sites = _sites_xy((win, fr))
        win = without_ignored(win, sites, key.ignored)
        st = _stations_for(key, win, fr, sites)
        g = build_grid(win, key.cell_m, base=base, p=params, stations=st, field_masks=list(key.field_masks),
                       offset=key.offset)
        return GridHandle(key=key, grid=g, win=win, frame=fr, params=params, sites_xy=sites)
    return _lru(_grids, key, make)


def from_id(grid_id: str) -> GridHandle:
    return get(GridKey.decode(grid_id))


def b64(a: np.ndarray, dtype) -> str:
    return base64.b64encode(np.ascontiguousarray(a, dtype=dtype).tobytes()).decode()
