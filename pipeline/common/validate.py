"""Sanity checks shared by fetch scripts (counts, province box)."""
from __future__ import annotations

ANKARA_BOX = (30.83, 38.67, 33.88, 40.76)


def in_box(lon: float, lat: float, box=ANKARA_BOX) -> bool:
    return box[0] <= lon <= box[2] and box[1] <= lat <= box[3]


def check_count(name: str, n: int, lo: int, hi: int) -> None:
    if not lo <= n <= hi:
        raise SystemExit(f"{name}: {n} rows, expected {lo}..{hi}; refusing to load")
