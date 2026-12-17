"""Small job queue on the `job` table (no Celery/Redis in v0).

The API runs jobs in background threads (JOBS_INLINE=1); `python -m sarjkarar.worker` runs the
same loop as a separate process. Jobs are claimed with FOR UPDATE SKIP LOCKED, so both can run.
Cancel = DELETE /jobs/{id} sets status 'cancelled'; the runner checks it at every progress tick.
"""
from __future__ import annotations

import datetime as dt
import json
import threading
import traceback
import uuid

from sqlalchemy import text

from .db import engine

RUNNERS = {}


def runner(kind: str):
    def deco(f):
        RUNNERS[kind] = f
        return f
    return deco


class Cancelled(Exception):
    pass


def submit(kind: str, params: dict) -> str:
    jid = uuid.uuid4()
    with engine().begin() as c:
        c.execute(text("INSERT INTO job (id, kind, params, status, progress) VALUES (:i, :k, :p, 'queued', 0)"),
                  {"i": jid, "k": kind, "p": json.dumps(params)})
    from .settings import settings
    if settings.jobs_inline:
        threading.Thread(target=run_one, args=(jid,), daemon=True).start()
    return str(jid)


def claim(jid=None):
    with engine().begin() as c:
        if jid is None:
            r = c.execute(text("SELECT id FROM job WHERE status='queued' ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED")).first()
        else:
            r = c.execute(text("SELECT id FROM job WHERE id=:i AND status='queued' FOR UPDATE SKIP LOCKED"), {"i": jid}).first()
        if not r:
            return None
        c.execute(text("UPDATE job SET status='running', started_at=now() WHERE id=:i"), {"i": r[0]})
        return r[0]


def run_one(jid=None) -> bool:
    _load_runners()
    jid = claim(jid)
    if jid is None:
        return False
    with engine().connect() as c:
        kind, params = c.execute(text("SELECT kind, params FROM job WHERE id=:i"), {"i": jid}).first()
    last = [0.0]

    def progress(fr: float, partial: dict | None = None) -> bool:
        if fr - last[0] < 0.01 and fr < 1:
            return True
        last[0] = fr
        with engine().begin() as c:
            st = c.execute(text("SELECT status FROM job WHERE id=:i"), {"i": jid}).scalar()
            if st == "cancelled":
                raise Cancelled()
            c.execute(text("UPDATE job SET progress=:p WHERE id=:i"), {"p": min(1.0, float(fr)), "i": jid})
        return True

    try:
        res = RUNNERS[kind](params, progress)
        with engine().begin() as c:
            c.execute(text("UPDATE job SET status='done', progress=1, result=:r, finished_at=now() WHERE id=:i AND status<>'cancelled'"),
                      {"r": json.dumps(res, default=_json), "i": jid})
    except Cancelled:
        pass
    except Exception as e:  # recorded on the job row
        with engine().begin() as c:
            c.execute(text("UPDATE job SET status='failed', error=:e, finished_at=now() WHERE id=:i"),
                      {"e": f"{e}\n{traceback.format_exc()[-1500:]}", "i": jid})
    return True


def cancel(jid: str) -> None:
    with engine().begin() as c:
        c.execute(text("UPDATE job SET status='cancelled', finished_at=now() WHERE id=:i AND status IN ('queued','running')"),
                  {"i": jid})


def _json(o):
    import numpy as np
    if isinstance(o, np.generic):
        return o.item()
    if isinstance(o, np.ndarray):
        return o.tolist()
    if isinstance(o, (dt.date, dt.datetime)):
        return o.isoformat()
    raise TypeError(type(o))


_loaded = False


def _load_runners():
    global _loaded
    if _loaded:
        return
    from .services import planning
    RUNNERS.setdefault("tests", planning.run_tests_job)
    RUNNERS.setdefault("mc", lambda p, pr: planning.run_tests_job({**p, "mc_only": True}, pr))
    RUNNERS.setdefault("whatif", planning.whatif_job)
    from .services import trust
    RUNNERS.setdefault("trust", trust.run_trust_job)
    from .services import admin
    RUNNERS.setdefault("refresh", admin.refresh_job)
    _loaded = True
