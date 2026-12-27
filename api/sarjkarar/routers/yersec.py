"""Yer seç, reason card and Güven endpoints (#71, #72, #73). Contract: docs/sprint/CONTRACTS.md."""
from __future__ import annotations

import datetime as dt

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from .. import jobs
from ..auth import Principal, need
from ..db import get_session
from ..schemas import FinanceBatchIn, MoneySaveIn, ThresholdsIn, TrustIn, YerSecIn
from ..services import grids, money, trust, yersec
from ..settings import config
from .advise import parking_sites
from .plans import _get, plan_dict

r = APIRouter(tags=["yer-sec"])


def _grid(gid: str):
    try:
        return grids.from_id(gid)
    except (ValueError, KeyError, TypeError, IndexError):
        raise HTTPException(422, "grid_id is not valid")


@r.post("/yer-sec")
def yer_sec(body: YerSecIn, s: Session = Depends(get_session), p=Depends(need("plan:plan"))):
    h = _grid(body.grid_id)
    try:
        return yersec.run(h, body, parking_sites(s, h))
    except ValueError as e:
        raise HTTPException(422, str(e))


@r.get("/cells/search")
def cells_search(grid_id: str, q: str = Query(..., min_length=1, max_length=60), p=Depends(need("plan:plan"))):
    return yersec.search(_grid(grid_id), q)


def _yer_sec_plan(s: Session, pid: int) -> dict:
    pl = plan_dict(s, _get(s, pid))
    if not pl.get("yer_sec"):
        raise HTTPException(422, "bu plan Yer seç ekranından kaydedilmedi")
    return pl


def plan_checks(s: Session, pl: dict, rank: int, sites=None) -> dict:
    h = _grid(pl["grid_id"])
    if not any(q["seq"] == rank for q in pl["picks"]):
        raise HTTPException(404, "öneri bulunamadı")
    return yersec.checks(h, pl, rank, parking_sites(s, h) if sites is None else sites)


@r.get("/yer-sec/{pid}/suggestions/{rank}/checks")
def suggestion_checks(pid: int, rank: int, s: Session = Depends(get_session), p=Depends(need("plan:gerekce"))):
    return plan_checks(s, _yer_sec_plan(s, pid), rank)


@r.get("/yer-sec/{pid}/warnings")
def suggestion_warnings(pid: int, s: Session = Depends(get_session), p=Depends(need("plan:gerekce", "guven"))):
    """Pin marks of every suggestion (ciddi / dikkat), from the same limits as POST /yer-sec."""
    pl = _yer_sec_plan(s, pid)
    h = _grid(pl["grid_id"])
    return yersec.plan_warnings(h, pl, parking_sites(s, h))


@r.post("/finance/evaluate-batch")
def finance_batch(body: FinanceBatchIn, s: Session = Depends(get_session), p=Depends(need("plan:gerekce"))):
    """Live money panel: payback of every suggestion of a Yer seç plan, demand per cell, scenario range, top driver."""
    pl = _yer_sec_plan(s, body.plan_id)
    per = {k: v.model_dump() for k, v in (body.per_rank or {}).items()}
    return money.batch(_grid(pl["grid_id"]), pl, body.inputs.model_dump(), body.ranks, per)


@r.post("/finance/thresholds")
def finance_thresholds(body: ThresholdsIn, s: Session = Depends(get_session), p=Depends(need("plan:gerekce"))):
    """Money panel: the value of each input at which one suggestion pays back in 12 / 9 years, the others kept."""
    pl = _yer_sec_plan(s, body.plan_id)
    try:
        return money.thresholds(_grid(pl["grid_id"]), pl, body.rank, body.inputs.model_dump())
    except KeyError:
        raise HTTPException(404, "öneri bulunamadı")


def _saved_money(pr) -> dict[int, dict]:
    return {int(k): v for k, v in ((pr.params or {}).get("money") or {}).items()}


@r.get("/plans/{pid}/money")
def plan_money(pid: int, s: Session = Depends(get_session), p=Depends(need("plan:gerekce", "guven"))):
    """The money values saved for each suggestion, their results and which suggestion to build (24 Dec)."""
    pl = _yer_sec_plan(s, pid)
    saved = _saved_money(_get(s, pid))
    out = money.batch(_grid(pl["grid_id"]), pl, {}, None, {k: v["inputs"] for k, v in saved.items()})
    out["saved"] = {str(k): v for k, v in saved.items()}
    out["choice"] = money.choose(out["items"], set(saved))
    return out


@r.put("/plans/{pid}/money")
def save_money(pid: int, body: MoneySaveIn, s: Session = Depends(get_session), p: Principal = Depends(need("plan:plan"))):
    """Analyst: "Bu önerinin değerlerini kaydet" on Gerekçe kartı. Empty inputs remove the suggestion's values."""
    pl = _yer_sec_plan(s, pid)
    if not any(q["seq"] == body.seq for q in pl["picks"]):
        raise HTTPException(404, "öneri bulunamadı")
    pr = _get(s, pid)
    vals = {k: v for k, v in body.inputs.model_dump().items() if v is not None}
    m = {str(k): v for k, v in _saved_money(pr).items()}
    if vals:
        m[str(body.seq)] = {"inputs": vals, "scenario": body.scenario, "by": p.role,
                            "at": dt.datetime.now(dt.timezone.utc).isoformat()}
    else:
        m.pop(str(body.seq), None)
    pr.params = {**(pr.params or {}), "money": m}
    s.flush()
    return plan_money(pid, s, p)


def _first_money(pl: dict, pr, h) -> dict:
    """The money values saved for each suggestion, ready for the trust job (the job has no database): `ok` when every
    suggestion has values, then the inputs the money panel used for each; `at` says when each was saved."""
    saved = _saved_money(pr)
    out = money.batch(h, pl, {}, None, {k: v["inputs"] for k, v in saved.items()})
    missing = money.choose(out["items"], set(saved))["missing"]
    ok = bool(saved) and not missing
    return {"ok": ok, "missing": len(missing), "at": {str(k): v.get("at") for k, v in saved.items()},
            "sites": {str(x["rank"]): {"inputs": x["used_inputs"], "kw": x["kw"]} for x in out["items"]} if ok else {}}


@r.post("/trust")
def trust_start(body: TrustIn, s: Session = Depends(get_session), p: Principal = Depends(need("guven"))):
    pl = _yer_sec_plan(s, body.plan_id)
    tc = config()["trust"]
    a, b = body.a or tc["scenario_a"], body.b or tc["scenario_b"]
    sc = config()["scenarios"]
    for k in (a, b):
        if not (sc.get(k) or {}).get("levels"):
            raise HTTPException(422, f"senaryo '{k}' için Az / Orta / Çok seti yok")
    h = _grid(pl["grid_id"])
    sites = parking_sites(s, h)
    checks = [plan_checks(s, pl, q["seq"], sites) for q in pl["picks"]]
    operator = [trust.operator_row(c) for c in checks]
    rival_near = [(c["rank"], row["value_m"]) for c in checks for row in c["operator_checks"]
                  if row["key"] == "rival" and row["state"] == "warn"]
    jid = jobs.submit("trust", {"plan_id": pl["id"], "grid_id": pl["grid_id"], "weights": pl["weights"],
                                "yer_sec": pl["yer_sec"], "cells": [q["cell"] for q in pl["picks"]], "a": a, "b": b,
                                "source": body.source or tc["backtest_source"], "operator": operator,
                                "rival_near": rival_near, "money": _first_money(pl, _get(s, pl["id"]), h)})
    # the decision maker reads the analyst's last run on "Güven ve onay"
    pr = _get(s, pl["id"])
    pr.params = {**(pr.params or {}), "trust_job": {"id": jid, "at": dt.datetime.now(dt.timezone.utc).isoformat(), "role": p.role}}
    s.flush()
    return {"job_id": jid, "plan_id": pl["id"]}
