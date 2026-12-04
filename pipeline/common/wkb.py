"""Minimal EWKB writer (SRID 4326). Rings are closed and padded so PostGIS accepts them;
the closing vertex is dropped again when reading back (see sarjkarar/data/provider_db.py)."""
from __future__ import annotations

import struct

import numpy as np

SRID = 4326


def _hdr(t: int) -> bytes:
    return struct.pack("<BII", 1, t | 0x20000000, SRID)


def _pts(a: np.ndarray) -> bytes:
    a = np.ascontiguousarray(a, dtype="<f8")
    return struct.pack("<I", len(a)) + a.tobytes()


def _ring(r: np.ndarray) -> np.ndarray:
    r = np.asarray(r, np.float64)
    if len(r) == 0:
        return r
    if not (r[0] == r[-1]).all():
        r = np.vstack([r, r[:1]])
    while len(r) < 4:
        r = np.vstack([r[:1], r])
    return r


def point(lon: float, lat: float) -> str:
    return (_hdr(1) + struct.pack("<dd", lon, lat)).hex()


def linestring(pts: np.ndarray) -> str:
    p = np.asarray(pts, np.float64)
    if len(p) == 1:
        p = np.vstack([p, p])
    return (_hdr(2) + _pts(p)).hex()


def multipolygon(rings: list[np.ndarray]) -> str:
    """Each ring becomes its own polygon: the core reads them back with the even-odd rule."""
    out = _hdr(6) + struct.pack("<I", len(rings))
    for r in rings:
        out += struct.pack("<BII", 1, 3, 1) + _pts(_ring(r))
    return out.hex()


def multipoint(pts) -> str:
    out = _hdr(4) + struct.pack("<I", len(pts))
    for lon, lat in pts:
        out += struct.pack("<BIdd", 1, 1, lon, lat)
    return out.hex()
