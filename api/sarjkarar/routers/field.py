from __future__ import annotations

import base64
import datetime as dt
import io
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from .. import jobs
from ..auth import Principal, need
from ..core.geom import cell_name
from ..db import get_session
from ..models import AppUser, FieldCheck, FieldRequest, PlanPick, PlanRun
from ..schemas import FieldCheckIn, FieldRequestPatch, FieldStatusIn
from ..services import fieldreports
from ..services.fieldreports import REQUEST_OPEN
from ..settings import config, settings
from .plans import request_dict, request_names

r = APIRouter(tags=["field & admin"])


def _answers(fc: FieldCheck) -> dict:
    return {"site_ok": fc.site_ok, "open_24_7": fc.open_24_7, "accessible_parking": fc.accessible_parking, "panel_near": fc.panel_near}


def _cell(pr: PlanRun, pk: PlanPick) -> str:
    return cell_name(pk.cell_index, round(config()["window_km"][0] * 1000 / pr.cell_m))


def _iso(d: dt.datetime | None) -> str | None:
    return d.isoformat() if d else None


@r.get("/field/tasks")
def tasks(s: Session = Depends(get_session), p: Principal = Depends(need("saha"))):
    """Sites of the latest plans, most debated first (lowest MC stability), with the field checklist and the problem chips."""
    out = []
    kinds = config()["field_issue_kinds"]
    latest = list(s.scalars(select(PlanRun).order_by(PlanRun.id.desc()).limit(3)))
    # every open request counts, however old its plan is (#133); a site has at most one open request
    open_req: dict[tuple[int, int], FieldRequest] = {
        (fr.plan_id, fr.seq): fr for fr in s.scalars(select(FieldRequest).where(FieldRequest.status.in_(REQUEST_OPEN)).order_by(FieldRequest.id))}
    # and the sites this field worker checked in the last 30 days, so that "Kontrol ettiklerim" keeps them
    since = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=30)
    own = set(s.scalars(select(FieldCheck.plan_id).where(FieldCheck.created_by == p.id, FieldCheck.received_at >= since)))
    more = ({k[0] for k in open_req} | own) - {q.id for q in latest}
    asked = list(s.scalars(select(PlanRun).where(PlanRun.id.in_(more)).order_by(PlanRun.id.desc()))) if more else []
    names = {u.id: u.pseudonym for u in s.scalars(select(AppUser).join(FieldCheck, FieldCheck.status_by == AppUser.id)
                                                   .where(FieldCheck.plan_id.in_([q.id for q in latest + asked])))}
    for pr in latest + asked:
        rates = {}
        mc = (pr.params or {}).get("mc_job")
        if mc:
            res = s.execute(text("SELECT result FROM job WHERE id=:i AND status='done'"), {"i": mc}).scalar()
            for site in ((res or {}).get("mc", {}).get("sites", [])):
                rates[site["seq"]] = site["rate"]
        done: dict[int, FieldCheck] = {}
        mine: dict[int, FieldCheck] = {}
        for fc in s.scalars(select(FieldCheck).where(FieldCheck.plan_id == pr.id).order_by(FieldCheck.id)):
            done[fc.seq] = fc
            if fc.created_by == p.id:
                mine[fc.seq] = fc
        for pk in s.scalars(select(PlanPick).where(PlanPick.plan_id == pr.id)):
            from geoalchemy2.shape import to_shape
            pt = to_shape(pk.geom)
            lon, lat = pt.x, pt.y
            last = mine.get(pk.seq) or done.get(pk.seq)
            fr = open_req.get((pr.id, pk.seq))
            out.append({"plan_id": pr.id, "plan": pr.code, "seq": pk.seq, "lonlat": [lon, lat], "neighbourhood": pk.neighbourhood,
                        "district_name": (pr.params or {}).get("district_name"),
                        "cell": _cell(pr, pk), "charger": pk.charger, "kw": pk.kw,
                        "stability": rates.get(pk.seq), "checked": pk.seq in done, "mine": pk.seq in mine,
                        "requested": fr is not None, "requested_at": _iso(fr.requested_at) if fr else None,
                        "request_id": fr.id if fr else None, "request_note": fr.note if fr else None,
                        "last": {"checked_at": _iso(last.checked_at), "kind": fieldreports.kind(_answers(last), last.issues or [], last.observation),
                                 "sentence": fieldreports.sentence(_answers(last), last.issues or [], last.observation, kinds),
                                 # the analyst's answer to the report (#136): yeni / goruldu / cozuldu
                                 "status": last.status, "status_at": _iso(last.status_at),
                                 "status_by": names.get(last.status_by)} if last else None})
    # "Saha kontrolü iste" from Güven ve onay first, then the most debated sites
    out = [t for t in out if t["requested"] or t["mine"] or t["plan_id"] in {q.id for q in latest}]
    # a site asked again after a check is open work again, so it sorts with the requested ones
    out.sort(key=lambda t: (t["checked"] and not t["requested"], not t["requested"], t["stability"] if t["stability"] is not None else 2))
    return {"tasks": out, "checklist": config()["field_checklist"],
            "issue_kinds": [{"key": k, "label": v} for k, v in kinds.items()]}


def _strip_exif(b: bytes) -> bytes:
    """Re-encode JPEG without metadata if Pillow is present; otherwise drop APP1 (EXIF) segments by hand."""
    try:
        from PIL import Image
        im = Image.open(io.BytesIO(b))
        out = io.BytesIO()
        im.convert("RGB").save(out, "JPEG", quality=85)
        return out.getvalue()
    except Exception:
        if b[:2] != b"\xff\xd8":
            return b
        o, i = bytearray(b[:2]), 2
        while i + 4 <= len(b) and b[i] == 0xFF and b[i + 1] not in (0xDA,):
            ln = int.from_bytes(b[i + 2:i + 4], "big")
            if b[i + 1] != 0xE1:
                o += b[i:i + 2 + ln]
            i += 2 + ln
        o += b[i:]
        return bytes(o)


@r.post("/field/checks")
def checks(body: FieldCheckIn, s: Session = Depends(get_session), p: Principal = Depends(need("saha"))):
    cu = uuid.UUID(body.client_uuid)
    old = s.scalar(select(FieldCheck).where(FieldCheck.client_uuid == cu))
    if old is not None:                         # idempotent re-send from the offline queue
        return {"id": old.id, "duplicate": True}
    if s.get(PlanRun, body.plan_id) is None:
        raise HTTPException(404, "plan not found")
    photo = None
    if body.photo_b64:
        d = settings.data_dir / "photos"
        d.mkdir(parents=True, exist_ok=True)
        photo = d / f"{cu}.jpg"
        photo.write_bytes(_strip_exif(base64.b64decode(body.photo_b64.split(",")[-1])))
    fc = FieldCheck(plan_id=body.plan_id, seq=body.seq, site_ok=body.site_ok, open_24_7=body.open_24_7,
                    accessible_parking=body.accessible_parking, panel_near=body.panel_near,
                    issues=body.issues, observation=(body.note or "").strip() or None, created_by=p.id,
                    photo_path=str(photo) if photo else None, client_uuid=cu,
                    checked_at=dt.datetime.fromisoformat(body.checked_at) if body.checked_at else dt.datetime.now(dt.timezone.utc))
    s.add(fc)
    s.flush()
    # the check answers the analyst's open request of this site (#133), whether or not the page named it
    for fr in s.scalars(select(FieldRequest).where(FieldRequest.plan_id == body.plan_id, FieldRequest.seq == body.seq,
                                                   FieldRequest.status.in_(REQUEST_OPEN))):
        fr.status, fr.done_at, fr.field_check_id = "kontrol_edildi", dt.datetime.now(dt.timezone.utc), fc.id
    changed = False
    if body.site_ok is False:   # "yer uygun değil" -> the cell becomes mask 4 -> new data snapshot -> plans go stale
        runs = s.execute(text("SELECT coalesce(runs, ARRAY[]::int[]) FROM data_snapshot ORDER BY id DESC LIMIT 1")).scalar() or []
        s.execute(text("INSERT INTO data_snapshot (runs, note) VALUES (:r, :n)"),
                  {"r": list(runs), "n": f"saha kontrolü: plan {body.plan_id} yer {body.seq} uygun değil"})
        changed = True
    return {"id": fc.id, "duplicate": False, "data_changed": changed,
            "report": fieldreports.kind(_answers(fc), fc.issues, fc.observation) != "ok"}


def _report(fc: FieldCheck, pr: PlanRun, pk: PlanPick, names: dict[int, str]) -> dict:
    from geoalchemy2.shape import to_shape
    pt = to_shape(pk.geom)
    answers, issues = _answers(fc), list(fc.issues or [])
    labels = config()["field_issue_kinds"]
    return {"id": fc.id, "plan_id": pr.id, "plan": pr.code, "seq": fc.seq, "lonlat": [float(pt.x), float(pt.y)],
            "district_idx": (pr.params or {}).get("district_idx"), "district_name": (pr.params or {}).get("district_name"),
            "neighbourhood": pk.neighbourhood, "cell": _cell(pr, pk), "answers": answers, "issues": issues,
            "issue_labels": [labels.get(k, k) for k in issues], "note": fc.observation, "has_photo": bool(fc.photo_path),
            "checked_at": _iso(fc.checked_at), "by": names.get(fc.created_by), "status": fc.status,
            "status_by": names.get(fc.status_by), "status_at": _iso(fc.status_at),
            "kind": fieldreports.kind(answers, issues, fc.observation),
            "sentence": fieldreports.sentence(answers, issues, fc.observation, labels)}


def _names(s: Session, rows: list[FieldCheck]) -> dict[int, str]:
    ids = {i for fc in rows for i in (fc.created_by, fc.status_by) if i is not None}
    return {u.id: u.pseudonym for u in s.scalars(select(AppUser).where(AppUser.id.in_(ids)))} if ids else {}


STATUS = "|".join(fieldreports.STATUSES)


@r.get("/field/reports")
def reports(district: int | None = None, status: str | None = Query(None, pattern=f"^({STATUS})(,({STATUS}))*$"),
            include_ok: bool = False, days: int = Query(30, ge=1, le=365),
            s: Session = Depends(get_session), p: Principal = Depends(need("onay"))):
    """Field checks that report a problem, newest first, for the analyst's bell and the Veri map (the decision maker
    may read them). Without `district` (a district index) the reports of every district come, as the bell needs them
    (#131); each one names its district. `include_ok` adds the checks with no problem ("sorun yok")."""
    since = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=days)
    q = (select(FieldCheck, PlanRun, PlanPick).join(PlanRun, PlanRun.id == FieldCheck.plan_id)
         .join(PlanPick, (PlanPick.plan_id == FieldCheck.plan_id) & (PlanPick.seq == FieldCheck.seq))
         .where(FieldCheck.received_at >= since).order_by(FieldCheck.id.desc()))
    if status:
        q = q.where(FieldCheck.status.in_(status.split(",")))
    rows = [(fc, pr, pk) for fc, pr, pk in s.execute(q).all()
            if district is None or (pr.params or {}).get("district_idx") == district]
    names = _names(s, [fc for fc, _, _ in rows])
    out = [x for x in (_report(fc, pr, pk, names) for fc, pr, pk in rows) if include_ok or x["kind"] != "ok"]
    return {"reports": out, "unseen": sum(1 for x in out if x["status"] == "yeni" and x["kind"] != "ok"), "days": days}


def _check(s: Session, rid: int) -> FieldCheck:
    fc = s.get(FieldCheck, rid)
    if fc is None:
        raise HTTPException(404, "report not found")
    return fc


@r.get("/field/reports/{rid}/photo")
def report_photo(rid: int, s: Session = Depends(get_session), p: Principal = Depends(need("onay"))):
    """The stored photo of a field check (EXIF already stripped); the path on disk is never sent."""
    fc = _check(s, rid)
    path = Path(fc.photo_path) if fc.photo_path else None
    if path is None or not path.is_file():
        raise HTTPException(404, "no photo")
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"})


@r.patch("/field/reports/{rid}")
def report_status(rid: int, body: FieldStatusIn, s: Session = Depends(get_session), p: Principal = Depends(need("plan:plan"))):
    """Analyst: Görüldü / Çözüldü. The state is shared, so the count drops for every analyst."""
    fc = _check(s, rid)
    fc.status, fc.status_by, fc.status_at = body.status, p.id, dt.datetime.now(dt.timezone.utc)
    s.commit()      # before the answer goes out: the page reads the list again at once
    pr, pk = s.get(PlanRun, fc.plan_id), s.get(PlanPick, (fc.plan_id, fc.seq))
    if pr is None or pk is None:
        return {"id": fc.id, "status": fc.status}
    return _report(fc, pr, pk, _names(s, [fc]))


def _answered(s: Session, p: Principal):
    """The caller's own reports (#136) an analyst marked Görüldü / Çözüldü in the last 30 days, newest answer first."""
    since = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=30)
    rows = s.execute(select(FieldCheck, PlanRun, PlanPick).join(PlanRun, PlanRun.id == FieldCheck.plan_id)
                     .join(PlanPick, (PlanPick.plan_id == FieldCheck.plan_id) & (PlanPick.seq == FieldCheck.seq))
                     .where(FieldCheck.created_by == p.id, FieldCheck.status != "yeni", FieldCheck.status_at.is_not(None),
                            FieldCheck.status_at >= since)
                     .order_by(FieldCheck.status_at.desc(), FieldCheck.id.desc())).all()
    return [(fc, pr, pk) for fc, pr, pk in rows if fieldreports.kind(_answers(fc), fc.issues or [], fc.observation) != "ok"]


def _unread(fc: FieldCheck) -> bool:
    return fc.sender_seen_at is None or (fc.status_at is not None and fc.sender_seen_at < fc.status_at)


@r.get("/field/my-reports")
def my_reports(s: Session = Depends(get_session), p: Principal = Depends(need("saha"))):
    """Field worker's bell, "Analistin cevapları" (#136): what the analyst did with the reports this field worker sent.
    Only the sender is told; a check with no problem gets no answer."""
    rows = _answered(s, p)
    names = _names(s, [fc for fc, _, _ in rows])
    out = [{**_report(fc, pr, pk, names), "unread": _unread(fc), "sender_seen_at": _iso(fc.sender_seen_at)} for fc, pr, pk in rows]
    return {"reports": out, "unread": sum(1 for x in out if x["unread"])}


@r.post("/field/my-reports/seen")
def my_reports_seen(s: Session = Depends(get_session), p: Principal = Depends(need("saha"))):
    """The field worker opened the bell: every answer shown there is read. A later mark makes it unread again."""
    now = dt.datetime.now(dt.timezone.utc)
    n = 0
    for fc, _, _ in _answered(s, p):
        if _unread(fc):
            fc.sender_seen_at, n = now, n + 1
    s.commit()
    return {"seen": n, "unread": 0}


def _request(s: Session, rid: int) -> FieldRequest:
    fr = s.get(FieldRequest, rid)
    if fr is None:
        raise HTTPException(404, "request not found")
    return fr


@r.get("/field/requests")
def requests(s: Session = Depends(get_session), p: Principal = Depends(need("saha"))):
    """Field worker's bell (#133): the analysts' open requests of every district, newest first."""
    rows = s.execute(select(FieldRequest, PlanRun, PlanPick).join(PlanRun, PlanRun.id == FieldRequest.plan_id)
                     .join(PlanPick, (PlanPick.plan_id == FieldRequest.plan_id) & (PlanPick.seq == FieldRequest.seq))
                     .where(FieldRequest.status.in_(REQUEST_OPEN)).order_by(FieldRequest.id.desc())).all()
    names = request_names(s, [fr for fr, _, _ in rows])
    out = []
    for fr, pr, pk in rows:
        from geoalchemy2.shape import to_shape
        pt = to_shape(pk.geom)
        out.append({**request_dict(fr, names), "plan": pr.code, "lonlat": [float(pt.x), float(pt.y)], "neighbourhood": pk.neighbourhood,
                    "district_idx": (pr.params or {}).get("district_idx"), "district_name": (pr.params or {}).get("district_name"),
                    "cell": _cell(pr, pk), "charger": pk.charger, "kw": pk.kw})
    return {"requests": out, "unopened": sum(1 for x in out if x["status"] == "istendi")}


@r.post("/field/requests/{rid}/opened")
def request_opened(rid: int, s: Session = Depends(get_session), p: Principal = Depends(need("saha"))):
    """The field worker opened the form of a requested site: the analyst's row shows "Saha görevlisi açtı"."""
    fr = _request(s, rid)
    if fr.status == "geri_alindi":
        raise HTTPException(409, "istek geri alındı")
    if fr.status == "istendi":
        fr.status, fr.opened_at = "acildi", dt.datetime.now(dt.timezone.utc)
        s.commit()
    return request_dict(fr, request_names(s, [fr]))


@r.patch("/field/requests/{rid}")
def request_change(rid: int, body: FieldRequestPatch, s: Session = Depends(get_session), p: Principal = Depends(need("plan:plan"))):
    """Analyst: "Notu değiştir" or "İsteği geri al", while the site is not checked yet."""
    fr = _request(s, rid)
    if fr.status not in REQUEST_OPEN:
        raise HTTPException(409, "istek kapandı")
    if body.cancel:
        fr.status = "geri_alindi"
    elif "note" in body.model_fields_set:
        fr.note = (body.note or "").strip() or None
    s.commit()
    return request_dict(fr, request_names(s, [fr]))


@r.post("/admin/refresh/{source}")
def refresh(source: str, dry_run: bool = True, s: Session = Depends(get_session), p: Principal = Depends(need("admin"))):
    from ..services.admin import SCRIPTS
    if source not in SCRIPTS:
        raise HTTPException(404, "unknown source")
    if source == "epdk" and not dry_run:
        last = s.execute(text("SELECT max(fetched_at) FROM source_run WHERE source='epdk'")).scalar()
        if last and (dt.datetime.now(dt.timezone.utc) - last).total_seconds() < 86400:
            raise HTTPException(429, "EPDK günde bir kez yenilenebilir")
    return {"job_id": jobs.submit("refresh", {"source": source, "dry_run": dry_run})}


@r.post("/admin/districts")
def add_district(body: dict, p: Principal = Depends(need("admin"))):
    """New district = one YAML file (FR-01, ONFR-06). Writes config/districts/<slug>.yaml."""
    import yaml

    from ..settings import CONFIG_DIR, district_config
    name = str(body.get("name", "")).strip()
    if not name:
        raise HTTPException(422, "name required")
    slug = name.lower().translate(str.maketrans("çğıöşü ", "cgiosu_"))
    path = CONFIG_DIR / "districts" / f"{slug}.yaml"
    doc = {"name": name, "province": body.get("province", "Ankara"), "default_window": int(body.get("default_window", 0)),
           "neighbourhood_src": body.get("neighbourhood_src", "seffaf"), "overrides": body.get("overrides", {})}
    path.write_text(yaml.safe_dump(doc, allow_unicode=True, sort_keys=False), encoding="utf-8")
    district_config.cache_clear()
    return {"written": str(path.relative_to(CONFIG_DIR.parent)), "config": doc}
