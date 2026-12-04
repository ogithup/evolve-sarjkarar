"""Decoder for the ANK_DATA object embedded in demo v10 (reference/demo-v10.html).

Mirrors the demo's own reader (Rd.u / Rd.s / Rd.line and the ANK module, demo lines ~1126-1165)
field by field. Used by pipeline/seed_from_demo.py (one-time seed into PostGIS) and by the
in-memory layer source used in tests. No database code here.
"""
from __future__ import annotations

import base64
import json
import math
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np


def load_ank_data(html_path: str | Path) -> dict:
    s = Path(html_path).read_text(encoding="utf-8")
    key = "const ANK_DATA = "
    i = s.index(key) + len(key)
    data, _ = json.JSONDecoder().raw_decode(s[i:])  # the literal ends with ';' -> raw_decode
    return data


class Rd:
    """LEB128 varint + zigzag reader (demo: function Rd)."""

    def __init__(self, b64: str):
        self.a = base64.b64decode(b64)
        self.p = 0

    def u(self) -> int:
        v = sh = 0
        a = self.a
        while True:
            b = a[self.p]
            self.p += 1
            v |= (b & 127) << sh
            sh += 7
            if not b & 128:
                return v

    def s(self) -> float:
        v = self.u()
        return -(v + 1) / 2 if v & 1 else v / 2

    def byte(self) -> int:
        b = self.a[self.p]
        self.p += 1
        return b

    def end(self) -> bool:
        return self.p >= len(self.a)


@dataclass
class AnkData:
    meta: dict
    districts: list[dict]
    dist_rings: list[list[np.ndarray]]
    mah: list[dict]
    mahs: list[dict]
    roads: list[dict]
    masks: list[dict]
    poi: np.ndarray          # (n, 4): lon, lat, cat, flags
    trafo: np.ndarray        # (n, 3): lon, lat, kv
    sites: list[dict]
    ocm: np.ndarray          # (n, 4): lon, lat, yr(2-digit), dc
    places: list[dict]
    pop_rows: np.ndarray     # pixel row
    pop_cols: np.ndarray     # pixel col
    pop_vals: np.ndarray     # float32 people per pixel (expm1(byte/k))
    slope: dict | None
    bus: np.ndarray
    metro: np.ndarray
    power: list[dict]
    land: list[dict]
    kgm: list[dict]
    kgml: list[dict]
    oo: list[dict]
    extra: dict = field(default_factory=dict)


def decode(D: dict) -> AnkData:
    LON0, LAT0, Q = D["meta"]["origin"]
    b = D["b64"]

    def line(r: Rd) -> np.ndarray:
        n = r.u()
        out = np.empty((n, 2))
        x = y = 0.0
        for k in range(n):
            x += r.s()
            y += r.s()
            out[k, 0] = LON0 + x / Q
            out[k, 1] = LAT0 + y / Q
        return out

    def rings(r: Rd) -> list[np.ndarray]:
        return [line(r) for _ in range(r.u())]

    r = Rd(b["dist"])
    dist_rings = [rings(r) for _ in D["districts"]]

    r = Rd(b["mah"]); n = r.u()
    mah = []
    for i in range(n):
        d = r.u()
        mah.append(dict(d=d, rings=rings(r), name=D["mah_names"][i], pop=D["mah_pop"][i], off=0))

    mahs = []
    if b.get("mahs"):
        r = Rd(b["mahs"]); n = r.u()
        for i in range(n):
            d = r.u()
            mahs.append(dict(d=d, rings=rings(r), name=D["mahs_names"][i], pop=D["mahs_pop"][i], off=D["mahs_off"][i]))

    roads = []
    r = Rd(b["roads"])
    while not r.end():
        code = r.u()
        roads.append(dict(cls=code & 3, acc=code >> 2 & 1, lanes=code >> 3, pts=line(r)))

    def pts_of(key: str) -> np.ndarray:
        if not b.get(key):
            return np.zeros((0, 2))
        r = Rd(b[key]); n = r.u()
        o = np.empty((n, 2)); x = y = 0.0
        for i in range(n):
            x += r.s(); y += r.s()
            o[i] = (LON0 + x / Q, LAT0 + y / Q)
        return o

    bus, metro = pts_of("bus"), pts_of("metro")

    power = []
    if b.get("power"):
        r = Rd(b["power"])
        while not r.end():
            kind = r.u(); kv = r.u()
            power.append(dict(kind=kind, kv=kv, pts=line(r)))

    land = []
    if b.get("land"):
        r = Rd(b["land"])
        while not r.end():
            kind = r.u()
            land.append(dict(kind=kind, pts=line(r)))

    kgm = []
    if b.get("kgm"):
        r = Rd(b["kgm"]); n = r.u()
        for i in range(n):
            lon = LON0 + r.u() / Q; lat = LAT0 + r.u() / Q
            v = [r.u() for _ in range(6)]
            f = r.u(); rm = r.u()
            kgm.append(dict(lon=lon, lat=lat, v=v, kind=f & 7, bad=f >> 3 & 1, oto=f >> 4 & 1, rm=rm,
                            road=D["kgm_road"][i]))

    kgml = []
    if b.get("kgml"):
        r = Rd(b["kgml"])
        while not r.end():
            code = r.u()
            kgml.append(dict(cls=code & 7, oto=code >> 3 & 1, pts=line(r)))

    oo = []
    if b.get("oo"):
        r = Rd(b["oo"]); n = r.u()
        for i in range(n):
            oo.append(dict(lon=LON0 + r.u() / Q, lat=LAT0 + r.u() / Q, m=r.u(), name=D["oo_names"][i]))

    masks = []
    r = Rd(b["mask"])
    while not r.end():
        kind = r.u()
        masks.append(dict(kind=kind, rings=rings(r)))

    r = Rd(b["poi"]); n = r.u()
    poi = np.empty((n, 4)); x = y = 0.0
    for i in range(n):
        x += r.s(); y += r.s()
        poi[i] = (LON0 + x / Q, LAT0 + y / Q, r.u(), r.u())

    r = Rd(b["trafo"]); n = r.u()
    trafo = np.array([(LON0 + r.u() / Q, LAT0 + r.u() / Q, r.u()) for _ in range(n)]).reshape(-1, 3)

    r = Rd(b["st"]); n = r.u()
    sites = []
    for i in range(n):
        lon = LON0 + r.u() / Q; lat = LAT0 + r.u() / Q; f = r.u()
        sites.append(dict(lon=lon, lat=lat, dc=f & 1, pub=f >> 1 & 1, green=f >> 2 & 1, odd=f >> 3 & 1,
                          kw=r.u(), ndc=r.u(), nac=r.u(), n=r.u(), seq=r.u(), dy=r.u(),
                          name=D["site_names"][i], brand=D["site_brands"][i], addr=D["site_addr"][i],
                          no=D["site_no"][i], sock=D["site_sock"][i]))

    r = Rd(b["ocm"]); n = r.u()
    ocm = np.array([(LON0 + r.u() / Q, LAT0 + r.u() / Q, r.u(), r.u()) for _ in range(n)]).reshape(-1, 4)

    r = Rd(b["place"]); n = r.u()
    places = []
    for i in range(n):
        places.append(dict(lon=LON0 + r.u() / Q, lat=LAT0 + r.u() / Q, type=r.u(), d=r.u(), name=D["place_names"][i]))

    pg = D["meta"]["pop_grid"]
    npx = D["meta"]["counts"]["pop_pixels"]
    rows = np.empty(npx, np.int32); cols = np.empty(npx, np.int32); vals = np.empty(npx, np.float32)
    r = Rd(b["pop"]); idx = 0; q = 0; nc = pg["nc"]; kq = pg["k"]
    while not r.end():
        idx += r.u()
        ln = r.u()
        for _ in range(ln):
            row = idx // nc
            rows[q] = row; cols[q] = idx - row * nc
            vals[q] = math.expm1(r.byte() / kq)
            q += 1; idx += 1
    rows, cols, vals = rows[:q], cols[:q], vals[:q]

    slope = None
    if D.get("slope"):
        sl = D["slope"]
        bits = np.zeros(sl["nc"] * sl["nr"], np.uint8)
        r = Rd(sl["b64"]); i = 0; v = 0
        while not r.end():
            ln = r.u()
            if v:
                bits[i:i + ln] = 1
            i += ln
            v ^= 1
        slope = {k: sl[k] for k in ("x0", "y0", "sx", "sy", "nc", "nr", "limit_percent", "share_percent")}
        slope["bits"] = bits

    return AnkData(meta=D["meta"], districts=D["districts"], dist_rings=dist_rings, mah=mah, mahs=mahs,
                   roads=roads, masks=masks, poi=poi, trafo=trafo, sites=sites, ocm=ocm, places=places,
                   pop_rows=rows, pop_cols=cols, pop_vals=vals, slope=slope, bus=bus, metro=metro,
                   power=power, land=land, kgm=kgm, kgml=kgml, oo=oo)
