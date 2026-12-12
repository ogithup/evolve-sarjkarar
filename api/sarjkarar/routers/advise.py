"""POST /advise: recommendations inside a radius or a drawn area (ONB-16, 17, 18). Contract: docs/sprint/CONTRACTS.md."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..auth import need
from ..db import get_session
from ..schemas import AdviseIn
from ..services import advising, grids
from ..settings import config
from .decision import group_state

r = APIRouter(tags=["advise"])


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
    return advising.advise(h, body, weights)
