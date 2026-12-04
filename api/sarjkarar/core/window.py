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
    road_bin: float = 0.25                       # demo BS
    road_buffer: float = 3.0                     # demo BO
