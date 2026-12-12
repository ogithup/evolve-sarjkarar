"""Backtest investigation (sprint 1, defect 2). Run inside the api container:
    docker exec -w /app/api sarjkarar-api-1 python /app/tools/backtest_probe.py
For every district window: model hits vs random picks, a bootstrap p-value, and per-criterion AUC
(how well each criterion separates cells near a 'later' station from the rest)."""
from __future__ import annotations

import sys

import numpy as np

from sarjkarar.core import backtest as BT
from sarjkarar.core.rng import mulberry32
from sarjkarar.core.score import score
from sarjkarar.services import grids
from sarjkarar.services.layers import provider
from sarjkarar.settings import config

NAMES = ["trafik", "nufus", "market", "anayol", "elektrik", "rakip", "arsa"]


def auc(pos: np.ndarray, neg: np.ndarray) -> float:
    if not len(pos) or not len(neg):
        return float("nan")
    allv = np.concatenate([pos, neg])
    rank = allv.argsort().argsort() + 1.0
    # average ranks for ties
    _, inv, cnt = np.unique(allv, return_inverse=True, return_counts=True)
    sums = np.bincount(inv, weights=rank)
    rank = (sums / cnt)[inv]
    return float((rank[: len(pos)].sum() - len(pos) * (len(pos) + 1) / 2) / (len(pos) * len(neg)))


def run(district: int, rank: int, src: str, w, k: int, hit_r: float, d_min: float = 1.0, alpha: float = 0.6):
    P = provider()
    d = P.a.districts[district]
    win = d["win"][rank]
    key = grids.GridKey(district=district, lon=win["lon"], lat=win["lat"], stations=src)
    h = grids.get(key)
    g, wn = h.grid, h.win
    cfg = config()["backtest"]
    if src == "epdk":
        old, later, n_old = BT.split_seq(h.sites_xy, wn.bound, wn.W, wn.H, cfg["epdk_seq_cut"])
    else:
        O = P.ocm(h.frame.box(1.6))
        if len(O):
            x, y = h.frame.xy(O[:, 0], O[:, 1])
            O = np.column_stack([x, y, O[:, 2], O[:, 3]])
        old, later, n_old = BT.split_ocm(O, h.sites_xy, wn.bound, wn.W, wn.H, int(src[3:]))
    res = BT.run(g, np.asarray(w), later, k, d_min, alpha, hit_r, cfg["random_trials"], cfg["seed"])
    # per-criterion AUC: cells whose centre is within hit_r of a later station vs other eligible cells
    el = np.flatnonzero(g.el)
    x, y = g.xy(el)
    near = np.zeros(len(el), bool)
    if len(later):
        near = (np.hypot(x[:, None] - later[None, :, 0], y[:, None] - later[None, :, 1]) <= hit_r).any(axis=1)
    sc = score(g.crit, np.asarray(w), g.el)
    aucs = {n: auc(g.crit[i][el][near], g.crit[i][el][~near]) for i, n in enumerate(NAMES)}
    aucs["score"] = auc(sc[el][near], sc[el][~near])
    aucs["demand"] = auc(g.demand[el][near], g.demand[el][~near])
    # distance to the nearest old DC (agglomeration check): are later stations nearer to old ones than a random eligible cell?
    dold = None
    if len(old) and len(later):
        dl = np.hypot(later[:, None, 0] - old[None, :, 0], later[:, None, 1] - old[None, :, 1]).min(axis=1)
        de = np.hypot(x[:, None] - old[None, :, 0], y[:, None] - old[None, :, 1]).min(axis=1)
        dold = (float(np.median(dl)), float(np.median(de)))
    return res, len(later), float(near.mean()) if len(near) else float("nan"), aucs, dold


def variants(w):
    """name -> weights. 'rakipsiz': the rival question switched off and the rest renormalised."""
    w = np.asarray(w, float)
    nr = w.copy()
    nr[5] = 0
    return {"W0": w, "rakipsiz": nr / nr.sum()}


def main():
    P = provider()
    which = sys.argv[1] if len(sys.argv) > 1 else "W0"
    w = variants(config()["W0"])[which]
    rows = []
    for di, d in enumerate(P.a.districts):
        for rank in range(min(3, len(d.get("win", [])))):
            for src in ("epdk", "ocm2023"):
                try:
                    res, nl, share, aucs, dold = run(di, rank, src, w, 5, 0.5)
                except Exception as e:   # noqa: BLE001
                    print("skip", d["name"], rank, src, e, file=sys.stderr)
                    continue
                if nl >= 5:
                    rows.append((d["name"], rank, src, res["hits"], res["random_mean"], nl, share, aucs, dold))
    print(f"{'ilçe':16}{'pen':>4}{'kaynak':>9}{'model':>6}{'rastg':>7}{'sonra':>6}{'yakın%':>7}  AUC: " + " ".join(f"{n[:5]:>6}" for n in NAMES + ["score"]))
    for n, r, s, hit, rm, nl, sh, a, dold in rows:
        print(f"{n:16}{r:>4}{s:>9}{hit:>6}{rm:>7.2f}{nl:>6}{sh*100:>7.1f}  " + " ".join(f"{a[c]:>6.2f}" for c in NAMES + ["score"]))
    print(f"\nağırlıklar: {which} = {np.round(w, 3).tolist()}")
    print("toplam model isabeti %d, toplam rastgele beklenen %.1f (%d pencere/kaynak)" % (
        sum(r[3] for r in rows), sum(r[4] for r in rows), len(rows)))
    wins = sum(1 for r in rows if r[3] > r[4])
    ties = sum(1 for r in rows if r[3] == r[4])
    print(f"\nmodel > rastgele: {wins}/{len(rows)}  (eşit {ties})")
    for c in NAMES + ["score", "demand"]:
        v = [r[7][c] for r in rows if not np.isnan(r[7][c])]
        print(f"ort. AUC {c:9}: {np.mean(v):.3f}  (>0.5: {sum(1 for x in v if x > 0.5)}/{len(v)})")
    dd = [r[8] for r in rows if r[8]]
    if dd:
        print("eski DC'ye medyan uzaklık: sonraki istasyonlar %.2f km, rastgele uygun hücre %.2f km" % (np.mean([a for a, _ in dd]), np.mean([b for _, b in dd])))


if __name__ == "__main__":
    main()
