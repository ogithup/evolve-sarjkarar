"""The process-wide layer provider (PostGIS by default, demo seed decoding as a DB-free fallback)."""
from __future__ import annotations

import threading

import numpy as np

from ..core.geom import cell_at, cell_name, cell_xy, in_rings
from ..settings import config, settings
from .frames import Frame

_lock = threading.Lock()
_prov = None


def provider():
    global _prov
    with _lock:
        if _prov is None:
            if settings.layer_source == "demo":
                from ..data.ankdata import decode, load_ank_data
                from ..data.provider_ank import AnkProvider
                _prov = AnkProvider(decode(load_ank_data(settings.reference_html)))
            else:
                from ..data.provider_db import DbProvider
                from ..db import engine
                _prov = DbProvider(engine())
        return _prov


def reset() -> None:
    """Drop the cached layers (after an admin refresh)."""
    global _prov
    with _lock:
        _prov = None
    from . import grids
    grids.clear()


def lattice(bbox) -> tuple[Frame, int, int, float]:
    """Cells of the default size for a bbox, from its north-west corner. The bbox of a work window gives the cells of its grid."""
    fr = Frame("epsg5255", (bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2, 0.0, 0.0)
    x, y = fr.xy([bbox[0], bbox[2]], [bbox[3], bbox[1]])          # north-west and south-east corner, km
    lon_c, lat_c = fr.lonlat(float(x.mean()), float(y.mean()))
    W, H, c = float(x[1] - x[0]), float(y[1] - y[0]), config()["cell_m"] / 1000
    return Frame("epsg5255", float(lon_c), float(lat_c), W, H), int(np.ceil(W / c - 1e-3)), int(np.ceil(H / c - 1e-3)), c


def contradictions(prov, bbox) -> list[dict]:
    """Stations that stand in a cell which a mask excludes (ONB-10), with the mask that excludes it.

    Same rule as the grid: the cell centre decides, the mask with the highest priority wins, slope comes last."""
    fr, nx, ny, c = lattice(bbox)
    cfg = config()
    prio, kinds = cfg["mask_priority"], cfg["mask_kinds"]
    masks = [(k, [fr.pts(r) for r in rings]) for k, rings in prov.masks(bbox)]
    boxed = [(k, rings, np.vstack(rings).min(axis=0), np.vstack(rings).max(axis=0)) for k, rings in masks]
    out = []
    for s in prov.sites(bbox):
        x, y = fr.xy(s["lon"], s["lat"])
        i = cell_at(float(x), float(y), nx, ny, c)
        if i < 0:
            continue
        cx, cy = (float(v) for v in cell_xy(i, nx, c))
        hit = {k for k, rings, lo, hi in boxed
               if lo[0] <= cx <= hi[0] and lo[1] <= cy <= hi[1] and in_rings(cx, cy, rings)}
        kind = max(hit, key=lambda k: prio.get(k, 0)) if hit else 0
        if not kind and prov.has_slope():
            lon, lat = fr.lonlat([cx], [cy])
            kind = 3 if prov.slope_at(lon, lat)[0] else 0
        if kind:
            name = cell_name(i, nx)
            out.append({"lon": s["lon"], "lat": s["lat"], "cell": name, "mask": kind, "name": s["name"], "brand": s["brand"],
                        "epdk_no": s["no"], "seq": s["seq"], "public": bool(s["pub"]), "dc": bool(s["dc"]),
                        "reason": f"{name} karesi elendi: {kinds[kind]}; karede kayıtlı istasyon var"})
    return sorted(out, key=lambda d: (d["mask"], d["cell"]))
