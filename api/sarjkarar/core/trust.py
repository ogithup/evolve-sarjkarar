"""Güven screen (#73): how sure are we about the 5 Yer seç suggestions? Pure NumPy, no I/O.

Robustness = the suggestions are picked again many times with slightly different inputs (weights moved
by up to ±40 %, criterion values with 10 % noise, another cell size). A suggestion that comes back nearly
every time is reliable. The summary sentences are built only from the numbers passed in.
"""
from __future__ import annotations

import numpy as np

TESTS = ("weights_40", "data_error", "cell_size")
LABELS = ("guvenilir", "orta", "tartismali")


def jitter_weights(w, span: float, rng) -> np.ndarray:
    """Every weight times a factor drawn from [1 - span, 1 + span], then scaled back to a sum of 1."""
    w = np.asarray(w, np.float64)
    o = w * rng.uniform(1 - span, 1 + span, len(w))
    return o / o.sum()


def noisy_crit(crit: np.ndarray, sd: float, rng) -> np.ndarray:
    """Criterion values with relative Gaussian noise (a 'data error' of about sd), kept in 0..1."""
    c = crit.astype(np.float64) * (1 + sd * rng.standard_normal(crit.shape))
    return np.clip(c, 0, 1).astype(np.float32)


def kept(base_xy: np.ndarray, xy: np.ndarray, tol_km: float) -> np.ndarray:
    """For each base point: is one of the new points within tol_km? (bool per base point)"""
    base_xy = np.asarray(base_xy, np.float64).reshape(-1, 2)
    xy = np.asarray(xy, np.float64).reshape(-1, 2)
    if not len(base_xy):
        return np.zeros(0, bool)
    if not len(xy):
        return np.zeros(len(base_xy), bool)
    d = np.hypot(base_xy[:, None, 0] - xy[None, :, 0], base_xy[:, None, 1] - xy[None, :, 1])
    return (d <= tol_km + 1e-9).any(axis=1)


def label(rate: float, good: float, mid: float) -> str:
    return "guvenilir" if rate >= good else "orta" if rate >= mid else "tartismali"


def robustness(hits: dict, runs: dict, good: float, mid: float) -> dict:
    """hits[test] = list of times each suggestion came back, runs[test] = runs of that test.

    rate = all hits / all runs over the tests that ran (a test with 0 runs does not count)."""
    tests = [t for t in TESTS if runs.get(t)]
    n = len(next(iter(hits.values()))) if hits else 0
    sites = []
    for q in range(n):
        h = sum(hits[t][q] for t in tests)
        r = sum(runs[t] for t in tests)
        rate = h / r if r else 0.0
        sites.append({"rank": q + 1, "rate": round(rate, 3), "label": label(rate, good, mid),
                      "by_test": {t: round(hits[t][q] / runs[t], 3) for t in tests}})
    counts = {k: sum(1 for s in sites if s["label"] == k) for k in LABELS}
    return {"tests": tests, "runs": {t: runs[t] for t in tests}, "sites": sites, "counts": counts}


def _join(ranks: list[int]) -> str:
    """[1, 3] -> 'Öneri 1 ve 3'; [1, 2, 4] -> 'Öneri 1, 2 ve 4'."""
    s = [str(r) for r in ranks]
    return "Öneri " + (s[0] if len(s) == 1 else ", ".join(s[:-1]) + " ve " + s[-1])


def summary(rob: dict | None, scen: dict | None, bt: dict | None, operator: list[dict] | None,
            rival_near: list[tuple[int, int]] = (), rival_ok_m: int = 500) -> list[str]:
    """Short sentences for the summary box, only from the numbers given."""
    out: list[str] = []
    if rob and rob["sites"]:
        always = [s["rank"] for s in rob["sites"] if s["rate"] >= 0.999]
        good = [s["rank"] for s in rob["sites"] if s["label"] == "guvenilir" and s["rank"] not in always]
        weak = [s["rank"] for s in rob["sites"] if s["label"] == "tartismali"]
        if always:
            out.append(f"{_join(always)} her denemede çıkıyor.")
        if good:
            out.append(f"{_join(good)} denemelerin çoğunda çıkıyor (güvenilir).")
        if weak:
            out.append(f"{_join(weak)} tartışmalı: önemler ya da veri biraz değişince listeden düşüyor.")
    if scen and scen.get("sites"):
        drop = [s["rank"] for s in scen["sites"] if not (s["a"] and s["b"])]
        if drop:
            out.append(f"{_join(drop)} iki senaryodan birinde düşüyor.")
        else:
            out.append("Bütün öneriler iki senaryoda da kalıyor.")
    if rival_near:
        out.append(f"{_join([r for r, _ in rival_near])}: {rival_ok_m} m içinde rakip DC var "
                   f"(en yakını {min(m for _, m in rival_near)} m).")
    if operator:
        if all(o.get("grid") is None for o in operator):
            out.append("Hiçbir öneride trafo kapasitesi bilinmiyor.")
    if bt and bt.get("later") is not None:
        if bt["later"] == 0:
            out.append("Geçmiş testinde sonradan açılan istasyon yok; test sonuç vermiyor.")
        elif bt["better_than_random"]:
            out.append("Geçmiş testinde model rastgele seçimden iyi.")
        else:
            out.append("Geçmiş testinde model rastgele seçimden iyi değil; bu sonuç olduğu gibi gösterilir.")
    return out
