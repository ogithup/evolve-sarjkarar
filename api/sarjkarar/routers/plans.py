from __future__ import annotations

import json
import secrets

import numpy as np
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from .. import jobs
from ..auth import Principal, need
from ..core import backtest as BT
from ..core import explain
from ..core.equity import access
from ..core.geom import cell_name
from ..core.plan import make_plan, sim_xy
from ..core.robust import shift_w
from ..core.score import contrib, score, topsis
from ..db import get_session
from ..models import Approval, Assumption, Job, PlanGrid, PlanPick, PlanRun, WeightSet
from ..schemas import ApproveIn, BacktestIn, CompareIn, PlanIn
from ..services import exporting, grids
from ..services.grids import GridKey
from ..services.planning import choose, neighbourhood_name, plan_kw, preview, weights_for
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
            "selection": params.get("selection", "greedy")}


def _get(s: Session, pid: int) -> PlanRun:
    pr = s.get(PlanRun, pid)
    if pr is None:
        raise HTTPException(404, "plan not found")
    return pr


@r.post("/plans")
def save_plan(body: PlanIn, s: Session = Depends(get_session), p: Principal = Depends(need("plan:plan"))):
    h = grids.from_id(body.grid_id)
    res = preview(h, body.weights, body.k, body.d_min, body.alpha, body.locks, body.bans, body.phased, body.power_idx)
    st = group_state(s) if body.weight_src == "ahp" else None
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
                         "selection": res["selection"]})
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


@r.get("/plans")
def list_plans(s: Session = Depends(get_session), p=Depends(need("onay", "plan:gerekce"))):
    return [plan_dict(s, pr) for pr in s.scalars(select(PlanRun).order_by(PlanRun.id.desc()).limit(100))]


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
def get_plan(pid: int, s: Session = Depends(get_session), p=Depends(need("onay", "plan:gerekce"))):
    out = plan_dict(s, _get(s, pid))
    out["assumptions"] = [dict(key=a.key, value=a.value, source=a.source, tr_validated=a.tr_validated)
                          for a in s.scalars(select(Assumption).where(Assumption.plan_id == pid).order_by(Assumption.id))]
    return out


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
    return {"cell": cell, "lonlat": [lon, lat], "facility": _facility(h, cell), "site": site,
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


@r.post("/plans/{pid}/approve")
def approve(pid: int, body: ApproveIn, s: Session = Depends(get_session), p: Principal = Depends(need("onay"))):
    if p.role not in ("karar",):
        raise HTTPException(403, "only the decision maker role approves")
    pr = _get(s, pid)
    pl = plan_dict(s, pr)
    if (pl["locks"] or pl["bans"]) and not (body.reason or pr.reason or "").strip():
        raise HTTPException(422, "Kilit / yasak varsa gerekçe zorunlu (OFR-06)")
    if not body.reason.strip():
        raise HTTPException(422, "Onay gerekçesi zorunlu")
    snap = current_snapshot(s)
    s.add(Approval(plan_id=pid, role=p.role, reason=body.reason.strip(), snapshot_id=snap))
    s.flush()
    return plan_dict(s, pr)


@r.post("/plans/{pid}/replay")
def replay(pid: int, s: Session = Depends(get_session), p=Depends(need("onay"))):
    """Same data + same weights = same plan (OFR-10, NFR-03)."""
    pl = plan_dict(s, _get(s, pid))
    key = GridKey.decode(pl["grid_id"])
    h = grids.get(key)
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
    g = h.grid
    out = {}
    stations = g.stations[:, :2] if len(g.stations) else np.zeros((0, 2))
    before = access(g, stations, h.params.access_r)
    for lab, w in (("a", body.a), ("b", body.b)):
        we, _ = weights_for(h, w)
        sc = score(g.crit, we, g.el)
        pl = make_plan(g, sc, body.k, body.d_min, body.alpha, cover_r=h.params.cover_r)
        xy = np.column_stack(g.xy(np.asarray(pl.picks))) if pl.picks else np.zeros((0, 2))
        after = access(g, np.vstack([stations, xy]), h.params.access_r)
        tp = topsis(g.crit, we, g.el)
        t5 = make_plan(g, tp, 5, body.d_min, 1.0)
        s5 = make_plan(g, sc, 5, body.d_min, 1.0)
        txy = np.column_stack(g.xy(np.asarray(t5.picks))) if t5.picks else np.zeros((0, 2))
        sxy = np.column_stack(g.xy(np.asarray(s5.picks))) if s5.picks else np.zeros((0, 2))
        same5 = int(sum((np.hypot(*(txy - u).T) <= h.params.sim_tol_km).any() for u in sxy)) if len(txy) else 0
        out[lab] = {"weights": we.tolist(), "picks": [{"cell": i, "lonlat": list(h.lonlat(i)), "score": float(sc[i])} for i in pl.picks],
                    "coverage": pl.coverage, "mean": pl.mean, "access_before": before, "access_after": after,
                    "topsis_same_top5": same5}
    xa = np.column_stack(g.xy(np.asarray([q["cell"] for q in out["a"]["picks"]]))) if out["a"]["picks"] else np.zeros((0, 2))
    xb = np.column_stack(g.xy(np.asarray([q["cell"] for q in out["b"]["picks"]]))) if out["b"]["picks"] else np.zeros((0, 2))
    common = int(sum((np.hypot(*(xb - u).T) <= 0.3).any() for u in xa)) if len(xb) else 0
    out["common"] = common
    out["different"] = len(xa) - common
    out["similarity"] = sim_xy(xa, xb)
    return out


@r.get("/scenarios/presets")
def presets(w: str = Query(..., description="comma separated 7 weights"), p=Depends(need("guven:senaryo"))):
    base = [float(x) for x in w.split(",")]
    sc = config()["scenarios"]
    out = {}
    for k, v in sc.items():
        if v.get("equal"):
            out[k] = {"name": v["name"], "weights": [1 / 7] * 7}
        elif v.get("shift"):
            out[k] = {"name": v["name"], "weights": shift_w(base, v["shift"][0], v["shift"][1]).tolist()}
        else:
            out[k] = {"name": v["name"], "weights": base}
    return out


@r.post("/backtest")
def backtest(body: BacktestIn, p=Depends(need("guven:gecmis"))):
    h0 = grids.from_id(body.grid_id)
    src = body.source
    if src not in ("epdk",) and not src.startswith("ocm"):
        raise HTTPException(422, "source must be ocm2023, ocm2025 or epdk")
    h = grids.get(h0.key.replace(stations=src))
    win = h.win
    if src == "epdk":
        old, later, n_old = BT.split_seq(h.sites_xy, win.bound, win.W, win.H, config()["backtest"]["epdk_seq_cut"])
    else:
        from ..services.layers import provider
        O = provider().ocm(h.frame.box(1.6))
        if len(O):
            x, y = h.frame.xy(O[:, 0], O[:, 1])
            O = np.column_stack([x, y, O[:, 2], O[:, 3]])
        old, later, n_old = BT.split_ocm(O, h.sites_xy, win.bound, win.W, win.H, int(src[3:]))
    bt = config()["backtest"]
    we, _ = weights_for(h, body.weights)
    res = BT.run(h.grid, we, later, bt["k"], body.d_min, body.alpha, bt["hit_r"], bt["random_trials"], bt["seed"])
    res["picks_lonlat"] = [list(h.lonlat(i)) for i in res["picks"]]
    res["later_lonlat"] = [list(map(float, h.frame.lonlat(x, y))) for x, y in later]
    res["n_old"] = n_old
    res["source"] = src
    res["note"] = ("EPDK numarası ≤ 8.500 (≈ 2023 sonu, tahmin)" if src == "epdk"
                   else f"Open Charge Map'e {src[3:]} öncesinde eklenen kayıtlar (OCM tarihi siteye eklenme günüdür)")
    return res
