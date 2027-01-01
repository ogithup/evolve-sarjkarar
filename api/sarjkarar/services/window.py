"""Build a core WindowData from any LayerProvider (PostGIS or the demo seed) in a chosen frame."""
from __future__ import annotations

import numpy as np

from ..core.window import Neighbourhood, WindowData
from .frames import KYD, Frame, kxd


def build_window(prov, di: int, lon_c: float, lat_c: float, frame_kind: str = "epsg5255",
                 W: float = 6.4, H: float = 5.2, neighbourhood_src: str = "seffaf",
                 missing: tuple[str, ...] = ()) -> tuple[WindowData, Frame]:
    fr = Frame(frame_kind, lon_c, lat_c, W, H)
    b0, b06, b16, b3 = fr.box(0), fr.box(0.6), fr.box(1.6), fr.box(3)
    d = prov.district(di)
    bound = [fr.pts(r) for r in d["rings"]]
    roads = [] if "roads" in missing else [(cls, acc, fr.pts(p)) for cls, acc, p in prov.roads(b3)]
    road_lanes = [] if "roads" in missing or not hasattr(prov, "road_lanes") else prov.road_lanes(b3)
    masks = [(k, [fr.pts(r) for r in rings]) for k, rings in prov.masks(b0)]
    mah = [Neighbourhood(name=m["name"] + " Mah.", pop=m.get("pop"), off=m.get("off", 0),
                         rings=[fr.pts(r) for r in m["rings"]])
           for m in prov.neighbourhoods(di, b0, neighbourhood_src)]
    places = []
    for p in prov.places(di, b0):
        x, y = fr.xy(p["lon"], p["lat"])
        places.append((float(x), float(y), p["name"]))
    poi = prov.poi(b06) if "poi" not in missing else np.zeros((0, 4))
    if len(poi):
        x, y = fr.xy(poi[:, 0], poi[:, 1])
        poi = np.column_stack([x, y, poi[:, 2], poi[:, 3]])
    tr = prov.trafo(b3) if "trafo" not in missing else np.zeros((0, 3))
    if len(tr):
        x, y = fr.xy(tr[:, 0], tr[:, 1])
        tr = np.column_stack([x, y, tr[:, 2]])
    sites = prov.sites(b16) if "stations" not in missing else []
    dc = [(s["lon"], s["lat"], s["kw"]) for s in sites if s["dc"] and s["pub"]]
    ac = [(s["lon"], s["lat"]) for s in sites if s["pub"] and not s["dc"]]
    dc_pub = np.zeros((0, 3))
    if dc:
        a = np.array(dc)
        x, y = fr.xy(a[:, 0], a[:, 1])
        dc_pub = np.column_stack([x, y, a[:, 2]])
    ac_pub = np.zeros((0, 2))
    if ac:
        a = np.array(ac)
        x, y = fr.xy(a[:, 0], a[:, 1])
        ac_pub = np.column_stack([x, y])
    pp = prov.pop_pixels(fr.box(0.45)) if "pop" not in missing else None
    if pp is not None and len(pp["lon"]):
        px, py = fr.xy(pp["lon"], pp["lat"])
        pv = np.asarray(pp["val"], np.float32)
        pw, ph = pp["sx"] * kxd(lat_c), pp["sy"] * KYD
    else:
        px = py = np.zeros(0)
        pv = np.zeros(0, np.float32)
        pw = ph = 0.1

    def slope_at(xs, ys):
        lon, lat = fr.lonlat(xs, ys)
        return prov.slope_at(lon, lat)

    extra = _extra_layers(prov, fr, b3, b16, sites)
    win = WindowData(name=d["name"], W=W, H=H, bound=bound, roads=roads, masks=masks, poi=poi, trafo=tr,
                     dc_pub=dc_pub, ac_pub=ac_pub, pop_px=np.asarray(px), pop_py=np.asarray(py), pop_pv=pv,
                     pop_pw=pw, pop_ph=ph, mah=mah, places=places,
                     slope_at=slope_at if prov.has_slope() else None, lonlat=fr.lonlat, missing=tuple(missing),
                     road_lanes=road_lanes, **extra)
    return win, fr


def _inb(lon, lat, q) -> bool:
    return q[0] <= lon <= q[2] and q[1] <= lat <= q[3]


def _extra_layers(prov, fr, b3, b16, sites) -> dict:
    """Bus stops, metro entrances, power lines, KGM count points, land use and the chargers EPDK does not list, in the
    km frame. They only exist with a provider that carries them (`prov.a`); otherwise the window simply has none."""
    A = getattr(prov, "a", None)
    out: dict = {}
    if A is None:
        return out

    def pts(arr):
        a = np.asarray(arr, np.float64).reshape(-1, 2)
        a = a[(a[:, 0] >= b3[0]) & (a[:, 0] <= b3[2]) & (a[:, 1] >= b3[1]) & (a[:, 1] <= b3[3])]
        if not len(a):
            return np.zeros((0, 2))
        x, y = fr.xy(a[:, 0], a[:, 1])
        return np.column_stack([x, y])

    if getattr(A, "bus", None) is not None:
        out["bus"] = pts(A.bus)
    if getattr(A, "metro", None) is not None:
        out["metro"] = pts(A.metro)
    power = []
    for pw in getattr(A, "power", None) or ():
        p = np.asarray(pw["pts"], np.float64)
        if ((p[:, 0] >= b3[0]) & (p[:, 0] <= b3[2]) & (p[:, 1] >= b3[1]) & (p[:, 1] <= b3[3])).any():
            power.append((float(pw.get("kv") or 0), fr.pts(p)))
    out["power"] = power
    kk = [k for k in getattr(A, "kgm", None) or () if not k.get("bad") and _inb(k["lon"], k["lat"], b3)]
    if kk:
        a = np.array([(k["lon"], k["lat"], float(k["v"][5])) for k in kk])
        x, y = fr.xy(a[:, 0], a[:, 1])
        out["kgm"] = np.column_stack([x, y, a[:, 2]])
        out["kgm_road"] = [str(k.get("road") or "") for k in kk]
    land = []
    for l in getattr(A, "land", None) or ():
        p = np.asarray(l["pts"], np.float64)
        if ((p[:, 0] >= b3[0]) & (p[:, 0] <= b3[2]) & (p[:, 1] >= b3[1]) & (p[:, 1] <= b3[3])).any():
            land.append((int(l["kind"]), fr.pts(p)))
    out["landuse"] = land
    # chargers EPDK does not list: OSM-only ones, and OCM records with no EPDK site within 100 m
    un = [(o["lon"], o["lat"], 0.0) for o in getattr(A, "oo", None) or () if _inb(o["lon"], o["lat"], b16)]
    if hasattr(prov, "ocm"):
        site_ll = np.array([(s["lon"], s["lat"]) for s in sites]) if sites else np.zeros((0, 2))
        for o in prov.ocm(b16):
            if len(site_ll):
                kx, ky = 111.32 * np.cos(np.radians(o[1])), 111.32
                if (np.hypot((site_ll[:, 0] - o[0]) * kx, (site_ll[:, 1] - o[1]) * ky) <= 0.1).any():
                    continue
            un.append((float(o[0]), float(o[1]), 1.0))
    if un:
        a = np.array(un)
        x, y = fr.xy(a[:, 0], a[:, 1])
        out["unreg"] = np.column_stack([x, y, a[:, 2]])
    return out
