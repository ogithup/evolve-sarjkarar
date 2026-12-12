"""Greedy vs MILP on the same input: prints the markdown table of docs/algorithms.md (#20).

    PYTHONPATH=api python tools/compare_selection.py [time_limit_s]     (default 90)

Input: api/tests/fixtures/cankaya_w1_100m.json (Çankaya work window, 100 m cells, demo weights), k = 10.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import numpy as np

from sarjkarar.core.plan import make_plan
from sarjkarar.core.select_milp import objective, select_milp

ROOT = Path(__file__).resolve().parents[1]


class Grid:
    def __init__(self, f):
        self.n, self.nx, self.ny, self.c = f["n"], f["nx"], f["ny"], f["cell_m"] / 1000
        self.el, self.inside, self.mask = (np.array(f[k], np.uint8) for k in ("el", "inside", "mask"))
        self.gain0, self.demand = (np.array(f[k], np.float32) for k in ("gain0", "demand"))
        self.gmax = f["gmax"]


def main(limit: float) -> None:
    f = json.loads((ROOT / "api/tests/fixtures/cankaya_w1_100m.json").read_text(encoding="utf-8"))
    g, sc = Grid(f), np.array(f["score"], np.float32)
    k, d_min = 10, 1.0
    print("| α | yöntem | kapsama % | toplam puan | hedef değeri | süre | çözücü |")
    print("|---|---|---|---|---|---|---|")
    for alpha in (0.0, 0.6, 1.0):
        for name, run in (("greedy", lambda: make_plan(g, sc, k, d_min, alpha)),
                          ("MILP", lambda: select_milp(g, sc, k, d_min, alpha, time_limit_s=limit))):
            t = time.perf_counter()
            r = run()
            s = time.perf_counter() - t
            state = "—" if name == "greedy" else r.status + (f", açık {100 * r.gap:.2f} %" if r.gap else "")
            print(f"| {alpha} | {name} | {100 * r.coverage:.2f} | {sum(float(sc[p]) for p in r.picks):.1f} | "
                  f"{objective(g, sc, r.picks, alpha):.3f} | {s:.3f} s | {state} |")


if __name__ == "__main__":
    main(float(sys.argv[1]) if len(sys.argv) > 1 else 90.0)
