"""Güven screen (#73): how sure are we about the 5 Yer seç suggestions? Pure NumPy, no I/O.

Robustness = the suggestions are picked again many times with slightly different inputs (weights moved
by up to ±40 %, criterion values with 10 % noise, another cell size). A suggestion that comes back nearly
every time is reliable. The summary sentences are built only from the numbers passed in.
"""
from __future__ import annotations

import numpy as np

TESTS = ("weights_40", "data_error", "cell_size", "scenario")
COMPASS = ("K", "KD", "D", "GD", "G", "GB", "B", "KB")     # clockwise from north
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


def blend(wa, wb, steps: int) -> list[np.ndarray]:
    """`steps` weight sets from preset A to preset B: (1 - t) wa + t wb, t = 0 ... 1."""
    wa, wb = np.asarray(wa, np.float64), np.asarray(wb, np.float64)
    return [(1 - t) * wa + t * wb for t in np.linspace(0, 1, steps)]


def short_names(names: list[str], xy) -> list[str]:
    """Neighbourhood without "Mah."; a repeated name gets the compass direction from its first use."""
    out: list[str] = []
    first: dict[str, tuple[float, float]] = {}
    for q, raw in enumerate(names):
        base = (raw or "").removesuffix(" Mah.").strip() or f"Öneri {q + 1}"
        name = base
        if base in first:
            dx, dy = xy[q][0] - first[base][0], xy[q][1] - first[base][1]
            side = COMPASS[int(np.round(np.degrees(np.arctan2(dx, dy)) / 45)) % 8]
            name, n = f"{base} ({side})", 2
            while name in out:
                name, n = f"{base} ({side} {n})", n + 1
        else:
            first[base] = (xy[q][0], xy[q][1])
        out.append(name)
    return out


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
        by = {t: hits[t][q] / runs[t] for t in tests}
        sites.append({"rank": q + 1, "rate": round(rate, 3), "label": label(rate, good, mid),
                      "by_test": {t: round(v, 3) for t, v in by.items()},
                      "by_test_label": {t: label(v, good, mid) for t, v in by.items()}})
    counts = {k: sum(1 for s in sites if s["label"] == k) for k in LABELS}
    return {"tests": tests, "runs": {t: runs[t] for t in tests}, "sites": sites, "counts": counts,
            "thresholds": {"good": good, "mid": mid}}


# --- "İlk kurulacak yer": how often each suggestion comes out first in the trust runs ---

def money_factors(span: float, n: int, rng) -> dict:
    """One run's money moves, each U(1 - span, 1 + span): tariff, energy cost and investment cost are the same for
    every suggestion of the run; the daily sessions factor is drawn for each suggestion."""
    f = {k: float(rng.uniform(1 - span, 1 + span)) for k in ("tariff", "energy", "capex")}
    f["sessions"] = rng.uniform(1 - span, 1 + span, n)
    return f


def winner_by_score(kept_mask, scores) -> int:
    """Index of the best score among the suggestions that stayed in the list; -1 when none stayed.
    A tie goes to the smaller index."""
    ok = np.flatnonzero(np.asarray(kept_mask, bool))
    if not len(ok):
        return -1
    return int(ok[int(np.argmax(np.asarray(scores, np.float64)[ok]))])


def largest_remainder(shares, total: int = 100, priority=None) -> list[int]:
    """Whole numbers that add up to `total` (largest remainder); all zero when every share is zero.
    Equal remainders go to the smaller `priority` (default: the smaller index)."""
    x = np.asarray(shares, np.float64) * total
    if not len(x) or x.sum() <= 0:
        return [0] * len(x)
    base = np.floor(x + 1e-9).astype(int)
    left = total - int(base.sum())
    pri = list(range(len(x))) if priority is None else list(priority)
    for q in sorted(range(len(x)), key=lambda q: (-(x[q] - base[q]), pri[q]))[:max(left, 0)]:
        base[q] += 1
    return base.tolist()


def first_rates(winners: list[int], scores, n: int, margin: int) -> dict:
    """winners[run] = index of the suggestion that came out first (-1: none stayed, the run is not counted);
    scores[run][q] = the suggestion's score in that run. Order: win rate, then mean score, then smaller number."""
    scores = np.asarray(scores, np.float64).reshape(-1, n) if n else np.zeros((0, 0))
    won = [w for w in winners if w >= 0]
    runs = len(won)
    count = np.bincount(won, minlength=n) if runs else np.zeros(n, int)
    rate = count / runs if runs else np.zeros(n)
    mean = scores.mean(axis=0) if len(scores) else np.zeros(n)
    order = sorted(range(n), key=lambda q: (-count[q], -mean[q], q))
    pct = largest_remainder(rate, 100, [order.index(q) for q in range(n)])      # a tie never puts a lower one above the first
    close = runs > 0 and n > 1 and pct[order[0]] - pct[order[1]] < margin
    return {"runs": runs, "order": [q + 1 for q in order], "close": bool(close), "close_margin": margin,
            "sites": [{"rank": q + 1, "win_rate": round(float(rate[q]), 3), "percent": pct[q],
                       "mean_score": round(float(mean[q]), 1)} for q in range(n)]}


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
