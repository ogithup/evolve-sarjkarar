"""Snap a recommended cell to a real polygon: parking lot, mall or vacant parcel (ONB-17). No I/O.

Polygons are shapely geometries in the window frame (km). A polygon that contains the cell centre wins over a
nearby one; among equals parking comes before mall before parcel, then the larger area.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from shapely.geometry import Point
from shapely.ops import nearest_points

KIND_RANK = {"parking": 0, "otopark": 0, "mall": 1, "avm": 1, "parcel": 2, "vacant": 2}
INSET_KM = 0.005     # keep the pin 5 m inside the polygon, not on its edge


@dataclass(frozen=True)
class Site:
    geom: object                                  # shapely (Multi)Polygon, window frame km
    kind: str
    area_m2: float = 0.0
    info: dict = field(default_factory=dict)      # carried through to the answer


def pin_in(geom, x: float, y: float) -> tuple[float, float]:
    """The point of the polygon closest to (x, y): itself when already inside."""
    p = Point(x, y)
    if geom.covers(p):
        return float(x), float(y)
    inner = geom.buffer(-INSET_KM)
    q = nearest_points(geom if inner.is_empty else inner, p)[0]
    return float(q.x), float(q.y)


def candidates(sites: list[Site], x: float, y: float, near_km: float) -> list[tuple[tuple[float, float], Site]]:
    """(pin, site) pairs within near_km of the cell centre, best first."""
    p = Point(x, y)
    found = []
    for s in sites:
        d = float(s.geom.distance(p))
        if d <= near_km:
            found.append((round(d, 6), KIND_RANK.get(s.kind.lower(), 3), -(s.area_m2 or 0.0), len(found), s))
    found.sort(key=lambda t: t[:4])
    return [(pin_in(t[4].geom, x, y), t[4]) for t in found]
