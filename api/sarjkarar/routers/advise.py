"""POST /advise: recommendations inside a radius or a drawn area (ONB-16, 17, 18). Contract: docs/sprint/CONTRACTS.md."""
from __future__ import annotations

import json

import numpy as np
import shapely
from fastapi import APIRouter, Depends, HTTPException
from shapely.geometry import shape
from sqlalchemy import text
from sqlalchemy.orm import Session

from ..auth import need
from ..core.snap import Site
from ..db import get_session
from ..schemas import AdviseIn
from ..services import advising, grids
from ..settings import config
from .decision import group_state

r = APIRouter(tags=["advise"])


def parking_sites(s: Session, h: grids.GridHandle) -> list[Site]:
    """The polygons of table parking_site that touch the work window, in window km. Empty until loaded."""
    g = h.grid
    lon, lat = h.frame.lonlat([0.0, g.nx * g.c, 0.0, g.nx * g.c], [0.0, 0.0, g.ny * g.c, g.ny * g.c])
    rows = s.execute(text(
        "SELECT id, kind, name, area_m2, source, ST_AsGeoJSON(geom) FROM parking_site "
        "WHERE geom && ST_MakeEnvelope(:a,:b,:c,:d,4326)"),
        dict(a=float(lon.min()), b=float(lat.min()), c=float(lon.max()), d=float(lat.max()))).all()
    def to_window(c):      # lon/lat pairs -> window km
        return np.column_stack(h.frame.xy(c[:, 0], c[:, 1]))

    out = []
    for i, kind, name, area, source, gj in rows:
        geometry = json.loads(gj)
        geom = shapely.transform(shape(geometry), to_window).buffer(0)      # buffer(0) repairs self-touching rings
        out.append(Site(geom=geom, kind=kind, area_m2=area or 0.0,
                        info={"id": i, "kind": kind, "name": name, "area_m2": area, "source": source, "geometry": geometry}))
    return out


@r.post("/advise")
def advise(body: AdviseIn, s: Session = Depends(get_session), p=Depends(need("plan"))):
    if body.center is None and not body.polygon:
        raise HTTPException(422, "center (with radius_m) or polygon is required")
    if body.polygon:
        if len(body.polygon) < 3 or any(len(q) != 2 for q in body.polygon):
            raise HTTPException(422, "polygon needs at least 3 [lon, lat] points")
    elif body.radius_m is None:
        raise HTTPException(422, "radius_m is required with center")
    if body.center is not None and len(body.center) != 2:
        raise HTTPException(422, "center must be [lon, lat]")
    try:
        h = grids.from_id(body.grid_id)
    except (ValueError, KeyError, TypeError, IndexError):
        raise HTTPException(422, "grid_id is not valid")
    weights = body.weights or (group_state(s) or {}).get("weights") or config()["W0"]
    return advising.advise(h, body, weights, parking_sites(s, h))
