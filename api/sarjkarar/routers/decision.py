from __future__ import annotations

import datetime as dt

import numpy as np
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import Principal, need
from ..core import ahp as AHP
from ..core.learn import learn_w, next_pair
from ..core.score import score
from ..db import get_session
from ..models import AhpAnswer, AppUser, Expert
from ..schemas import AnswersIn, ExpertIn, GridIn, LearnIn, ParetoIn, PlanIn, ScoreIn
from ..services import grids
from ..services.grids import GridKey, b64
from ..services.layers import provider
from ..services.planning import pareto, preview, weights_for
from ..settings import config, district_config

r = APIRouter(tags=["decision"])


def current_snapshot(s: Session) -> int:
    from sqlalchemy import text
    return int(s.execute(text("SELECT coalesce(max(id), 0) FROM data_snapshot")).scalar() or 0)


def field_masks(s: Session, district: int) -> tuple:
    from sqlalchemy import text
    rows = s.execute(text(
        "SELECT ST_X(pp.geom), ST_Y(pp.geom) FROM field_check fc JOIN plan_pick pp ON pp.plan_id=fc.plan_id AND pp.seq=fc.seq "
        "JOIN plan_run pr ON pr.id=fc.plan_id JOIN district d ON d.id=pr.district_id WHERE fc.site_ok=false AND d.idx=:d ORDER BY fc.id"), {"d": district}).fetchall()
    return tuple((float(a), float(b)) for a, b in rows)


def ignored_stations(s: Session, plan_id: int | None) -> tuple[int, ...]:
    """ONB-04: marks without a plan hold for everyone; marks of one plan only when a grid is built for it."""
    from sqlalchemy import text
    rows = s.execute(text(
        "SELECT DISTINCT station_id FROM station_ignore WHERE station_id > 0 AND (plan_id IS NULL OR plan_id = :p) "
        "ORDER BY station_id"), {"p": plan_id}).fetchall()
    return tuple(int(r[0]) for r in rows)


def grid_key(body: GridIn, s: Session) -> GridKey:
    P = provider()
    if not 0 <= body.district_id < len(P.a.districts):
        raise HTTPException(404, "district not found")
    d = P.a.districts[body.district_id]
    center = body.center
    if center is None:
        wins = d.get("win") or []
        if not wins:
            raise HTTPException(422, "district has no work window; pass center")
        w = wins[min(body.window_rank, len(wins) - 1)]
        center = [w["lon"], w["lat"]]
    slug = d["name"].lower().replace("ç", "c").replace("ı", "i").replace("ş", "s").replace("ö", "o").replace("ü", "u").replace("ğ", "g")
    dc = district_config(slug)
    frame = body.frame or dc.get("frame") or config().get("compute_frame", "epsg5255")
    ov = tuple(sorted((dc.get("overrides") or {}).items()))
    # field-check masks are in lon/lat; convert to the window frame inside the key builder
    fm = field_masks(s, body.district_id)
    key = GridKey(district=body.district_id, lon=float(center[0]), lat=float(center[1]), cell_m=body.cell_m,
                  src=body.neighbourhood_src, frame=frame, snapshot=current_snapshot(s), missing=tuple(body.missing),
                  overrides=ov, ignored=ignored_stations(s, body.plan_id))
    if fm:
        from ..services.frames import Frame
        fr = Frame(frame, key.lon, key.lat, *config()["window_km"])
        key = key.replace(field_masks=tuple((float(fr.xy(a, b)[0]), float(fr.xy(a, b)[1])) for a, b in fm))
    return key


@r.post("/grid")
def grid(body: GridIn, s: Session = Depends(get_session), p=Depends(need("uygunluk", "veri", "plan", "guven", "ilce"))):
    h = grids.get(grid_key(body, s))
    g = h.grid
    lon0, lat0 = h.frame.lonlat(0.0, 0.0)
    lon1, lat1 = h.frame.lonlat(g.nx * g.c, g.ny * g.c)
    # cell corner lon/lat so the web map can draw the cells exactly (frame may be rotated)
    xs = np.arange(g.nx + 1) * g.c + g.offset[0]
    ys = np.arange(g.ny + 1) * g.c + g.offset[1]
    X, Y = np.meshgrid(xs, ys)
    clon, clat = h.frame.lonlat(X.ravel(), Y.ravel())
    names = [m.name for m in h.win.mah] + [pl[2] for pl in h.win.places]
    return {"grid_id": h.id, "nx": g.nx, "ny": g.ny, "cell_m": g.cell_m, "crs": "EPSG:5255" if h.key.frame == "epsg5255" else "demo_local",
            "district": h.win.name, "center": [h.key.lon, h.key.lat],
            "bbox": [float(min(lon0, lon1)), float(min(lat0, lat1)), float(max(lon0, lon1)), float(max(lat0, lat1))],
            "corners_b64": b64(np.column_stack([clon, clat]).ravel(), np.float64),
            "inside_b64": b64(g.inside, np.uint8), "mask_b64": b64(g.mask, np.uint8), "el_b64": b64(g.el, np.uint8),
            "crit_b64": b64(g.crit.ravel(), np.float32), "conf_b64": b64(g.conf, np.float32),
            "demand_b64": b64(g.demand, np.float32), "neighbourhood_b64": b64(g.mah, np.uint16),
            "neighbourhoods": [{"id": q + 1, "name": n} for q, n in enumerate(names)],
            "counts": {"inside": g.n_in, "eligible": g.n_el, "people": round(g.people), "mahalle": len(h.win.mah),
                       "masked": {int(k): int((g.mask == k).sum()) for k in range(1, 7) if (g.mask == k).any()}},
            "available": g.available, "warnings": g.warnings, "ignored_stations": list(h.key.ignored),
            "approx": config()["approx"], "criteria": config()["criteria"], "snapshot": h.key.snapshot}


# ------------------------------------------------------------------ experts / AHP

def _expert_out(e: Expert, a: AhpAnswer | None, method: str):
    out = {"id": e.id, "label": e.label, "profile": e.profile, "is_synthetic": e.is_synthetic, "answered": a is not None}
    if a is not None:
        w, cr = AHP.ahp(AHP.matrix(a.pairs), method)
        q = AHP.worst_pair(a.pairs, method)
        out.update(pairs=list(a.pairs), weights=w.tolist(), cr=cr, consistent=cr < config()["cr_limit"],
                   worst_pair=list(AHP.PAIRS[q]), worst_index=q)
    out["answered_at"] = a.answered_at.isoformat() if a is not None and a.answered_at else None     # ONB-21
    return out


def _latest(s: Session, eid: int) -> AhpAnswer | None:
    return s.scalar(select(AhpAnswer).where(AhpAnswer.expert_id == eid).order_by(AhpAnswer.id.desc()).limit(1))


@r.get("/experts")
def experts(s: Session = Depends(get_session), p: Principal = Depends(need("onem"))):
    q = select(Expert).where(Expert.deleted_at.is_(None)).order_by(Expert.id)
    if p.role == "uzman":                    # an expert sees only their own form
        q = q.where(Expert.user_id == p.id)
    m = config().get("ahp_method", "geomean")
    return [_expert_out(e, _latest(s, e.id), m) for e in s.scalars(q)]


@r.post("/experts")
def new_expert(body: ExpertIn, s: Session = Depends(get_session), p: Principal = Depends(need("onem"))):
    u = s.get(AppUser, p.id)
    if p.role == "uzman" and not (u and u.consent_store):
        raise HTTPException(403, "Cevaplarınızın saklanması için ayrı rıza kutusunu işaretleyin")
    e = Expert(user_id=p.id, label=body.label, profile=body.profile, is_synthetic=False)
    s.add(e)
    s.flush()
    return _expert_out(e, None, config().get("ahp_method", "geomean"))


@r.delete("/experts/{eid}")
def delete_expert(eid: int, s: Session = Depends(get_session), p: Principal = Depends(need("onem"))):
    """Soft delete: the expert leaves the list and the group weights; the answers stay in the database."""
    e = s.get(Expert, eid)
    if e is None or e.deleted_at is not None:
        raise HTTPException(404, "expert not found")
    if p.role == "uzman" and e.user_id != p.id:
        raise HTTPException(403, "you can only delete your own form")
    e.deleted_at = dt.datetime.now(dt.timezone.utc)
    s.flush()
    return {"id": eid, "deleted": True}


@r.put("/experts/{eid}/answers")
def answers(eid: int, body: AnswersIn, s: Session = Depends(get_session), p: Principal = Depends(need("onem"))):
    e = s.get(Expert, eid)
    if e is None:
        raise HTTPException(404, "expert not found")
    if p.role == "uzman" and e.user_id != p.id:
        raise HTTPException(403, "you can only fill your own form")
    m = config().get("ahp_method", "geomean")
    w, cr = AHP.ahp(AHP.matrix(body.pairs), m)
    s.add(AhpAnswer(expert_id=eid, pairs=body.pairs, cr=cr, weights=w.tolist()))
    s.flush()
    q = AHP.worst_pair(body.pairs, m)
    return {"weights": w.tolist(), "cr": cr, "consistent": cr < config()["cr_limit"], "worst_pair": list(AHP.PAIRS[q])}


def group_state(s: Session) -> dict:
    m = config().get("ahp_method", "geomean")
    rows = []
    for e in s.scalars(select(Expert).where(Expert.deleted_at.is_(None)).order_by(Expert.id)):
        a = _latest(s, e.id)
        if a is not None:
            rows.append((e, list(a.pairs)))
    if not rows:
        w0 = config()["W0"]
        return {"weights": w0, "cr": 0.0, "kendall_w": None, "ranges": [], "experts": [], "method": m, "source": "W0"}
    pl = [p for _, p in rows]
    w, cr = AHP.group(pl, m)
    ws = [AHP.ahp(AHP.matrix(p), m)[0] for p in pl]
    W = AHP.kendall_w(ws)
    return {"weights": w.tolist(), "cr": cr, "consistent": cr < config()["cr_limit"], "kendall_w": W,
            "agreement": "high" if W > 0.7 else "mid" if W > 0.4 else "low",
            "ranges": AHP.ranges(ws), "method": m, "source": "ahp",
            "experts": [{"id": e.id, "label": e.label, "is_synthetic": e.is_synthetic, "weights": wi.tolist()}
                        for (e, _), wi in zip(rows, ws)]}


@r.get("/weights/group")
def weights_group(s: Session = Depends(get_session), p=Depends(need("onem", "uygunluk", "plan"))):
    return group_state(s)


@r.post("/weights/disagreement")
def disagreement(body: ScoreIn, s: Session = Depends(get_session), p=Depends(need("onem", "uygunluk"))):
    h = grids.from_id(body.grid_id)
    st = group_state(s)
    if not st["experts"]:
        raise HTTPException(422, "no expert answers")
    d = AHP.disagreement(h.grid.crit, [e["weights"] for e in st["experts"]], h.grid.el)
    return {"grid_id": h.id, "disagreement_b64": b64(d, np.float32), "max_cell": int(np.argmax(d))}


@r.post("/weights/learn")
def learn(body: LearnIn, p=Depends(need("onem"))):
    h = grids.from_id(body.grid_id)
    c = h.grid.crit.astype(np.float64)
    diffs = []
    for ch in body.choices:
        a, b = int(ch["a"]), int(ch["b"])
        win, lose = (a, b) if ch.get("chosen", "a") == "a" else (b, a)
        diffs.append((c[:, win] - c[:, lose]).tolist())
    w = learn_w(diffs)
    sc = score(h.grid.crit, w if diffs else config()["W0"], h.grid.el)
    nxt = next_pair(sc, h.grid.el, len(diffs))
    return {"weights": w, "n": len(diffs), "ready": len(diffs) >= 5, "next": list(nxt)}


@r.post("/score")
def score_ep(body: ScoreIn, p=Depends(need("uygunluk", "plan"))):
    h = grids.from_id(body.grid_id)
    we, warn = weights_for(h, body.weights)
    sc = score(h.grid.crit, we, h.grid.el)
    from ..core.plan import make_plan
    top5 = make_plan(h.grid, sc, 5, config()["d_min"], 1.0)
    return {"grid_id": h.id, "weights": we.tolist(), "score_b64": b64(sc, np.float32), "top5": top5.picks, "warnings": warn}


@r.post("/plans/preview")
def plan_preview(body: PlanIn, p=Depends(need("plan:plan"))):
    h = grids.from_id(body.grid_id)
    return preview(h, body.weights, body.k, body.d_min, body.alpha, body.locks, body.bans, body.phased, body.power_idx)


@r.post("/plans/pareto")
def plan_pareto(body: ParetoIn, p=Depends(need("plan:plan"))):
    h = grids.from_id(body.grid_id)
    return pareto(h, body.weights, body.k, body.d_min, body.locks, body.bans, body.step)
