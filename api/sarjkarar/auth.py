"""Pseudonymous login with a role (no names: ONFR-08). Access = demo PERM table."""
from __future__ import annotations

import datetime as dt

import jwt
from fastapi import Depends, HTTPException, Request

from .settings import settings

ROLES = ("analist", "karar", "saha", "yonetici")
# demo PERM; no investor role (ONB-16 out of scope). The Uzman (görüş veren) role was taken out on 24 Dec 2026:
# the expert answers already stored stay in the database and still make the group AHP weights.
PERM = {
    "analist": ["ilce", "veri", "onem", "uygunluk", "plan:plan", "plan:gerekce", "guven:test", "guven:senaryo",
                "guven:gecmis", "onay"],
    "karar": ["plan:gerekce", "guven:senaryo", "onay"],
    "saha": ["saha"],
    "yonetici": ["ilce", "guven:gecmis", "admin"],
}


def can(role: str, view: str) -> bool:
    perms = PERM.get(role, [])
    return any(p == view or p.startswith(view + ":") or view.startswith(p + ":") for p in perms)


def make_token(user_id: int, role: str, pseudonym: str) -> str:
    exp = dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=12)
    return jwt.encode({"sub": str(user_id), "role": role, "alias": pseudonym, "exp": exp}, settings.jwt_secret, "HS256")


class Principal:
    def __init__(self, uid: int, role: str, alias: str):
        self.id, self.role, self.alias = uid, role, alias


def current(request: Request) -> Principal:
    h = request.headers.get("authorization", "")
    tok = h[7:] if h.lower().startswith("bearer ") else request.query_params.get("token")
    if not tok:
        raise HTTPException(401, "login required")
    try:
        c = jwt.decode(tok, settings.jwt_secret, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(401, "invalid token")
    return Principal(int(c["sub"]), c["role"], c.get("alias", ""))


def need(*views: str):
    """Dependency: the caller's role must allow at least one of the views."""
    def dep(p: Principal = Depends(current)) -> Principal:
        if not any(can(p.role, v) for v in views):
            raise HTTPException(403, f"role '{p.role}' cannot use this")
        return p
    return dep
