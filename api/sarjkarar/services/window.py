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

    win = WindowData(name=d["name"], W=W, H=H, bound=bound, roads=roads, masks=masks, poi=poi, trafo=tr,
                     dc_pub=dc_pub, ac_pub=ac_pub, pop_px=np.asarray(px), pop_py=np.asarray(py), pop_pv=pv,
                     pop_pw=pw, pop_ph=ph, mah=mah, places=places,
                     slope_at=slope_at if prov.has_slope() else None, lonlat=fr.lonlat, missing=tuple(missing))
    return win, fr
