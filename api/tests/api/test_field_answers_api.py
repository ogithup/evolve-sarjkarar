"""#136 answers to field reports: the field worker who sent a report hears when the analyst marks it Görüldü / Çözüldü,
reads it on the bell, and nobody else is told. DB tests; skipped without a seeded PostGIS."""
import uuid

import pytest

from tests.api.test_api_flow import login
from tests.api.test_yersec_api import LEVELS

pytestmark = pytest.mark.db


@pytest.fixture(scope="module")
def ctx(client):
    H = login(client, "analist", "ans_analist")
    areas = client.get("/areas", headers=H).json()
    lst = areas["areas"] if isinstance(areas, dict) else areas
    ck = next(a for a in lst if a["name"].startswith("Çankaya"))
    g = client.post("/grid", json={"district_id": ck.get("idx", ck.get("id"))}, headers=H).json()
    cell = client.get("/cells/search", params={"grid_id": g["grid_id"], "q": "ayranci"}, headers=H).json()[0]["cell_id"]
    ys = {"grid_id": g["grid_id"], "cell_id": cell, "radius_m": 1000, "count": 5, "levels": LEVELS}
    r = client.post("/plans", json={"grid_id": g["grid_id"], "weights": [1] * 7, "yer_sec": ys}, headers=H)
    assert r.status_code == 200, r.text
    return {"H": H, "S": login(client, "saha", "ans_saha"), "S2": login(client, "saha", "ans_saha_other"),
            "K": login(client, "karar", "ans_karar"), "pid": r.json()["id"], "code": r.json()["code"]}


def _check(client, ctx, seq, who="S", **kw):
    body = {"plan_id": ctx["pid"], "seq": seq, "client_uuid": str(uuid.uuid4()), "site_ok": True, **kw}
    r = client.post("/field/checks", json=body, headers=ctx[who])
    assert r.status_code == 200, r.text
    return r.json()["id"]


def _mark(client, ctx, rid, status):
    r = client.patch(f"/field/reports/{rid}", json={"status": status}, headers=ctx["H"])
    assert r.status_code == 200, r.text


def _mine(client, ctx, who="S"):
    r = client.get("/field/my-reports", headers=ctx[who])
    assert r.status_code == 200, r.text
    return r.json()


def _one(out, rid):
    return next((x for x in out["reports"] if x["id"] == rid), None)


def test_a_mark_reaches_the_sender_unread(client, ctx):
    rid = _check(client, ctx, 1, panel_near=False, issues=["pano_yok"])
    assert _one(_mine(client, ctx), rid) is None                     # not marked yet: no answer
    before = _mine(client, ctx)["unread"]
    _mark(client, ctx, rid, "cozuldu")
    out = _mine(client, ctx)
    x = _one(out, rid)
    assert x["status"] == "cozuldu" and x["status_by"] == "ans_analist" and x["status_at"] and x["unread"]
    assert x["plan"] == ctx["code"] and x["seq"] == 1 and x["district_name"].startswith("Çankaya") and x["sentence"]
    assert out["unread"] == before + 1
    t = next(t for t in client.get("/field/tasks", headers=ctx["S"]).json()["tasks"] if t["plan_id"] == ctx["pid"] and t["seq"] == 1)
    assert t["last"]["status"] == "cozuldu" and t["last"]["status_at"] and t["last"]["status_by"] == "ans_analist"


def test_seen_clears_and_a_new_mark_is_unread_again(client, ctx):
    rid = _check(client, ctx, 2, issues=["girilemiyor"])
    _mark(client, ctx, rid, "goruldu")
    assert _one(_mine(client, ctx), rid)["unread"]
    r = client.post("/field/my-reports/seen", headers=ctx["S"])
    assert r.status_code == 200 and r.json()["seen"] >= 1
    out = _mine(client, ctx)
    assert not _one(out, rid)["unread"] and out["unread"] == 0
    assert client.post("/field/my-reports/seen", headers=ctx["S"]).json()["seen"] == 0     # nothing left to read
    _mark(client, ctx, rid, "cozuldu")                                                     # görüldü -> çözüldü
    x = _one(_mine(client, ctx), rid)
    assert x["status"] == "cozuldu" and x["unread"]
    _mark(client, ctx, rid, "yeni")                                                        # back to new: no answer to show
    assert _one(_mine(client, ctx), rid) is None


def test_only_the_sender_is_told_and_no_problem_gets_no_answer(client, ctx):
    rid = _check(client, ctx, 3, who="S2", open_24_7=False)
    _mark(client, ctx, rid, "goruldu")
    assert _one(_mine(client, ctx, "S2"), rid)["unread"]
    assert _one(_mine(client, ctx, "S"), rid) is None                                      # another field worker is not told
    ok = _check(client, ctx, 4)                                                            # "sorun yok"
    _mark(client, ctx, ok, "goruldu")
    assert _one(_mine(client, ctx), ok) is None


def test_roles(client, ctx):
    assert client.get("/field/my-reports", headers=ctx["H"]).status_code == 403
    assert client.get("/field/my-reports", headers=ctx["K"]).status_code == 403
    assert client.post("/field/my-reports/seen", headers=ctx["H"]).status_code == 403
    assert client.get("/field/my-reports").status_code == 401


def test_delete_my_data_takes_the_answers_with_the_link(client, ctx):
    S = login(client, "saha", "ans_saha_gone")
    rid = _check(client, {**ctx, "G": S}, 5, who="G", panel_near=False)
    _mark(client, ctx, rid, "cozuldu")
    assert _one(client.get("/field/my-reports", headers=S).json(), rid)["unread"]
    client.delete("/me/data", headers=S)
    S = login(client, "saha", "ans_saha_gone")
    assert _one(client.get("/field/my-reports", headers=S).json(), rid) is None
