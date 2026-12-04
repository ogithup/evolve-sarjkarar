"""Random numbers identical to the demo (mulberry32 + Box-Muller, demo `mulberry` / `gaussOf`).

The generator state advances by a constant on every call, so a whole block of numbers can be
produced with NumPy at once (`Mulberry32.block`) and still match the JS sequence bit for bit.
"""
from __future__ import annotations

import math

import numpy as np

_C = 0x6D2B79F5
_M = 0xFFFFFFFF
TWO_PI_DEMO = 6.283185307  # the demo's literal, not math.tau


def _imul(a: int, b: int) -> int:
    return (a * b) & _M


def _out(s: int) -> float:
    t = _imul(s ^ (s >> 15), 1 | s)
    t = ((t + _imul(t ^ (t >> 7), 61 | t)) & _M) ^ t
    return ((t ^ (t >> 14)) & _M) / 4294967296


class Mulberry32:
    """Callable RNG; `rng()` returns the next float in [0, 1)."""

    def __init__(self, seed: int):
        self.s = seed & _M

    def __call__(self) -> float:
        self.s = (self.s + _C) & _M
        return _out(self.s)

    def block(self, n: int) -> np.ndarray:
        """Next n numbers as float64, same values as n calls."""
        s = (self.s + _C * np.arange(1, n + 1, dtype=np.uint64)) & np.uint64(_M)
        self.s = int(s[-1]) if n else self.s
        m = np.uint64(_M)
        t = ((s ^ (s >> np.uint64(15))) * (s | np.uint64(1))) & m
        t = ((t + (((t ^ (t >> np.uint64(7))) * (t | np.uint64(61))) & m)) & m) ^ t
        return ((t ^ (t >> np.uint64(14))) & m).astype(np.float64) / 4294967296.0


def mulberry32(seed: int) -> Mulberry32:
    return Mulberry32(seed)


class Gauss:
    """Standard normal draws from a Mulberry32 stream (demo `gaussOf`)."""

    def __init__(self, rnd: Mulberry32):
        self.rnd = rnd

    def __call__(self) -> float:
        u = 0.0
        while u < 1e-9:
            u = self.rnd()
        return math.sqrt(-2 * math.log(u)) * math.cos(TWO_PI_DEMO * self.rnd())

    def block(self, n: int) -> np.ndarray:
        """n draws, consuming the stream exactly as n sequential calls would."""
        save = self.rnd.s
        r = self.rnd.block(2 * n)
        u, v = r[0::2], r[1::2]
        if (u < 1e-9).any():  # rejection happened (p ~ 1e-9): fall back to the exact slow path
            self.rnd.s = save
            return np.array([self() for _ in range(n)])
        return np.sqrt(-2 * np.log(u)) * np.cos(TWO_PI_DEMO * v)


def gauss(rnd: Mulberry32) -> Gauss:
    return Gauss(rnd)
