"""The 7 questions on a regular grid (demo ANK.base + ANK.grid). Pure NumPy, no I/O.

Numerics follow the demo: values are stored as float32 (the demo's Float32Array) and sums run
in float64 in the demo's order, so results match the JavaScript to float32 precision.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np

from . import inner as IN
from .geom import disk, fill_rings, nearest_dist
from .params import NK, CoreParams

F32 = np.float32
PW = np.array([0, 5, 2, 1, 1, 1, 0, 0, 1, 1], dtype=np.float64)   # POI weight by category
TW = (0.0, 0.55, 0.78, 1.0)                                       # traffic weight by road class
HOST_CATS = (6, 7, 9)                                             # parking, fuel, motorway services


@dataclass
class Base:
    """Station-independent part of a grid (cached per window + cell size)."""
    c: float
    nx: int
    ny: int
    n: int
    inside: np.ndarray
    mask: np.ndarray
    mah: np.ndarray
    crit: list[np.ndarray]
    pop: np.ndarray
    conf: np.ndarray
    n_in: int
    road_d: np.ndarray            # (4, n) demo roadDist outputs, kept for explanations / charger rule
    available: list[bool]
    warnings: list[str]
    parts: dict = field(default_factory=dict)     # sub-values (0..1, NaN = no data) of the criteria with extra layers


@dataclass
class Grid:
    cell_m: int
    c: float
    nx: int
    ny: int
    n: int
    inside: np.ndarray
    mask: np.ndarray
    el: np.ndarray
    crit: np.ndarray              # (7, n) float32, 0..1
    demand: np.ndarray            # float32, sums to 1
    pop: np.ndarray               # float32 share of people
    conf: np.ndarray
    mah: np.ndarray
    gain0: np.ndarray
    gmax: float
    people: float
    n_in: int
    n_el: int
    stations: np.ndarray
    road_d: np.ndarray
    available: list[bool]
    warnings: list[str] = field(default_factory=list)
    offset: tuple[float, float] = (0.0, 0.0)
    parts: dict = field(default_factory=dict)

    def xy(self, i):
        i = np.asarray(i)
        return (i % self.nx + 0.5) * self.c + self.offset[0], (i // self.nx + 0.5) * self.c + self.offset[1]

    def at(self, x: float, y: float) -> int:
        ix = math.floor((x - self.offset[0]) / self.c)
        iy = math.floor((y - self.offset[1]) / self.c)
        return -1 if ix < 0 or iy < 0 or ix >= self.nx or iy >= self.ny else iy * self.nx + ix


def dims(W: float, H: float, cell_m: int) -> tuple[float, int, int]:
    c = cell_m / 1000
    return c, _jsround(W / c), _jsround(H / c)


def _jsround(v: float) -> int:
    return math.floor(v + 0.5)


# ---------------------------------------------------------------- road distances (demo roadDist)

def _road_segments(win, BS: float, BO: float):
    seg = []
    for cls, acc, pts in win.roads:
        if not cls:
            continue
        code = cls | (acc << 2)
        p = np.asarray(pts, dtype=np.float64)
        if len(p) < 2:
            continue
        a, b = p[:-1], p[1:]
        seg.append(np.column_stack([a, b, np.full(len(a), code, np.float64)]))
    if not seg:
        return np.zeros((0, 5)), np.zeros((0, 4), np.int64)
    S64 = np.vstack(seg)
    nbx = math.ceil((win.W + 2 * BO) / BS)
    nby = math.ceil((win.H + 2 * BO) / BS)
    # bin rectangles from float64 coordinates, clipped like the demo
    x0 = np.maximum(0, np.floor((np.minimum(S64[:, 0], S64[:, 2]) + BO) / BS)).astype(np.int64)
    x1 = np.minimum(nbx - 1, np.floor((np.maximum(S64[:, 0], S64[:, 2]) + BO) / BS)).astype(np.int64)
    y0 = np.maximum(0, np.floor((np.minimum(S64[:, 1], S64[:, 3]) + BO) / BS)).astype(np.int64)
    y1 = np.minimum(nby - 1, np.floor((np.maximum(S64[:, 1], S64[:, 3]) + BO) / BS)).astype(np.int64)
    keep = (x0 <= x1) & (y0 <= y1)
    S32 = S64[keep].astype(F32).astype(np.float64)       # demo stores segments in a Float32Array
    return S32, np.column_stack([x0, x1, y0, y1])[keep]


def road_dist(win, xs: np.ndarray, ys: np.ndarray) -> np.ndarray:
    """(4, n): out[1..3] nearest road of class 1..3, out[0] nearest accessible main road (cls >= 2).

    Reproduces the demo's ring search over 250 m bins including its early stop, so that the far
    values (> 1.5 km), which the demo does not search exhaustively, also match.
    """
    BS, BO = win.road_bin, win.road_buffer
    S, bins = _road_segments(win, BS, BO)
    n = len(xs)
    out = np.full((4, n), 9.0)
    if len(S) == 0:
        return out
    cls = S[:, 4].astype(np.int64) & 3
    acc_main = ((S[:, 4].astype(np.int64) & 4) > 0) & (cls >= 2)
    bx0 = np.floor((xs + BO) / BS).astype(np.int64)
    by0 = np.floor((ys + BO) / BS).astype(np.int64)
    key = by0 * 100000 + bx0
    order = np.argsort(key, kind="stable")
    ks = key[order]
    starts = np.flatnonzero(np.r_[True, ks[1:] != ks[:-1]])
    ends = np.r_[starts[1:], len(ks)]
    ax, ay = S[:, 0], S[:, 1]
    vx, vy = S[:, 2] - ax, S[:, 3] - ay
    ll = vx * vx + vy * vy
    chans = [acc_main, cls == 1, cls == 2, cls == 3]
    for s, e in zip(starts, ends):
        idx = order[s:e]
        bx, by = bx0[idx[0]], by0[idx[0]]
        dx = np.maximum(0, np.maximum(bins[:, 0] - bx, bx - bins[:, 1]))
        dy = np.maximum(0, np.maximum(bins[:, 2] - by, by - bins[:, 3]))
        ring = np.maximum(dx, dy)
        cand = np.flatnonzero(ring <= 10)
        if len(cand) == 0:
            continue
        rc = ring[cand]
        x = xs[idx][:, None]
        y = ys[idx][:, None]
        cax, cay, cvx, cvy, cl = ax[cand], ay[cand], vx[cand], vy[cand], ll[cand]
        with np.errstate(invalid="ignore", divide="ignore"):
            t = np.where(cl > 0, ((x - cax) * cvx + (y - cay) * cvy) / np.where(cl > 0, cl, 1), 0.0)
        t = np.clip(t, 0, 1)
        d = np.hypot(x - cax - t * cvx, y - cay - t * cvy)            # (m, C)
        # f[ch][k] = min distance among segments of that channel with ring <= k
        f = np.full((4, len(idx), 11), 9.0)
        for ch in range(4):
            sel = chans[ch][cand]
            if not sel.any():
                continue
            dd = d[:, sel]
            rr = rc[sel]
            for k in range(11):
                m = rr == k
                if m.any():
                    f[ch, :, k] = dd[:, m].min(axis=1)
            f[ch] = np.minimum.accumulate(f[ch], axis=1)
        res = f[:, :, 10].copy()
        done = np.zeros(len(idx), bool)
        for k in range(11):
            lim = k * BS
            cond = ((lim >= 1.5) | ((f[1, :, k] <= lim) & (f[2, :, k] <= lim) & (f[3, :, k] <= lim))) & (f[0, :, k] <= lim)
            hit = cond & ~done
            if hit.any():
                res[:, hit] = f[:, hit, k]
                done |= hit
        out[:, idx] = res
    return out


# ---------------------------------------------------------------- distance -> value

def _full(v: np.ndarray, ins: np.ndarray, n: int) -> np.ndarray:
    """A value known for the cells `ins` as an array over all n cells (NaN elsewhere)."""
    out = np.full(n, np.nan, F32)
    out[ins] = v
    return out


def _dist_value(d: np.ndarray, kind: str, scale: float, p: CoreParams) -> np.ndarray:
    if p.distance_fn == "fuzzy" and p.fuzzy and kind in p.fuzzy:
        a, b = p.fuzzy[kind]
        return np.clip((b - d) / (b - a), 0.0, 1.0) if b > a else (d <= a).astype(np.float64)
    return np.exp(-d / scale)


# ---------------------------------------------------------------- base (demo ANK.base)

def build_base(win, cell_m: int, p: CoreParams | None = None, offset: tuple[float, float] = (0.0, 0.0)) -> Base:
    p = p or CoreParams()
    c, nx, ny = dims(win.W, win.H, cell_m)
    n = nx * ny
    ox, oy = offset

    def shift(rings):
        if ox == 0 and oy == 0:
            return rings
        return [r - np.array([ox, oy]) for r in rings]

    inside = np.zeros(n, np.uint8)
    inside[fill_rings(shift(win.bound), nx, ny, c)] = 1
    n_in = int(inside.sum())
    mah = np.zeros(n, np.uint16)
    for q, m in enumerate(win.mah):
        idx = np.asarray(fill_rings(shift(m.rings), nx, ny, c), np.int64)
        if len(idx):
            idx = idx[inside[idx] == 1]
            mah[idx] = q + 1
    xs_all = (np.arange(n) % nx + 0.5) * c + ox
    ys_all = (np.arange(n) // nx + 0.5) * c + oy
    for _ in range(2):  # two passes: unlabelled cells take a 4-neighbour's label
        add = []
        for i in np.flatnonzero((inside == 1) & (mah == 0)):
            x = i % nx
            v = ((x > 0 and mah[i - 1]) or (x < nx - 1 and mah[i + 1]) or (i >= nx and mah[i - nx])
                 or (i < n - nx and mah[i + nx]))
            if v:
                add.append((i, v))
        for i, v in add:
            mah[i] = v
    if win.places:
        rest = np.flatnonzero((inside == 1) & (mah == 0))
        if len(rest):
            P = np.array([(pp[0], pp[1]) for pp in win.places])
            d2 = (P[None, :, 0] - xs_all[rest, None]) ** 2 + (P[None, :, 1] - ys_all[rest, None]) ** 2
            mah[rest] = len(win.mah) + 1 + d2.argmin(axis=1)

    mask = np.zeros(n, np.uint8)
    pr = p.mask_priority
    for kind, rings in win.masks:
        for i in fill_rings(shift(rings), nx, ny, c):
            if inside[i] and (not mask[i] or pr.get(kind, 0) > pr.get(int(mask[i]), 0)):
                mask[i] = kind
    if win.slope_at is not None:
        cand = np.flatnonzero((inside == 1) & (mask == 0))
        if len(cand):
            hit = np.asarray(win.slope_at(xs_all[cand], ys_all[cand]), bool)
            mask[cand[hit]] = 3

    crit = [np.zeros(n, F32) for _ in range(NK)]
    nuf, mar = crit[1], crit[2]
    pop = np.zeros(n, F32)
    cnt = np.zeros(n, np.float64)
    park = np.zeros(n, F32)

    # population: each pixel is spread over the 0.4 km disc around its cell (float32 accumulation)
    if len(win.pop_pv):
        dk = disk(0.4, c)
        px, py, pv = win.pop_px - ox, win.pop_py - oy, np.asarray(win.pop_pv, F32)
        ix = np.floor(px / c).astype(np.int64)
        iy = np.floor(py / c).astype(np.int64)
        xx = ix[:, None] + dk[None, :, 0]
        yy = iy[:, None] + dk[None, :, 1]
        ok = (xx >= 0) & (yy >= 0) & (xx < nx) & (yy < ny)
        np.add.at(nuf, (yy * nx + xx)[ok], np.broadcast_to(pv[:, None], ok.shape)[ok])
        # 3 x 3 sub-samples of each pixel go to the cell they fall in (demo cellAt), pixel by pixel
        pw3, ph3 = win.pop_pw / 3, win.pop_ph / 3
        tg, vl = [], []
        for sy in (-1, 0, 1):
            for sx in (-1, 0, 1):
                qx = np.floor((px + sx * pw3) / c).astype(np.int64)
                qy = np.floor((py + sy * ph3) / c).astype(np.int64)
                good = (qx >= 0) & (qy >= 0) & (qx < nx) & (qy < ny)
                tg.append(np.where(good, qy * nx + qx, -1))
                vl.append(pv.astype(np.float64) / 9)
        tg = np.stack(tg, axis=1).ravel()      # (pixel, sub-sample) order, as in the demo
        vl = np.stack(vl, axis=1).ravel()
        keep = tg >= 0
        _acc32(pop, tg[keep], vl[keep])

    # POI: market sum, POI count for data confidence, parking/fuel proximity for the land question
    if len(win.poi):
        R2 = 0.16
        m4, m5 = math.ceil(0.4 / c), math.ceil(0.5 / c)
        P = win.poi
        cats = P[:, 2].astype(np.int64)
        host = np.isin(cats, HOST_CATS)
        mi = np.where(host, m5, m4)
        offs = np.arange(-m5, m5 + 1)
        DY, DX = np.meshgrid(offs, offs, indexing="ij")          # dy outer, dx inner (demo loop order)
        DX, DY = DX.ravel(), DY.ravel()
        pxs, pys = P[:, 0] - ox, P[:, 1] - oy
        ixp = np.floor(pxs / c).astype(np.int64)
        iyp = np.floor(pys / c).astype(np.int64)
        xx = ixp[:, None] + DX[None, :]
        yy = iyp[:, None] + DY[None, :]
        ok = ((xx >= 0) & (yy >= 0) & (xx < nx) & (yy < ny)
              & (np.abs(DX)[None, :] <= mi[:, None]) & (np.abs(DY)[None, :] <= mi[:, None]))
        d2 = ((xx + 0.5) * c - pxs[:, None]) ** 2 + ((yy + 0.5) * c - pys[:, None]) ** 2
        ii = yy * nx + xx
        w = np.broadcast_to(PW[cats][:, None], d2.shape)
        inr = ok & (d2 <= R2)
        np.add.at(cnt, ii[inr], 1.0)
        wm = inr & (w > 0)
        u = 1 - d2 / R2
        _acc32(mar, ii[wm], (w * u * u)[wm])
        hp = ok & host[:, None] & (d2 <= 0.25)
        np.maximum.at(park, ii[hp], np.exp(-d2[hp] / 0.08).astype(F32))

    ins = np.flatnonzero(inside == 1)
    xs, ys = xs_all[ins], ys_all[ins]
    rd = np.full((4, n), 9.0)
    rd[:, ins] = road_dist(win, xs, ys)
    out = rd[:, ins]
    tr = np.maximum.reduce([TW[k] * _dist_value(out[k], "trafik", 0.28, p) for k in (1, 2, 3)])
    ay = _dist_value(out[0], "anayol", 0.5, p)
    dtr = nearest_dist(xs, ys, win.trafo[:, :2] if len(win.trafo) else None)
    el = _dist_value(dtr, "elektrik", 0.6, p)
    parts: dict = {}
    if p.inner:
        # the extra layers inside four criteria; a part without data drops out, so an empty layer leaves the old value
        tr, pt = IN.traffic(win, xs, ys, tr, p.inner)
        parts |= pt
        ay, pt = IN.main_road(win, xs, ys, ay, p.inner)
        parts |= pt
        el, pt = IN.electricity(win, xs, ys, el, lambda: _dist_value(IN.polyline_dist(xs, ys, win.power), "elektrik", 0.6, p), p.inner)
        parts |= pt
    crit[0][ins] = tr
    crit[3][ins] = ay
    crit[4][ins] = el
    parts = {k: _full(v, ins, n) for k, v in parts.items()}
    conf = np.zeros(n, F32)
    conf[ins] = np.clip(0.35 + 0.4 * np.minimum(1, cnt[ins] / 25) + 0.25 * np.exp(-out[0] / 0.6), 0, 1)

    def mm(v):
        vv = v[ins].astype(np.float64)
        lo, hi = vv.min(), vv.max()
        return lo, (hi - lo) or 1.0

    ma, na = mm(mar), mm(nuf)
    crit[6][ins] = 1 - (0.55 * (mar[ins] - ma[0]) / ma[1] + 0.4 * (nuf[ins] - na[0]) / na[1]) + 0.45 * park[ins]

    # ONFR-07: a missing layer must not crash the run; its question is switched off instead
    available = [True] * NK
    warnings: list[str] = []
    miss = set(win.missing)
    if not any(r[0] for r in win.roads) or "roads" in miss:
        available[0] = available[3] = False
        warnings.append("roads")
    if not len(win.pop_pv) or "pop" in miss:
        available[1] = False
        warnings.append("pop")
    if not len(win.poi) or "poi" in miss:
        available[2] = False
        warnings.append("poi")
    if not len(win.trafo) or "trafo" in miss:
        available[4] = False
        warnings.append("trafo")
    if ("pop" in warnings) and ("poi" in warnings):
        available[6] = False
    return Base(c=c, nx=nx, ny=ny, n=n, inside=inside, mask=mask, mah=mah, crit=crit, pop=pop, conf=conf,
                n_in=n_in, road_d=rd, available=available, warnings=warnings, parts=parts)


def _acc32(arr: np.ndarray, idx: np.ndarray, val: np.ndarray) -> None:
    """arr[idx[k]] = float32(arr[idx[k]] + val[k]) sequentially (JS Float32Array `+=`)."""
    if len(idx) == 0:
        return
    # group-free exact emulation: a Python loop over float64 values, rounded each step
    a = arr.astype(np.float64)
    f32 = np.float32
    al = a.tolist()
    for i, v in zip(idx.tolist(), val.tolist()):
        al[i] = float(f32(al[i] + v))
    arr[:] = np.asarray(al, dtype=F32)


# ---------------------------------------------------------------- grid (demo ANK.grid)

def build_grid(win, cell_m: int, base: Base | None = None, p: CoreParams | None = None,
               stations: np.ndarray | None = None, field_masks: list[tuple[float, float]] | None = None,
               offset: tuple[float, float] = (0.0, 0.0)) -> Grid:
    p = p or CoreParams()
    b = base or build_base(win, cell_m, p, offset)
    c, nx, ny, n = b.c, b.nx, b.ny, b.n
    sts = win.dc_pub if stations is None else stations
    sts = np.asarray(sts, np.float64).reshape(-1, 3) if len(sts) else np.zeros((0, 3))
    inside = b.inside
    mask = b.mask.copy()
    ox, oy = offset
    if field_masks:
        for fx, fy in field_masks:
            ix, iy = math.floor((fx - ox) / c), math.floor((fy - oy) / c)
            if 0 <= ix < nx and 0 <= iy < ny and inside[iy * nx + ix]:
                mask[iy * nx + ix] = 4
    ins = np.flatnonzero(inside == 1)
    xs = (ins % nx + 0.5) * c + ox
    ys = (ins // nx + 0.5) * c + oy
    ddc = nearest_dist(xs, ys, sts[:, :2] if len(sts) else None)
    if p.mask_near_dc_km:
        near = ins[(ddc < p.mask_near_dc_km) & (mask[ins] == 0)]
        mask[near] = 6
    el = ((inside == 1) & (mask == 0)).astype(np.uint8)
    crit = np.zeros((NK, n), F32)
    for k in range(NK):
        if k != 5:
            crit[k] = b.crit[k]
    rk = np.minimum(1, ddc / 1.5)
    if p.distance_fn == "fuzzy" and p.fuzzy and "rakip" in p.fuzzy:
        a0, b0 = p.fuzzy["rakip"]
        rk = np.clip((ddc - a0) / (b0 - a0), 0, 1)
    if p.rival_ac_share and len(win.ac_pub):
        dac = nearest_dist(xs, ys, win.ac_pub[:, :2])
        rk = (1 - p.rival_ac_share) * rk + p.rival_ac_share * np.minimum(1, dac / 1.5)
    parts = dict(b.parts)
    parts["rakip.dc"] = _full(rk, ins, n)
    if p.inner and len(win.unreg):
        # chargers EPDK does not list count as a weaker rival (same 1.5 km scale as the EPDK rival)
        du = nearest_dist(xs, ys, win.unreg[:, :2])
        ru = np.minimum(1, du / 1.5)
        parts["rakip.unreg"] = _full(ru, ins, n)
        w5 = p.inner["rakip"]
        rk = (w5["dc"] * rk + w5["unreg"] * ru) / (w5["dc"] + w5["unreg"])
    crit[5][ins] = rk
    available = list(b.available)
    warnings = list(b.warnings)
    if not len(sts):
        available[5] = False
        warnings.append("stations")
    for k in range(NK):
        v = crit[k]
        vv = v[ins].astype(np.float64)
        lo, hi = (vv.min(), vv.max()) if len(vv) else (0.0, 0.0)
        out = np.zeros(n, np.float64)
        out[ins] = (vv - lo) / ((hi - lo) or 1)
        crit[k] = out.astype(F32)
        if not available[k]:
            crit[k] = 0
    pop = b.pop.copy()
    dem = np.zeros(n, F32)
    use = (inside == 1) & (mask != 1)
    pt = _seqsum(pop[use])                       # demo: sequential double sum in index order
    c0, c1, c2 = (crit[k][use].astype(np.float64) for k in (0, 1, 2))
    dem[use] = (0.5 * c1 + 0.3 * c2 + 0.2 * c0).astype(F32)
    dt = _seqsum(dem[use])
    pop[~use] = 0
    dem = (dem.astype(np.float64) / (dt or 1)).astype(F32)
    pop = (pop.astype(np.float64) / (pt or 1)).astype(F32)
    cd = disk(p.cover_r, c)
    gain0 = np.zeros(n, F32)
    gmax = 0.0
    eli = np.flatnonzero(el)
    if len(eli):
        xx = (eli % nx)[:, None] + cd[None, :, 0]
        yy = (eli // nx)[:, None] + cd[None, :, 1]
        ok = (xx >= 0) & (yy >= 0) & (xx < nx) & (yy < ny)
        vals = np.where(ok, dem[np.clip(yy, 0, ny - 1) * nx + np.clip(xx, 0, nx - 1)].astype(np.float64), 0.0)
        s = _rowseqsum(vals)
        gain0[eli] = s.astype(F32)
        gmax = float(s.max())
    return Grid(cell_m=cell_m, c=c, nx=nx, ny=ny, n=n, inside=inside, mask=mask, el=el, crit=crit,
                demand=dem, pop=pop, conf=b.conf, mah=b.mah, gain0=gain0, gmax=gmax or 1.0, people=pt,
                n_in=b.n_in, n_el=int(el.sum()), stations=sts, road_d=b.road_d, available=available,
                warnings=warnings, offset=offset, parts=parts)


def _seqsum(v: np.ndarray) -> float:
    """Left-to-right float64 sum (the JS loop), not NumPy's pairwise sum."""
    s = 0.0
    for x in np.asarray(v, np.float64).tolist():
        s += x
    return s


def _rowseqsum(m: np.ndarray) -> np.ndarray:
    """Row-wise left-to-right float64 sum."""
    s = np.zeros(m.shape[0])
    for j in range(m.shape[1]):
        s = s + m[:, j]
    return s
