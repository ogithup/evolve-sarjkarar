"""Everything the grid needs about one 6.4 x 5.2 km work window, already in a planar km frame.

x grows east, y grows south, (0, 0) is the window's north-west corner (demo convention).
The service layer fills this from PostGIS or from the demo seed; the core never does I/O.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable

import numpy as np


@dataclass
class Neighbourhood:
    name: str
    pop: int | None
    rings: list[np.ndarray]
    off: int = 0


@dataclass
class WindowData:
    name: str
    W: float
    H: float
    bound: list[np.ndarray]                      # district rings
    roads: list[tuple[int, int, np.ndarray]]     # (cls 0..3, access_ok 0/1, pts (m, 2))
    masks: list[tuple[int, list[np.ndarray]]]    # (kind 1|2|5, rings)
    poi: np.ndarray                              # (n, 4): x, y, cat, flags
    trafo: np.ndarray                            # (n, 3): x, y, kv
    dc_pub: np.ndarray                           # (n, 3): x, y, kw  public DC sites (rival)
    ac_pub: np.ndarray                           # (n, 2): x, y      public AC-only sites (ONB-08)
    pop_px: np.ndarray                           # (n,) pixel centres x
    pop_py: np.ndarray
    pop_pv: np.ndarray                           # float32 people per pixel
    pop_pw: float                                # pixel width (km)
    pop_ph: float
    mah: list[Neighbourhood] = field(default_factory=list)
    places: list[tuple[float, float, str]] = field(default_factory=list)
    slope_at: Callable[[np.ndarray, np.ndarray], np.ndarray] | None = None   # (x, y) km -> bool array
    lonlat: Callable[[np.ndarray, np.ndarray], tuple[np.ndarray, np.ndarray]] | None = None
    missing: tuple[str, ...] = ()                # layers known to be absent (ONFR-07)
    bus: np.ndarray = field(default_factory=lambda: np.zeros((0, 2)))      # (n, 2) bus stops, km frame
    metro: np.ndarray = field(default_factory=lambda: np.zeros((0, 2)))    # (n, 2) metro entrances
    power: list = field(default_factory=list)                              # [(kv, pts (m, 2))] power lines
    kgm: np.ndarray = field(default_factory=lambda: np.zeros((0, 3)))      # (n, 3): x, y, aadt (KGM count points)
    road_lanes: list = field(default_factory=list)                         # lanes per road, same order as `roads` (0 = not labelled)
    unreg: np.ndarray = field(default_factory=lambda: np.zeros((0, 3)))    # (n, 3): x, y, source 0 OSM-only / 1 OCM; chargers EPDK does not list
    kgm_road: list = field(default_factory=list)                           # road label of each KGM point, same order as `kgm`
    landuse: list = field(default_factory=list)                            # [(kind 1|2|3, ring (m, 2))]
    road_bin: float = 0.25                       # demo BS
    road_buffer: float = 3.0                     # demo BO
