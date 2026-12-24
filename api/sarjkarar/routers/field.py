from __future__ import annotations

import base64
import datetime as dt
import io
import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from .. import jobs
from ..auth import Principal, need
from ..db import get_session
from ..models import FieldCheck, PlanPick, PlanRun
from ..schemas import FieldCheckIn
from ..settings import config, settings

r = APIRouter(tags=["field & admin"])


@r.get("/field/tasks")
def tasks(s: Session = Depends(get_session), p=Depends(need("saha"))):
    """Sites of the latest plans, most debated first (lowest MC stability), with the field checklist."""
    out = []
    latest = list(s.scalars(select(PlanRun).order_by(PlanRun.id.desc()).limit(3)))
    asked = [pr for pr in s.scalars(select(PlanRun).where(PlanRun.params["field_request"].isnot(None)).order_by(PlanRun.id.desc()).limit(10))
             if pr.id not in {q.id for q in latest}]
    for pr in latest + asked:
        req = set((pr.params or {}).get("field_request") or [])
        rates = {}
        mc = (pr.params or {}).get("mc_job")
        if mc:
            res = s.execute(text("SELECT result FROM job WHERE id=:i AND status='done'"), {"i": mc}).scalar()
            for site in ((res or {}).get("mc", {}).get("sites", [])):
                rates[site["seq"]] = site["rate"]
        done = {fc.seq for fc in s.scalars(select(FieldCheck).where(FieldCheck.plan_id == pr.id))}
        for pk in s.scalars(select(PlanPick).where(PlanPick.plan_id == pr.id)):
            from geoalchemy2.shape import to_shape
            pt = to_shape(pk.geom)
            lon, lat = pt.x, pt.y
            out.append({"plan_id": pr.id, "plan": pr.code, "seq": pk.seq, "lonlat": [lon, lat], "neighbourhood": pk.neighbourhood,
                        "stability": rates.get(pk.seq), "checked": pk.seq in done,
                        "requested": pk.seq in req})
    # "Saha kontrolü iste" from Güven ve onay first, then the most debated sites
    out = [t for t in out if t["requested"] or t["plan_id"] in {q.id for q in latest}]
    out.sort(key=lambda t: (t["checked"], not t["requested"], t["stability"] if t["stability"] is not None else 2))
    return {"tasks": out, "checklist": config()["field_checklist"]}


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
def checks(body: FieldCheckIn, s: Session = Depends(get_session), p=Depends(need("saha"))):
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
                    photo_path=str(photo) if photo else None, client_uuid=cu,
                    checked_at=dt.datetime.fromisoformat(body.checked_at) if body.checked_at else dt.datetime.now(dt.timezone.utc))
    s.add(fc)
    s.flush()
    changed = False
    if not body.site_ok:   # "yer uygun değil" -> the cell becomes mask 4 -> new data snapshot -> plans go stale
        runs = s.execute(text("SELECT coalesce(runs, ARRAY[]::int[]) FROM data_snapshot ORDER BY id DESC LIMIT 1")).scalar() or []
        s.execute(text("INSERT INTO data_snapshot (runs, note) VALUES (:r, :n)"),
                  {"r": list(runs), "n": f"saha kontrolü: plan {body.plan_id} yer {body.seq} uygun değil"})
        changed = True
    return {"id": fc.id, "duplicate": False, "data_changed": changed}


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
