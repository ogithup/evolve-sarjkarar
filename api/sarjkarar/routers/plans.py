from __future__ import annotations

import datetime as dt
import json
import secrets
import uuid

import numpy as np
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from .. import jobs
from ..auth import Principal, need
from ..core import explain
from ..core.geom import cell_name
from ..core.levels import levels_of, weights_from_levels
from ..core.plan import sim_xy
from ..core.robust import shift_w
from ..core.score import contrib, score
from ..db import get_session
from ..models import (
    Approval,
    AppUser,
    Assumption,
    FieldCheck,
    FieldRequest,
    Job,
    PlanGrid,
    PlanMark,
    PlanPick,
    PlanRun,
    WeightSet,
)
from ..schemas import ApproveIn, BacktestIn, CompareIn, FieldRequestIn, MyNoteIn, PlanIn, ReturnIn, SubmitIn
from ..services import exporting, grids, yersec
from ..services.fieldreports import REQUEST_OPEN
from ..services.grids import GridKey
from ..services.planning import choose, compare_plans, neighbourhood_name, plan_kw, preview, run_backtest
from ..settings import config, settings
from .decision import current_snapshot, group_state

r = APIRouter(tags=["plans"])


def _mp(pts):
    if not pts:
        return None
    return "SRID=4326;MULTIPOINT(" + ",".join(f"{a} {b}" for a, b in pts) + ")"


def _pts(s: Session, col) -> list[list[float]]:
    if col is None:
        return []
    from geoalchemy2.shape import to_shape
    return [[float(g.x), float(g.y)] for g in to_shape(col).geoms]


def _xy(geom) -> list[float]:
    from geoalchemy2.shape import to_shape
    p = to_shape(geom)
    return [float(p.x), float(p.y)]


def plan_dict(s: Session, pr: PlanRun) -> dict:
    snap = current_snapshot(s)
    params = pr.params or {}
    picks = [dict(seq=p.seq, cell=p.cell_index, lonlat=_xy(p.geom),
                  score=p.score, year=p.year, charger=p.charger, kw=p.kw, neighbourhood=p.neighbourhood, slope_ok=p.slope_ok)
             for p in s.scalars(select(PlanPick).where(PlanPick.plan_id == pr.id).order_by(PlanPick.seq))]
    approvals = [dict(role=a.role, reason=a.reason, approved_at=a.approved_at.isoformat(), snapshot_id=a.snapshot_id)
                 for a in s.scalars(select(Approval).where(Approval.plan_id == pr.id).order_by(Approval.id))]
    approved_snap = approvals[-1]["snapshot_id"] if approvals else None
    return {"id": pr.id, "code": pr.code, "grid_id": params.get("grid_id"), "district_id": params.get("district_idx"),
            "district_name": params.get("district_name"), "center": params.get("center"), "cell_m": pr.cell_m,
            "snapshot_id": pr.snapshot_id, "current_snapshot": snap, "data_changed": pr.snapshot_id != snap,
            "stale": bool(approvals) and approved_snap != snap,
            "weights": list(pr.weights), "weight_src": pr.weight_src, "weight_set_id": pr.weight_set_id, "k": pr.k,
            "d_min": pr.d_min, "alpha": pr.alpha, "phased": pr.phased, "power_idx": pr.power_idx, "coverage": pr.coverage,
            "mean_score": pr.mean_score, "reason": pr.reason, "locks": _pts(s, pr.locks), "bans": _pts(s, pr.bans),
            "created_at": pr.created_at.isoformat() if pr.created_at else None, "share_token": pr.share_token,
            "picks": picks, "approvals": approvals, "approved": bool(approvals), "mc_job": params.get("mc_job"),
            "selection": params.get("selection", "greedy"), "yer_sec": params.get("yer_sec"),
            "review": review_of(params, approvals), "trust_job": params.get("trust_job"),
            "field_request": _asked(s, pr.id),
            "money_saved": sorted(int(k) for k in (params.get("money") or {}))}


def _asked(s: Session, pid: int) -> list[int]:
    """Suggestions with an open field request (#133: kept in field_request, no longer in params)."""
    return sorted(set(s.scalars(select(FieldRequest.seq).where(FieldRequest.plan_id == pid, FieldRequest.status.in_(REQUEST_OPEN)))))


def request_dict(fr: FieldRequest, names: dict[int, str]) -> dict:
    iso = lambda d: d.isoformat() if d else None  # noqa: E731
    return {"id": fr.id, "plan_id": fr.plan_id, "seq": fr.seq, "note": fr.note, "status": fr.status, "by": names.get(fr.requested_by),
            "requested_at": iso(fr.requested_at), "opened_at": iso(fr.opened_at), "done_at": iso(fr.done_at),
            "field_check_id": fr.field_check_id}


def request_names(s: Session, rows: list[FieldRequest]) -> dict[int, str]:
    ids = {fr.requested_by for fr in rows if fr.requested_by is not None}
    return {u.id: u.pseudonym for u in s.scalars(select(AppUser).where(AppUser.id.in_(ids)))} if ids else {}


def review_of(params: dict, approvals: list[dict]) -> dict:
    """Plan state on "Güven ve onay": taslak -> gonderildi -> onaylandi | geri_gonderildi (kept in params, no migration)."""
    rv = dict(params.get("review") or {})
    state = rv.get("state", "taslak")
    if approvals and (not rv.get("at") or approvals[-1]["approved_at"] >= rv["at"]):
        state = "onaylandi"
    return {"state": state, "note": rv.get("note"), "reason": rv.get("reason"), "at": rv.get("at"),
            "by": rv.get("by"), "money_inputs": rv.get("money_inputs") or {}, "history": rv.get("history", [])}


def _set_review(pr: PlanRun, state: str, by: str, **kw) -> None:
    now = dt.datetime.now(dt.timezone.utc).isoformat()
    old = dict((pr.params or {}).get("review") or {})
    hist = list(old.get("history", [])) + [{"state": state, "at": now, "by": by, **{k: v for k, v in kw.items() if k in ("note", "reason")}}]
    pr.params = {**(pr.params or {}), "review": {**old, **kw, "state": state, "at": now, "by": by, "history": hist[-20:]}}


def _get(s: Session, pid: int) -> PlanRun:
    pr = s.get(PlanRun, pid)
    if pr is None:
        raise HTTPException(404, "plan not found")
    return pr


@r.post("/plans")
def save_plan(body: PlanIn, s: Session = Depends(get_session), p: Principal = Depends(need("plan:plan"))):
    h = grids.from_id(body.grid_id)
    ys = None
    if body.yer_sec is not None:
        # #71 "Planı kaydet": the plan's picks are the Yer seç suggestions, sorted by distance to the chosen cell
        if body.yer_sec.grid_id != body.grid_id:
            raise HTTPException(422, "yer_sec.grid_id must equal grid_id")
        from .advise import parking_sites
        try:
            ans = yersec.run(h, body.yer_sec, parking_sites(s, h))
        except ValueError as e:
            raise HTTPException(422, str(e))
        if not ans["suggestions"]:
            raise HTTPException(422, ans["reason"] or "kaydedilecek öneri yok")
        res = yersec.as_plan(h, ans)
        body = body.model_copy(update={"k": len(res["picks"]), "d_min": ans["min_spacing_m"] / 1000, "alpha": 1.0,
                                       "locks": [], "bans": [], "phased": False, "weight_src": "levels" if ans["levels"] else "slider"})
        ys = {"cell_id": ans["cell"]["id"], "cell": ans["cell"]["index"], "mahalle": ans["cell"]["mahalle"],
              "lonlat": ans["cell"]["lonlat"], "radius_m": ans["radius_m"], "count": ans["count"], "levels": ans["levels"],
              "weights": ans["weights"]}
    else:
        res = preview(h, body.weights, body.k, body.d_min, body.alpha, body.locks, body.bans, body.phased, body.power_idx)
    st = group_state(s) if body.weight_src == "ahp" else None
    # weight_set.method allows ahp | slider | example (migration 0001); Az / Orta / Çok levels are stored as 'slider'
    ws = WeightSet(method=body.weight_src if body.weight_src in ("ahp", "slider", "example") else "slider",
                   weights=res["weights"], cr=(st or {}).get("cr"), alias=p.alias,
                   consent_id=p.id, expert_ids=[e["id"] for e in (st or {}).get("experts", [])] or None)
    s.add(ws)
    s.flush()
    n = s.scalar(select(func.count()).select_from(PlanRun)) or 0
    code = f"P-{n + 1:02d}"
    while s.scalar(select(PlanRun).where(PlanRun.code == code)):
        n += 1
        code = f"P-{n + 1:02d}"
    did = s.execute(text("SELECT id FROM district WHERE idx=:i"), {"i": h.key.district}).scalar()
    pr = PlanRun(code=code, district_id=did, window_center=f"SRID=4326;POINT({h.key.lon} {h.key.lat})",
                 cell_m=h.key.cell_m, snapshot_id=h.key.snapshot or None, weights=res["weights"], weight_src=body.weight_src,
                 weight_set_id=ws.id, k=body.k, d_min=body.d_min, alpha=body.alpha, phased=body.phased,
                 power_idx=body.power_idx, frame=h.key.frame, locks=_mp(body.locks), bans=_mp(body.bans),
                 coverage=res["coverage"], mean_score=res["mean_score"], reason=body.reason, created_by=p.id,
                 params={"grid_id": h.id, "district_idx": h.key.district, "district_name": h.win.name, "center": [h.key.lon, h.key.lat],
                         "neighbourhood_src": h.key.src, "simple_coverage": res["simple_coverage"],
                         "unconstrained_coverage": res["unconstrained_coverage"], "warnings": res["warnings"],
                         "selection": res["selection"], **({"yer_sec": ys} if ys else {})})
    s.add(pr)
    s.flush()
    for q in res["picks"]:
        s.add(PlanPick(plan_id=pr.id, seq=q["seq"], cell_index=q["cell"], geom=f"SRID=4326;POINT({q['lonlat'][0]} {q['lonlat'][1]})",
                       score=q["score"], year=q["year"], charger=q["charger"]["current"], kw=q["charger"]["kw"],
                       neighbourhood=q["neighbourhood"], slope_ok=q["slope_ok"]))
    plan_like = {"d_min": body.d_min, "k": body.k, "alpha": body.alpha, "cell_m": h.key.cell_m}
    for a in exporting.assumptions_for(plan_like):
        s.add(Assumption(plan_id=pr.id, **a))
    # freeze the plan's grid (Planned Structure: plan_grid file + path)
    path = _freeze_grid(pr.id, h)
    s.add(PlanGrid(plan_id=pr.id, path=str(path)))
    s.flush()
    s.commit()
    if ys:      # the Güven screen tests these suggestions (POST /trust); no district-wide run here
        return {**plan_dict(s, pr), "preview": res, "mc_job": None}
    jid = jobs.submit("mc", {"grid_id": h.id, "weights": res["weights"], "k": body.k, "d_min": body.d_min,
                             "alpha": body.alpha, "locks": body.locks, "bans": body.bans, "selection": res["selection"]})
    pr.params = {**pr.params, "mc_job": jid}
    s.flush()
    return {**plan_dict(s, pr), "preview": res, "mc_job": jid}


def _freeze_grid(pid: int, h) -> str:
    d = settings.data_dir / "plan_grids"
    d.mkdir(parents=True, exist_ok=True)
    g = h.grid
    path = d / f"plan_{pid}.npz"
    np.savez_compressed(path, crit=g.crit, inside=g.inside, mask=g.mask, el=g.el, demand=g.demand, conf=g.conf,
                        mah=g.mah, nx=g.nx, ny=g.ny, cell_m=g.cell_m, grid_id=h.id)
    return str(path)


# --- saved plans (#121): the analyst's "Planlarım" and the decision maker's "Planlar" ---

GROUPS = {"mus": ("nufus", "trafik", "market"), "kur": ("elektrik", "anayol"), "kaz": ("rakip", "arsa")}   # web/src/lib/groups.ts
STATES = "taslak|gonderildi|onaylandi|geri_gonderildi"


def _sent(params: dict | None) -> bool:
    """True when the analyst sent the plan at least once: the decision maker never sees an unsent draft."""
    return any(h.get("state") == "gonderildi" for h in ((params or {}).get("review") or {}).get("history", []))


def _mark_of(m: PlanMark | None) -> dict:
    return {"saved": bool(m and m.saved), "seen": bool(m and m.first_seen_at), "my_note": (m.note if m else None) or None,
            "saved_at": m.saved_at.isoformat() if m and m.saved_at else None}


def _first_site(s: Session, d: dict) -> dict | None:
    """The place to build first, for a plan card: the first of the test order when the Güven tests have run
    (basis "test", with its percent), else the suggestion with the highest score (basis "score")."""
    picks = d["picks"]
    if not picks:
        return None
    seq, basis, percent = None, "score", None
    try:
        job = s.get(Job, uuid.UUID(str((d.get("trust_job") or {}).get("id"))))
    except ValueError:
        job = None
    first = (job.result or {}).get("first") if job is not None and job.status == "done" else None
    if first and first.get("runs") and first.get("order"):
        seq, basis = first["order"][0], "test"
        percent = next((x.get("percent") for x in first.get("sites", []) if x.get("rank") == seq), None)
    if not any(q["seq"] == seq for q in picks):
        seq, basis, percent = max(picks, key=lambda q: q["score"] or 0)["seq"], "score", None
    q = next(q for q in picks if q["seq"] == seq)
    return {"seq": seq, "neighbourhood": q["neighbourhood"], "type": q["charger"], "kw": q["kw"], "score": q["score"],
            "basis": basis, "percent": percent}


def _tilt(weights: list[float]) -> dict:
    """Share of the three importance groups (Müşteri / Kurulum / Kazanç) in the stored weights."""
    crit = config()["criteria"]
    total = sum(weights) or 1.0
    return {g: round(sum(weights[crit.index(k)] for k in ks) / total, 3) for g, ks in GROUPS.items()}


def _card(s: Session, d: dict, alias: str | None, m: PlanMark | None) -> dict:
    """plan_dict plus what a plan list shows: who saved it, the place to build first, the importance tilt and the
    calling user's own ★ / "opened" / private note (never another user's)."""
    return {**d, "created_by_alias": alias, "first_site": _first_site(s, d), "tilt": _tilt(d["weights"]), **_mark_of(m)}


def _hay(x: dict) -> str:
    ys = x.get("yer_sec") or {}
    words = [x["code"], x.get("district_name"), ys.get("cell_id"), ys.get("mahalle"), x.get("created_by_alias"), x.get("my_note"),
             *(q.get("neighbourhood") for q in x["picks"])]
    return yersec.fold(" ".join(str(w) for w in words if w))


@r.get("/plans")
def list_plans(mine: bool | None = None, state: str | None = Query(None, pattern=f"^({STATES})(,({STATES}))*$"),
               q: str | None = Query(None, max_length=80), s: Session = Depends(get_session),
               p: Principal = Depends(need("onay", "plan:gerekce"))):
    """The last 100 plans, newest first (#121). Analyst: own plans by default (`mine=0` lists everybody's).
    Decision maker: only plans the analyst sent at least once. `state` = one or more review states, comma separated;
    `q` = plan code, district, neighbourhood, cell, analyst pseudonym or the caller's own note."""
    stmt = select(PlanRun).order_by(PlanRun.id.desc())
    if p.role == "karar":
        stmt = stmt.where(PlanRun.params["review"]["history"].contains([{"state": "gonderildi"}]))
    elif mine if mine is not None else p.role == "analist":
        stmt = stmt.where(PlanRun.created_by == p.id)
    rows = list(s.scalars(stmt.limit(100)))
    ids = [pr.id for pr in rows]
    marks = {m.plan_id: m for m in s.scalars(select(PlanMark).where(PlanMark.user_id == p.id, PlanMark.plan_id.in_(ids)))} if ids else {}
    who = {pr.created_by for pr in rows if pr.created_by is not None}
    names = {u.id: u.pseudonym for u in s.scalars(select(AppUser).where(AppUser.id.in_(who)))} if who else {}
    out = [_card(s, plan_dict(s, pr), names.get(pr.created_by), marks.get(pr.id)) for pr in rows]
    if state:
        out = [x for x in out if x["review"]["state"] in state.split(",")]
    if q and q.strip():
        needle = yersec.fold(q.strip())
        out = [x for x in out if needle in _hay(x)]
    return out


@r.get("/plans/diff")
def diff(a: int, b: int, s: Session = Depends(get_session), p=Depends(need("onay"))):
    A, B = plan_dict(s, _get(s, a)), plan_dict(s, _get(s, b))
    ha = grids.from_id(A["grid_id"])
    xa = np.array([ha.frame.xy(*q["lonlat"]) for q in A["picks"]]).reshape(-1, 2)
    xb = np.array([ha.frame.xy(*q["lonlat"]) for q in B["picks"]]).reshape(-1, 2)
    common = [q["seq"] for q, u in zip(A["picks"], xa) if len(xb) and (np.hypot(*(xb - u).T) <= 0.3).any()]
    return {"a": A["code"], "b": B["code"], "similarity": sim_xy(xa, xb), "common_a_seq": common,
            "coverage_diff": (B["coverage"] or 0) - (A["coverage"] or 0),
            "weights_diff": [round(y - x, 4) for x, y in zip(A["weights"], B["weights"])],
            "params_diff": {k: [A[k], B[k]] for k in ("k", "d_min", "alpha", "cell_m") if A[k] != B[k]}}


@r.get("/plans/{pid}")
def get_plan(pid: int, s: Session = Depends(get_session), p: Principal = Depends(need("onay", "plan:gerekce"))):
    pr = _get(s, pid)
    u = s.get(AppUser, pr.created_by) if pr.created_by is not None else None
    out = _card(s, plan_dict(s, pr), u.pseudonym if u else None, s.get(PlanMark, (p.id, pid)))
    out["assumptions"] = [dict(key=a.key, value=a.value, source=a.source, tr_validated=a.tr_validated)
                          for a in s.scalars(select(Assumption).where(Assumption.plan_id == pid).order_by(Assumption.id))]
    out["field"] = [dict(seq=f.seq, site_ok=f.site_ok, open_24_7=f.open_24_7, accessible_parking=f.accessible_parking,
                         panel_near=f.panel_near, checked_at=f.checked_at.isoformat() if f.checked_at else None)
                    for f in s.scalars(select(FieldCheck).where(FieldCheck.plan_id == pid).order_by(FieldCheck.id))]
    asked = list(s.scalars(select(FieldRequest).where(FieldRequest.plan_id == pid).order_by(FieldRequest.id)))
    names = request_names(s, asked)
    out["field_requests"] = [request_dict(fr, names) for fr in asked]      # every request of every suggestion, oldest first
    return out


def _own_mark(s: Session, pid: int, p: Principal) -> PlanMark:
    """The caller's own row for a plan they may see, made on first use."""
    pr = _get(s, pid)
    if p.role == "karar" and not _sent(pr.params):
        raise HTTPException(404, "plan not found")
    m = s.get(PlanMark, (p.id, pid))
    if m is None:
        m = PlanMark(user_id=p.id, plan_id=pid, saved=False)
        s.add(m)
    return m


@r.put("/plans/{pid}/mark")
def mark_plan(pid: int, s: Session = Depends(get_session), p: Principal = Depends(need("onay", "plan:gerekce"))):
    """★ Kaydet: keeps the plan in the caller's own list. It is not an approval and nobody else sees it."""
    m = _own_mark(s, pid, p)
    if not m.saved:
        m.saved, m.saved_at = True, dt.datetime.now(dt.timezone.utc)
    s.flush()
    return {"plan_id": pid, **_mark_of(m)}


@r.delete("/plans/{pid}/mark")
def unmark_plan(pid: int, s: Session = Depends(get_session), p: Principal = Depends(need("onay", "plan:gerekce"))):
    m = _own_mark(s, pid, p)
    m.saved, m.saved_at = False, None
    s.flush()
    return {"plan_id": pid, **_mark_of(m)}


@r.put("/plans/{pid}/my-note")
def my_note(pid: int, body: MyNoteIn, s: Session = Depends(get_session), p: Principal = Depends(need("onay", "plan:gerekce"))):
    """Kendi notum: read only by the user who wrote it; an empty text removes it."""
    m = _own_mark(s, pid, p)
    m.note = body.note.strip() or None
    s.flush()
    return {"plan_id": pid, **_mark_of(m)}


@r.post("/plans/{pid}/seen")
def seen_plan(pid: int, s: Session = Depends(get_session), p: Principal = Depends(need("onay", "plan:gerekce"))):
    """Called when the plan is opened: the first time is kept, so the plan is no longer "Yeni" for this user."""
    m = _own_mark(s, pid, p)
    if m.first_seen_at is None:
        m.first_seen_at = dt.datetime.now(dt.timezone.utc)
    s.flush()
    return {"plan_id": pid, **_mark_of(m)}


def _facility(h, i: int) -> dict:
    """Opening hours / wheelchair access of the nearest parking / fuel / service area within 150 m (OSM)."""
    HOST = {6: "otopark", 7: "akaryakıt istasyonu", 9: "otoyol tesisi"}
    g = h.grid
    if g.mask[i]:
        return {"hours": "yok", "wheelchair": "bilinmiyor"}
    x, y = g.xy(i)
    P = h.win.poi
    best, bd = None, 0.15
    for row in P:
        if int(row[2]) in HOST:
            d = float(np.hypot(row[0] - x, row[1] - y))
            if d < bd:
                bd, best = d, row
    if best is None:
        return {"hours": "bilinmiyor", "wheelchair": "bilinmiyor"}
    hh, ww = int(best[3]) & 3, int(best[3]) >> 2
    return {"hours": ("7/24" if hh == 1 else "belirli saatler" if hh == 2 else "bilinmiyor") + f" ({HOST[int(best[2])]}, OSM)",
            "wheelchair": "var" if ww == 1 else "yok" if ww == 2 else "bilinmiyor"}


def _context(h, cell: int, lon: float, lat: float) -> dict:
    """Facts the demo prints under a reason card: registered vs WorldPop population of the neighbourhood, the nearest KGM count and road class."""
    import math

    from ..services.layers import provider
    A = provider().a
    kx, ky = 111.32 * math.cos(math.radians(lat)), 111.32
    out: dict = {"mahalle": None, "kgm": None, "kgm_line": None}
    k = int(h.grid.mah[cell]) - 1
    if 0 <= k < len(h.win.mah):
        m = h.win.mah[k]
        out["mahalle"] = {"name": m.name, "off": int(m.off or 0), "pop": int(m.pop or 0)}
    best = None
    for q in A.kgm:
        d = math.hypot((q["lon"] - lon) * kx, (q["lat"] - lat) * ky)
        if d <= 3 and (best is None or d < best[0]):
            best = (d, q)
    if best:
        out["kgm"] = {"km": round(best[0], 1), "aadt": int(best[1]["v"][5]), "road": best[1]["road"], "motorway": bool(best[1]["oto"])}
    bl = None
    for l in A.kgml:
        for a, b in zip(l["pts"][:-1], l["pts"][1:]):
            ax, ay, bx, by = (a[0] - lon) * kx, (a[1] - lat) * ky, (b[0] - lon) * kx, (b[1] - lat) * ky
            dx, dy = bx - ax, by - ay
            t = 0 if dx == dy == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / (dx * dx + dy * dy)))
            d = math.hypot(ax + t * dx, ay + t * dy)
            if d <= 0.3 and (bl is None or d < bl[0]):
                bl = (d, l)
    if bl:
        out["kgm_line"] = {"m": round(bl[0] * 1000), "cls": int(bl[1]["cls"]), "motorway": bool(bl[1]["oto"])}
    return out


def _near(h, i: int) -> dict:
    """Plain numbers behind a cell's 0-1 values, for the cell card: people within 400 m (WorldPop pixels whose
    centre is in the disc), metres to the nearest substation, rival DC station and main road. None when unknown."""
    g, w = h.grid, h.win
    x, y = (float(v) for v in g.xy(i))
    people = None
    if len(w.pop_pv):
        d2 = (np.asarray(w.pop_px) - x) ** 2 + (np.asarray(w.pop_py) - y) ** 2
        people = round(float(np.asarray(w.pop_pv, np.float64)[d2 <= 0.16].sum()))

    def metres(pts) -> int | None:
        pts = np.asarray(pts, np.float64).reshape(-1, 3) if len(pts) else np.zeros((0, 3))
        if not len(pts):
            return None
        return round(1000 * float(np.hypot(pts[:, 0] - x, pts[:, 1] - y).min()))

    road = float(g.road_d[0][i]) if g.road_d is not None and g.road_d.shape[1] > i else 9.0
    return {"people_400m": people, "trafo_m": metres(w.trafo), "dc_m": metres(g.stations),
            "road_m": round(road * 1000) if road < 9 else None}


@r.get("/grid/{gid}/cell/{cell}")
def cell_info(gid: str, cell: int, p=Depends(need("veri", "uygunluk", "plan", "ilce"))):
    """Facts printed on the card of a clicked cell: opening hours, wheelchair access, the EPDK site on it, the neighbourhood."""
    import math

    from ..services.layers import provider
    h = grids.from_id(gid)
    g = h.grid
    if not 0 <= cell < g.n:
        raise HTTPException(404, "cell outside grid")
    lon, lat = h.lonlat(cell)
    kx, ky = 111.32 * math.cos(math.radians(lat)), 111.32
    r = max(0.08, g.c / 1000 * 0.75)
    best = None
    for q in provider().sites((lon - 0.003, lat - 0.003, lon + 0.003, lat + 0.003)):
        d = math.hypot((q["lon"] - lon) * kx, (q["lat"] - lat) * ky)
        if d <= r and (best is None or d < best[0]):
            best = (d, q)
    site = None
    if best:
        q = best[1]
        site = {"name": q["name"], "brand": q["brand"], "public": bool(q["pub"]), "n_dc": q["ndc"], "n_ac": q["nac"], "kw": q["kw"], "n_rec": q["n"]}
    conf = float(g.conf[cell])
    return {"cell": cell, "lonlat": [lon, lat], "facility": _facility(h, cell), "site": site, **_near(h, cell),
            "confidence_label": "yüksek" if conf > 0.66 else "orta" if conf > 0.4 else "düşük",
            "neighbourhood": neighbourhood_name(h, cell), "context": _context(h, cell, lon, lat)}


@r.get("/plans/{pid}/explain/{cell}")
def explain_cell(pid: int, cell: int, b: int | None = None, s: Session = Depends(get_session),
                 p=Depends(need("plan:gerekce"))):
    pl = plan_dict(s, _get(s, pid))
    h = grids.from_id(pl["grid_id"])
    g = h.grid
    if not 0 <= cell < g.n:
        raise HTTPException(404, "cell outside grid")
    we = np.asarray(pl["weights"])
    sc = score(g.crit, we, g.el)
    kw = plan_kw(h, pl["k"], pl["d_min"], pl["alpha"], pl["locks"], pl["bans"])
    plan = choose(g, sc, kw, pl["selection"])
    parts, total = contrib(g.crit, we, cell)
    lon, lat = h.lonlat(cell)
    conf = float(g.conf[cell])
    ru = b if b is not None else explain.runner_up(g, sc, plan.picks)
    out = {"cell": cell, "name": cell_name(cell, g.nx), "lonlat": [lon, lat], "neighbourhood": neighbourhood_name(h, cell),
           "score": float(sc[cell]), "parts": parts, "total": total, "mask": int(g.mask[cell]),
           "confidence": conf, "confidence_label": "yüksek" if conf > 0.66 else "orta" if conf > 0.4 else "düşük",
           "facility": _facility(h, cell), "charger": explain.charger_type(g, cell, h.params.charger_rule),
           "slope_ok": bool(g.mask[cell] != 3), "picked": cell in plan.picks,
           "why_not": explain.why_not(g, sc, plan, cell, pl["d_min"], kw["bans"]),
           "tkgm_url": f"https://parselsorgu.tkgm.gov.tr/#ara/cografi/{lat:.6f}/{lon:.6f}",
           "compare": explain.compare(g.crit, we, cell, ru) if ru is not None and ru >= 0 else None}
    out["context"] = _context(h, cell, lon, lat)
    if out["why_not"]["code"] == "score":           # LP threshold only makes sense when the score is the reason
        weakest = min(plan.picks, key=lambda i: sc[i])
        out["min_l1"] = explain.min_l1_change(g.crit, we, cell, weakest)
    return out


@r.post("/plans/{pid}/whatif/{cell}")
def whatif(pid: int, cell: int, s: Session = Depends(get_session), p=Depends(need("plan:gerekce"))):
    pl = plan_dict(s, _get(s, pid))
    return {"job_id": jobs.submit("whatif", {"grid_id": pl["grid_id"], "weights": pl["weights"], "k": pl["k"],
                                             "d_min": pl["d_min"], "alpha": pl["alpha"], "locks": pl["locks"],
                                             "bans": pl["bans"], "cell": cell})}


@r.post("/plans/{pid}/tests")
def tests(pid: int, s: Session = Depends(get_session), p=Depends(need("guven:test"))):
    pl = plan_dict(s, _get(s, pid))
    return {"job_id": jobs.submit("tests", {"grid_id": pl["grid_id"], "weights": pl["weights"], "k": pl["k"],
                                            "d_min": pl["d_min"], "alpha": pl["alpha"], "locks": pl["locks"], "bans": pl["bans"],
                                            "selection": pl["selection"]})}


@r.get("/jobs/{jid}")
def job(jid: str, s: Session = Depends(get_session), p=Depends(need("plan", "guven", "onay", "ilce"))):
    j = s.get(Job, jid)
    if j is None:
        raise HTTPException(404, "job not found")
    return {"id": str(j.id), "kind": j.kind, "status": j.status, "progress": j.progress, "result": j.result, "error": j.error}


@r.delete("/jobs/{jid}")
def job_cancel(jid: str, p=Depends(need("plan", "guven", "ilce"))):
    jobs.cancel(jid)
    return {"id": jid, "status": "cancelled"}


def _hard_fails(s: Session, pl: dict) -> list[int]:
    """Suggestions of a Yer seç plan whose hard rules (slope, excluded area, 300 m spacing) do not hold."""
    if not pl.get("yer_sec") or not pl["picks"]:
        return []
    from .advise import parking_sites
    from .yersec import plan_checks
    h = grids.from_id(pl["grid_id"])
    sites = parking_sites(s, h)
    bad = []
    for q in pl["picks"]:
        hr = plan_checks(s, pl, q["seq"], sites)["hard_rules"]
        if not (hr["slope_ok"] and hr["not_excluded"] and hr["spacing_ok"]):
            bad.append(q["seq"])
    return bad


@r.post("/plans/{pid}/submit")
def submit(pid: int, body: SubmitIn, s: Session = Depends(get_session), p: Principal = Depends(need("plan:plan"))):
    """Analyst: "Onaya gönder" with an optional note and the money inputs typed on the reason card."""
    pr = _get(s, pid)
    _set_review(pr, "gonderildi", p.role, note=body.note.strip() or None, money_inputs=body.money_inputs, reason=None)
    s.flush()
    return plan_dict(s, pr)


@r.post("/plans/{pid}/return")
def send_back(pid: int, body: ReturnIn, s: Session = Depends(get_session), p: Principal = Depends(need("onay"))):
    """Decision maker: "Geri gönder" with a reason; the analyst sees it as a red strip."""
    if p.role != "karar":
        raise HTTPException(403, "only the decision maker role sends a plan back")
    if not body.reason.strip():
        raise HTTPException(422, "Geri gönderme nedeni zorunlu")
    pr = _get(s, pid)
    _set_review(pr, "geri_gonderildi", p.role, reason=body.reason.strip())
    s.flush()
    return plan_dict(s, pr)


@r.post("/plans/{pid}/field-request")
def field_request(pid: int, body: FieldRequestIn, s: Session = Depends(get_session), p: Principal = Depends(need("plan:plan"))):
    """Analyst: "Saha kontrolü iste" -> the suggestion goes to the top of the Saha role's task list and to its bell.
    A site that was checked before can be asked again (a new request). While a request of the site is open,
    asking again keeps that request and only takes the new note."""
    _get(s, pid)
    if s.get(PlanPick, (pid, body.seq)) is None:
        raise HTTPException(404, "öneri bulunamadı")
    note = (body.note or "").strip() or None
    fr = s.scalar(select(FieldRequest).where(FieldRequest.plan_id == pid, FieldRequest.seq == body.seq,
                                             FieldRequest.status.in_(REQUEST_OPEN)).order_by(FieldRequest.id.desc()))
    if fr is None:
        fr = FieldRequest(plan_id=pid, seq=body.seq, note=note, status="istendi", requested_by=p.id,
                          requested_at=dt.datetime.now(dt.timezone.utc))
        s.add(fr)
    elif body.note is not None:
        fr.note = note
    s.commit()      # before the answer goes out: the page reads the plan again at once
    return {"plan_id": pid, "field_request": _asked(s, pid), "request": request_dict(fr, request_names(s, [fr]))}


@r.post("/plans/{pid}/approve")
def approve(pid: int, body: ApproveIn, s: Session = Depends(get_session), p: Principal = Depends(need("onay"))):
    if p.role not in ("karar",):
        raise HTTPException(403, "only the decision maker role approves")
    pr = _get(s, pid)
    pl = plan_dict(s, pr)
    bad = _hard_fails(s, pl)
    if bad:
        raise HTTPException(422, "Sert kural tutmayan öneri var (" + ", ".join(f"Öneri {b}" for b in bad) + "): önce Yer seç'te düzeltin")
    if (pl["locks"] or pl["bans"]) and not (body.reason or pr.reason or "").strip():
        raise HTTPException(422, "Kilit / yasak varsa gerekçe zorunlu (OFR-06)")
    if not body.reason.strip():
        raise HTTPException(422, "Onay gerekçesi zorunlu")
    snap = current_snapshot(s)
    s.add(Approval(plan_id=pid, role=p.role, reason=body.reason.strip(), snapshot_id=snap))
    _set_review(pr, "onaylandi", p.role, reason=body.reason.strip())
    s.flush()
    return plan_dict(s, pr)


@r.post("/plans/{pid}/replay")
def replay(pid: int, s: Session = Depends(get_session), p=Depends(need("onay"))):
    """Same data + same weights = same plan (OFR-10, NFR-03)."""
    pl = plan_dict(s, _get(s, pid))
    key = GridKey.decode(pl["grid_id"])
    h = grids.get(key)
    if pl["yer_sec"]:
        return _replay_yer_sec(s, pl, h)
    res = preview(h, pl["weights"], pl["k"], pl["d_min"], pl["alpha"], pl["locks"], pl["bans"], pl["phased"], pl["power_idx"] or 1,
                  method=pl["selection"])
    same = [q["cell"] for q in res["picks"]] == [q["cell"] for q in pl["picks"]]
    cur = current_snapshot(s)
    out = {"identical": same, "coverage": res["coverage"], "stored_coverage": pl["coverage"], "snapshot": key.snapshot,
           "current_snapshot": cur}
    if cur != key.snapshot:
        h2 = grids.get(key.replace(snapshot=cur))
        r2 = preview(h2, pl["weights"], pl["k"], pl["d_min"], pl["alpha"], pl["locks"], pl["bans"], method=pl["selection"])
        out["with_current_data"] = {"coverage": r2["coverage"], "picks": r2["picks"]}
    return out


def _replay_yer_sec(s: Session, pl: dict, h) -> dict:
    """A Yer seç plan replays its own search: same cell, radius, count and weights."""
    from types import SimpleNamespace

    from .advise import parking_sites
    ys = pl["yer_sec"]
    req = SimpleNamespace(cell_id=ys["cell_id"], radius_m=ys["radius_m"], count=ys["count"], levels=ys.get("levels"),
                          weights=pl["weights"])
    ans = yersec.run(h, req, parking_sites(s, h))
    same = [q["cell"] for q in ans["suggestions"]] == [q["cell"] for q in pl["picks"]]
    cov = yersec.as_plan(h, ans)["coverage"]
    return {"identical": same, "coverage": cov, "stored_coverage": pl["coverage"], "snapshot": h.key.snapshot,
            "current_snapshot": current_snapshot(s)}


@r.post("/plans/{pid}/share")
def share(pid: int, s: Session = Depends(get_session), p=Depends(need("onay", "guven:senaryo"))):
    pr = _get(s, pid)
    if not pr.share_token:
        pr.share_token = secrets.token_urlsafe(8)
        s.flush()
    return {"token": pr.share_token, "url": f"/share/{pr.share_token}"}


@r.get("/share/{token}")
def open_share(token: str, s: Session = Depends(get_session), p=Depends(need("onay", "plan:gerekce", "guven:senaryo"))):
    pr = s.scalar(select(PlanRun).where(PlanRun.share_token == token))
    if pr is None:
        raise HTTPException(404, "link not found")
    return plan_dict(s, pr)


@r.get("/plans/{pid}/export")
def export(pid: int, format: str = Query("geojson", pattern="^(geojson|csv|gpkg|pdf|html)$"),
           s: Session = Depends(get_session), p=Depends(need("onay", "plan:gerekce", "plan:plan"))):
    pr = _get(s, pid)
    pl = plan_dict(s, pr)
    h = grids.from_id(pl["grid_id"]) if pl["grid_id"] else None
    for q in pl["picks"]:
        if h is not None:
            q["cell_name"] = cell_name(q["cell"], h.grid.nx)
    ass = [dict(key=a.key, value=a.value, source=a.source, tr_validated=a.tr_validated)
           for a in s.scalars(select(Assumption).where(Assumption.plan_id == pid).order_by(Assumption.id))]
    from ..services.layers import provider
    pl["data_date"] = provider().a.meta.get("dates", {}).get("epdk")
    fn = f"sarjkarar_{pl['code']}"
    if format == "geojson":
        return Response(json.dumps(exporting.geojson(pl, pl["picks"], ass), ensure_ascii=False),
                        media_type="application/geo+json", headers={"Content-Disposition": f'attachment; filename="{fn}.geojson"'})
    if format == "csv":
        return Response(exporting.csv_text(pl, pl["picks"]), media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": f'attachment; filename="{fn}.csv"'})
    if format == "gpkg":
        return Response(exporting.gpkg_bytes(pl, pl["picks"]), media_type="application/geopackage+sqlite3",
                        headers={"Content-Disposition": f'attachment; filename="{fn}.gpkg"'})
    html = exporting.report_html(pl, pl["picks"], ass, pl["approvals"])
    if format == "pdf":
        pdf = exporting.pdf_bytes(html)
        if pdf is not None:
            return Response(pdf, media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="{fn}.pdf"'})
    return Response(html, media_type="text/html; charset=utf-8")


# ------------------------------------------------------------------ scenarios, backtest

@r.post("/scenarios/compare")
def compare(body: CompareIn, p=Depends(need("guven:senaryo"))):
    h = grids.from_id(body.grid_id)
    return compare_plans(h, body.a, body.b, body.k, body.d_min, body.alpha)


@r.get("/scenarios/presets")
def presets(w: str | None = Query(None, description="comma separated 7 weights (old weight screens)"),
            p=Depends(need("guven:senaryo", "plan:plan"))):
    """With `w`: the old answer {key: {name, weights}} (plus `levels` where the preset has them).
    Without `w` (#70, #73): [{key, label, levels, weights}] of the presets that have Az / Orta / Çok levels."""
    sc = config()["scenarios"]
    if w is None:
        out = []
        for k, v in sc.items():
            if v.get("levels"):
                out.append({"key": k, "label": v.get("levels_name", v["name"]), "levels": levels_of(v["levels"]),
                            "weights": [round(float(x), 4) for x in weights_from_levels(v["levels"])]})
        return out
    base = [float(x) for x in w.split(",")]
    out = {}
    for k, v in sc.items():
        if v.get("equal"):
            out[k] = {"name": v["name"], "weights": [1 / 7] * 7}
        elif v.get("shift"):
            out[k] = {"name": v["name"], "weights": shift_w(base, v["shift"][0], v["shift"][1]).tolist()}
        else:
            out[k] = {"name": v["name"], "weights": base}
        if v.get("levels"):
            out[k]["levels"] = levels_of(v["levels"])
    return out


@r.post("/backtest")
def backtest(body: BacktestIn, p=Depends(need("guven:gecmis"))):
    h0 = grids.from_id(body.grid_id)
    try:
        return run_backtest(h0, body.source, body.weights, body.d_min, body.alpha)
    except ValueError as e:
        raise HTTPException(422, str(e))
