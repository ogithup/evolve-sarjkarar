from __future__ import annotations

import datetime as dt

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from ..auth import PERM, ROLES, Principal, current, make_token
from ..db import get_session
from ..models import AhpAnswer, AppUser, Expert, FieldCheck, FieldRequest, PlanMark, WeightSet
from ..schemas import LoginIn

r = APIRouter(tags=["auth"])


@r.post("/auth/login")
def login(body: LoginIn, s: Session = Depends(get_session)):
    if body.role not in ROLES:
        raise HTTPException(422, "unknown role")
    if not body.consent_read:
        raise HTTPException(422, "KVKK aydınlatma metni onaylanmalı")
    u = s.scalar(select(AppUser).where(AppUser.pseudonym == body.pseudonym))
    if u is None:
        u = AppUser(pseudonym=body.pseudonym, role=body.role, consent_read=True, consent_store=body.consent_store,
                    delete_after=dt.date(2027, 7, 15) + dt.timedelta(days=183))   # project end + 6 months
        s.add(u)
        s.flush()
    else:
        u.role, u.consent_store = body.role, body.consent_store
    return {"token": make_token(u.id, u.role, u.pseudonym), "user": {"id": u.id, "pseudonym": u.pseudonym, "role": u.role,
            "consent_store": u.consent_store}, "views": PERM[u.role]}


@r.get("/me")
def me(p: Principal = Depends(current)):
    return {"id": p.id, "role": p.role, "pseudonym": p.alias, "views": PERM[p.role]}


@r.delete("/me/data")
def delete_my_data(p: Principal = Depends(current), s: Session = Depends(get_session)):
    """KVKK 'Verilerimi sil': the user's AHP answers, expert form, consent records and own plan marks
    (★, private note, first open; #121) go. Field checks keep their answers but no longer name the user (#128)."""
    ex = [e.id for e in s.scalars(select(Expert).where(Expert.user_id == p.id))]
    n = 0
    if ex:
        n = s.execute(delete(AhpAnswer).where(AhpAnswer.expert_id.in_(ex))).rowcount
        s.execute(delete(Expert).where(Expert.id.in_(ex)))
    s.execute(delete(WeightSet).where(WeightSet.consent_id == p.id))
    marks = s.execute(delete(PlanMark).where(PlanMark.user_id == p.id)).rowcount
    # field reports (#128) are about a place and stay; only the link to this user goes
    sent = s.execute(update(FieldCheck).where(FieldCheck.created_by == p.id).values(created_by=None)).rowcount
    s.execute(update(FieldCheck).where(FieldCheck.status_by == p.id).values(status_by=None))
    s.execute(update(FieldRequest).where(FieldRequest.requested_by == p.id).values(requested_by=None))   # #133
    u = s.get(AppUser, p.id)
    if u:
        u.consent_store = False
    return {"deleted_answers": n, "deleted_forms": len(ex), "deleted_plan_marks": marks, "unlinked_field_checks": sent}
