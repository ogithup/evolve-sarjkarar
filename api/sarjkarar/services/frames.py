"""Planar frames for one work window.

* epsg5255  - TUREF / TM33 (default compute CRS; storage stays EPSG:4326)
* demo_local - the demo's equirectangular plane: x = (lon - lonW) * 111.320 cos(latC), y = (latN - lat) * 110.574

Both give km with x east and y south from the window's north-west corner.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

KYD = 110.574


def kxd(lat: float) -> float:
    return 111.320 * math.cos(lat * math.pi / 180)


@dataclass
class Frame:
    kind: str
    lon_c: float
    lat_c: float
    W: float
    H: float

    def __post_init__(self):
        if self.kind == "demo_local":
            self.kxw = kxd(self.lat_c)
            self.lon_w = self.lon_c - self.W / 2 / self.kxw
            self.lat_n = self.lat_c + self.H / 2 / KYD
        elif self.kind == "epsg5255":
            from pyproj import Transformer
            self._fwd = Transformer.from_crs(4326, 5255, always_xy=True)
            self._inv = Transformer.from_crs(5255, 4326, always_xy=True)
            e, n = self._fwd.transform(self.lon_c, self.lat_c)
            self.e0 = e / 1000 - self.W / 2
            self.n0 = n / 1000 + self.H / 2
        else:
            raise ValueError(f"unknown frame {self.kind}")

    def xy(self, lon, lat):
        lon = np.asarray(lon, np.float64)
        lat = np.asarray(lat, np.float64)
        if self.kind == "demo_local":
            return (lon - self.lon_w) * self.kxw, (self.lat_n - lat) * KYD
        e, n = self._fwd.transform(lon, lat)
        return np.asarray(e) / 1000 - self.e0, self.n0 - np.asarray(n) / 1000

    def lonlat(self, x, y):
        x = np.asarray(x, np.float64)
        y = np.asarray(y, np.float64)
        if self.kind == "demo_local":
            return self.lon_w + x / self.kxw, self.lat_n - y / KYD
        lon, lat = self._inv.transform((x + self.e0) * 1000, (self.n0 - y) * 1000)
        return np.asarray(lon), np.asarray(lat)

    def pts(self, ll: np.ndarray) -> np.ndarray:
        x, y = self.xy(ll[:, 0], ll[:, 1])
        return np.column_stack([x, y])

    # lon/lat filter boxes exactly as the demo builds them (box(b) in ANK.make)
    def box(self, b: float) -> tuple[float, float, float, float]:
        kx = kxd(self.lat_c)
        lon_w = self.lon_c - self.W / 2 / kx
        lat_n = self.lat_c + self.H / 2 / KYD
        return (lon_w - b / kx, lat_n - (self.H + b) / KYD, lon_w + (self.W + b) / kx, lat_n + b / KYD)
