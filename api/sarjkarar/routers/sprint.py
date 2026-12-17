"""Sprint 1 endpoints (contracts in docs/sprint/CONTRACTS.md). Stubs say so in `status`; none invents data."""
from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, select, text
from sqlalchemy.orm import Session

from ..auth import Principal, current, need
from ..core import finance
from ..db import get_session
from ..models import Assumption, PlanRun, StationIgnore, SurveyResponse
from ..schemas import AssumptionPatch, AssumptionState, FinanceIn, IgnoreIn, SurveyIn
from ..services import layers
from ..services.grids import GridKey
from ..settings import config

r = APIRouter(tags=["sprint 1"])

ASSUMPTION_STATUSES = ("onayli", "varsayim", "dogrulanmadi", "veri_yok")
# ONB-01 three states on top of the stored statuses
ASSUMPTION_STATES = ("dogrulandi", "henuz", "celisiyor")
STATE_OF = {"onayli": "dogrulandi", "varsayim": "henuz", "veri_yok": "henuz", "dogrulanmadi": "celisiyor"}
VIEWS = ("ilce", "veri", "onem", "uygunluk", "plan", "guven", "onay", "saha")


@r.get("/criteria/meta")
def criteria_meta(p: Principal = Depends(current)):
    """ONB-05/06: what each of the 7 questions measures, in what unit, from which source, and whether it is a proxy."""
    cfg = config()
    meta = cfg["criteria_meta"]
    w0 = cfg["W0"]
    out = []
    for i, key in enumerate(cfg["criteria"]):
        m = meta[key]
        out.append({"key": key, "index": i, "default_weight": w0[i], **m})
    return {"criteria": out, "rival_ac_share": cfg.get("rival_ac_share", 0.0),
            "note": "proxy = ölçüm yerine vekil değişken; ekranda ≈ ile gösterilir"}


@r.post("/finance/evaluate")
def finance_evaluate(body: FinanceIn, p=Depends(need("plan", "onay"))):
    """Money panel: capex, yearly net, payback, NPV, IRR. Inputs left out fall back to config `finance`; unknown stays null."""
    base = dict(config().get("finance") or {})
    given = {k: v for k, v in body.model_dump().items() if k != "kw" and v is not None}
    inp = finance.FinanceInputs.from_dict({**base, **given})
    return finance.evaluate(inp, body.kw)


@r.post("/stations/{sid}/ignore")
def ignore_station(sid: int, body: IgnoreIn, s: Session = Depends(get_session), p=Depends(need("plan", "veri"))):
    """Mark an existing station as 'not a rival' (ONB-04). sid is the EPDK record number; without plan_id the
    mark holds for every grid built afterwards, with plan_id only for grids built for that plan."""
    if body.plan_id is not None and s.get(PlanRun, body.plan_id) is None:
        raise HTTPException(404, "plan not found")
    row = s.scalar(select(StationIgnore).where(StationIgnore.station_id == sid, StationIgnore.plan_id == body.plan_id))
    if row is None:
        row = StationIgnore(station_id=sid, plan_id=body.plan_id, reason=body.reason, user_id=p.id)
        s.add(row)
    else:
        row.reason = body.reason
    s.flush()
    return {"station_id": sid, "plan_id": body.plan_id, "ignored": True, "reason": row.reason}


@r.delete("/stations/{sid}/ignore")
def unignore_station(sid: int, plan_id: int | None = None, s: Session = Depends(get_session),
                     p=Depends(need("plan", "veri"))):
    n = s.execute(text("DELETE FROM station_ignore WHERE station_id=:i AND plan_id IS NOT DISTINCT FROM :p"),
                  {"i": sid, "p": plan_id}).rowcount
    return {"station_id": sid, "plan_id": plan_id, "ignored": False, "removed": n}


@r.get("/plans/{pid}/ignored")
def plan_ignored(pid: int, s: Session = Depends(get_session), p=Depends(need("plan", "veri", "onay"))):
    """The ignore list of a plan: `applied` is what its saved grid left out, `items` the marks with reasons."""
    plan = s.get(PlanRun, pid)
    if plan is None:
        raise HTTPException(404, "plan not found")
    gid = (plan.params or {}).get("grid_id")
    applied = list(GridKey.decode(gid).ignored) if gid else []
    rows = s.scalars(select(StationIgnore).where(or_(StationIgnore.plan_id == pid, StationIgnore.plan_id.is_(None)))
                     .order_by(StationIgnore.id)).all()
    return {"plan_id": pid, "applied": applied,
            "items": [{"station_id": x.station_id, "plan_id": x.plan_id, "reason": x.reason,
                       "created_at": x.created_at.isoformat() if x.created_at else None} for x in rows]}


def _bbox(bbox: str):
    try:
        q = tuple(float(x) for x in bbox.split(","))
        assert len(q) == 4
    except Exception:
        raise HTTPException(422, "bbox must be lon0,lat0,lon1,lat1")
    return q


@r.get("/layers/parking_sites")
def parking_sites(bbox: str = Query(..., description="lon0,lat0,lon1,lat1"), s: Session = Depends(get_session),
                  p=Depends(need(*VIEWS))):
    """Parking / fuel / parcel polygons from the parking_site table (loaded by the data side). Empty until loaded."""
    q = _bbox(bbox)
    rows = s.execute(text(
        "SELECT id, kind, name, area_m2, source, ST_AsGeoJSON(geom) FROM parking_site "
        "WHERE geom && ST_MakeEnvelope(:a,:b,:c,:d,4326) LIMIT 5000"), dict(a=q[0], b=q[1], c=q[2], d=q[3])).all()
    feats = [{"type": "Feature", "geometry": json.loads(g),
              "properties": {"id": i, "kind": k, "name": n, "area_m2": a, "source": src}} for i, k, n, a, src, g in rows]
    return {"type": "FeatureCollection", "features": feats, "status": "ok" if feats else "veri aranıyor"}


@r.get("/layers/contradictions")
def contradictions(bbox: str = Query(..., description="lon0,lat0,lon1,lat1"), p=Depends(need(*VIEWS))):
    """ONB-10: existing stations that stand in a cell which a mask excludes, with the reason."""
    rows = layers.contradictions(layers.provider(), _bbox(bbox))
    feats = [{"type": "Feature", "geometry": {"type": "Point", "coordinates": [round(d.pop("lon"), 6), round(d.pop("lat"), 6)]},
              "properties": d} for d in rows]
    return {"type": "FeatureCollection", "features": feats, "status": "ok"}


@r.get("/assumptions")
def assumptions(plan_id: int, s: Session = Depends(get_session), p=Depends(need(*VIEWS))):
    rows = s.scalars(select(Assumption).where(Assumption.plan_id == plan_id).order_by(Assumption.id)).all()
    items = [_assumption_out(a) for a in rows]
    return {"statuses": list(ASSUMPTION_STATUSES), "states": list(ASSUMPTION_STATES),
            "counts": {st: sum(1 for x in items if x["state"] == st) for st in ASSUMPTION_STATES}, "items": items}


def _assumption_out(a: Assumption) -> dict:
    return {"id": a.id, "key": a.key, "value": a.value, "source": a.source, "status": a.status,
            "state": STATE_OF[a.status], "evidence": a.literature, "literature": a.literature, "tr_validated": a.tr_validated}


@r.put("/assumptions/{aid}")
def put_assumption(aid: int, body: AssumptionState, s: Session = Depends(get_session), p=Depends(need("plan", "onay"))):
    a = s.get(Assumption, aid)
    if a is None:
        raise HTTPException(404, "assumption not found")
    if body.state == "dogrulandi":
        a.status = "onayli"
    elif body.state == "celisiyor":
        a.status = "dogrulanmadi"
    elif a.status not in ("varsayim", "veri_yok"):
        a.status = "varsayim"
    a.tr_validated = a.status == "onayli"
    a.literature = body.evidence
    s.flush()
    return _assumption_out(a)


@r.patch("/assumptions/{aid}")
def patch_assumption(aid: int, body: AssumptionPatch, s: Session = Depends(get_session), p=Depends(need("plan", "onay"))):
    a = s.get(Assumption, aid)
    if a is None:
        raise HTTPException(404, "assumption not found")
    a.status = body.status
    a.tr_validated = body.status == "onayli"
    if body.literature is not None:
        a.literature = body.literature
    s.flush()
    return {"id": a.id, "status": a.status, "tr_validated": a.tr_validated, "literature": a.literature}


@r.post("/survey")
def survey(body: SurveyIn, s: Session = Depends(get_session)):
    """EV-owner survey. No login: consent is required in the body and nothing else identifies the person."""
    if not body.consent:
        raise HTTPException(422, "consent is required")
    bad = _bad_criteria(body.answers)
    if bad:
        raise HTTPException(422, bad)
    row = SurveyResponse(respondent=body.respondent, answers=body.answers, consent=True)
    s.add(row)
    s.flush()
    return {"id": row.id}


def _bad_criteria(answers: dict) -> str | None:
    """Criterion answers are either a tick (true/false), a 1..5 rating, or the list `criteria` of ticked keys."""
    keys = config()["criteria"]
    listed = answers.get("criteria", [])
    if not isinstance(listed, list) or any(x not in keys for x in listed):
        return "answers.criteria must be a list of criterion keys"
    for key in keys:
        v = answers.get(key)
        if v is not None and not isinstance(v, bool) and not (isinstance(v, int) and 1 <= v <= 5):
            return f"answers.{key} must be true, false or a rating 1..5"
    return None


@r.get("/survey")
def survey_counts(s: Session = Depends(get_session), p=Depends(need("onem", "plan"))):
    """ONB-03: how often each criterion was named by EV owners. Counts of stored answers only."""
    cfg = config()
    rows = s.scalars(select(SurveyResponse.answers).where(SurveyResponse.consent.is_(True))).all()
    out = []
    for key in cfg["criteria"]:
        count, ratings = 0, {str(n): 0 for n in range(1, 6)}
        for a in rows:
            v = a.get(key)
            if isinstance(v, int) and not isinstance(v, bool) and 1 <= v <= 5:
                ratings[str(v)] += 1
            listed = a.get("criteria")
            if v or (isinstance(listed, list) and key in listed):
                count += 1
        out.append({"key": key, "name": cfg["criteria_meta"][key]["name"], "count": count, "ratings": ratings})
    return {"responses": len(rows), "criteria": out, "status": "ok" if rows else "veri aranıyor"}


@r.get("/survey/summary")
def survey_summary(s: Session = Depends(get_session), p=Depends(need("onem", "plan"))):
    n = s.scalar(text("SELECT count(*) FROM survey_response"))
    return {"responses": n}
