"""Az / Orta / Çok importance -> weights (#70). Pure, no I/O.

The analyst gives each criterion one of three levels instead of the 21-pair AHP form. A level is a whole
number (Az 1, Orta 2, Çok 3); the weights are these numbers divided by their sum, so they add up to 1.
Example: trafik Çok, nüfus Çok, three criteria Orta, two Az -> 3+3+2+2+2+1+1 = 14 -> Çok 3/14 = %21,
Orta 2/14 = %14, Az 1/14 = %7.
"""
from __future__ import annotations

import numpy as np

from .params import CRITERIA

LEVELS = {"az": 1, "orta": 2, "cok": 3}
_ALIAS = {"çok": "cok", "Çok": "cok"}


def norm_level(v: str) -> str:
    """'Çok', 'cok', ' ORTA ' -> 'cok' / 'orta'. Raises ValueError for anything else."""
    s = str(v).strip()
    s = _ALIAS.get(s, s).lower().replace("ç", "c")
    if s not in LEVELS:
        raise ValueError(f"unknown level '{v}' (az, orta, cok)")
    return s


def weights_from_levels(levels: dict, criteria=CRITERIA) -> np.ndarray:
    """Weights in the fixed criterion order. A criterion left out counts as Orta; an unknown key is an error."""
    unknown = set(levels) - set(criteria)
    if unknown:
        raise ValueError("unknown criterion: " + ", ".join(sorted(unknown)))
    v = np.array([LEVELS[norm_level(levels.get(k, "orta"))] for k in criteria], np.float64)
    return v / v.sum()


def levels_of(levels: dict, criteria=CRITERIA) -> dict:
    """The levels written out for every criterion (missing ones as 'orta'), normalised spelling."""
    weights_from_levels(levels, criteria)          # validates
    return {k: norm_level(levels.get(k, "orta")) for k in criteria}
