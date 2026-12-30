"""#133 field requests: the analyst asks for a field check with a note, the field worker gets it in a list of every
district, opens it and closes it by sending the check. DB tests; skipped without a seeded PostGIS."""
import uuid

import pytest

from tests.api.test_api_flow import login
from tests.api.test_yersec_api import LEVELS

pytestmark = pytest.mark.db


@pytest.fixture(scope="module")
def ctx(client):
    H = login(client, "analist", "req_analist_a")
    areas = client.get("/areas", headers=H).json()
    lst = areas["areas"] if isinstance(areas, dict) else areas
    ck = next(a for a in lst if a["name"].startswith("Çankaya"))
    g = client.post("/grid", json={"district_id": ck.get("idx", ck.get("id"))}, headers=H).json()
    cell = client.get("/cells/search", params={"grid_id": g["grid_id"], "q": "ayranci"}, headers=H).json()[0]["cell_id"]
    ys = {"grid_id": g["grid_id"], "cell_id": cell, "radius_m": 1000, "count": 5, "levels": LEVELS}
    r = client.post("/plans", json={"grid_id": g["grid_id"], "weights": [1] * 7, "yer_sec": ys}, headers=H)
    assert r.status_code == 200, r.text
    return {"H": H, "K": login(client, "karar", "req_karar"), "S": login(client, "saha", "req_saha"), "pid": r.json()["id"],
            "code": r.json()["code"]}


def _ask(client, ctx, seq, note=None, who="H"):
    body = {"seq": seq} if note is None else {"seq": seq, "note": note}
    return client.post(f"/plans/{ctx['pid']}/field-request", json=body, headers=ctx[who])


def _mine(client, ctx, seq):
    """The open request of one site as the field worker's bell lists it (None when there is none)."""
    out = client.get("/field/requests", headers=ctx["S"]).json()
    return next((q for q in out["requests"] if q["plan_id"] == ctx["pid"] and q["seq"] == seq), None)


def _task(client, ctx, seq):
    tasks = client.get("/field/tasks", headers=ctx["S"]).json()["tasks"]
    return next(t for t in tasks if t["plan_id"] == ctx["pid"] and t["seq"] == seq)


def _check(client, ctx, seq, **kw):
    body = {"plan_id": ctx["pid"], "seq": seq, "client_uuid": str(uuid.uuid4()), "site_ok": True, **kw}
    r = client.post("/field/checks", json=body, headers=ctx["S"])
    assert r.status_code == 200, r.text
    return r.json()["id"]


def _site(client, ctx, seq):
    plan = client.get(f"/plans/{ctx['pid']}", headers=ctx["H"]).json()
    return plan, [q for q in plan["field_requests"] if q["seq"] == seq]


def test_request_with_a_note_reaches_the_field_worker(client, ctx):
    before = client.get("/field/requests", headers=ctx["S"]).json()["unopened"]
    r = _ask(client, ctx, 1, "  Otoparkın girişini ve elektrik panosunu kontrol et.  ")
    assert r.status_code == 200, r.text
    assert r.json()["field_request"] == [1] and r.json()["request"]["status"] == "istendi"
    q = _mine(client, ctx, 1)
    assert q["id"] == r.json()["request"]["id"] and q["plan"] == ctx["code"] and q["status"] == "istendi"
    assert q["note"] == "Otoparkın girişini ve elektrik panosunu kontrol et." and q["by"] == "req_analist_a"
    assert q["district_name"].startswith("Çankaya") and q["district_idx"] is not None and q["neighbourhood"] and q["cell"]
    assert q["requested_at"] and q["opened_at"] is None and len(q["lonlat"]) == 2
    assert client.get("/field/requests", headers=ctx["S"]).json()["unopened"] == before + 1
    t = _task(client, ctx, 1)
    assert t["requested"] and t["request_id"] == q["id"] and t["request_note"] == q["note"] and t["requested_at"]
    plan, mine = _site(client, ctx, 1)
    assert plan["field_request"] == [1] and [x["status"] for x in mine] == ["istendi"] and mine[0]["note"] == q["note"]


def test_asking_again_while_open_keeps_one_request_and_takes_the_new_note(client, ctx):
    first = _ask(client, ctx, 2, "ilk not").json()["request"]["id"]
    assert _ask(client, ctx, 2).json()["request"]["note"] == "ilk not"                    # no note given: the old one stays
    again = _ask(client, ctx, 2, "ikinci not").json()["request"]
    assert again["id"] == first and again["note"] == "ikinci not"
    assert len(_site(client, ctx, 2)[1]) == 1
    assert _ask(client, ctx, 2, "x" * 301).status_code == 422
    assert _ask(client, ctx, 49).status_code == 404


def test_note_can_be_changed_and_the_request_taken_back(client, ctx):
    rid = _ask(client, ctx, 3, "eski").json()["request"]["id"]
    r = client.patch(f"/field/requests/{rid}", json={"note": "yeni not"}, headers=ctx["H"])
    assert r.status_code == 200 and r.json()["note"] == "yeni not" and _mine(client, ctx, 3)["note"] == "yeni not"
    assert client.patch(f"/field/requests/{rid}", json={"note": ""}, headers=ctx["H"]).json()["note"] is None
    gone = client.patch(f"/field/requests/{rid}", json={"cancel": True}, headers=ctx["H"])
    assert gone.status_code == 200 and gone.json()["status"] == "geri_alindi"
    assert _mine(client, ctx, 3) is None and not _task(client, ctx, 3)["requested"]      # off the field worker's list
    plan, mine = _site(client, ctx, 3)
    assert 3 not in plan["field_request"] and mine[-1]["status"] == "geri_alindi"
    assert client.patch(f"/field/requests/{rid}", json={"note": "geç"}, headers=ctx["H"]).status_code == 409
    assert client.post(f"/field/requests/{rid}/opened", headers=ctx["S"]).status_code == 409
    assert client.patch("/field/requests/0", json={"cancel": True}, headers=ctx["H"]).status_code == 404


def test_open_then_check_closes_the_request_and_it_can_be_asked_again(client, ctx):
    rid = _ask(client, ctx, 4, "panoya bak").json()["request"]["id"]
    opened = client.post(f"/field/requests/{rid}/opened", headers=ctx["S"])
    assert opened.status_code == 200 and opened.json()["status"] == "acildi" and opened.json()["opened_at"]
    at = opened.json()["opened_at"]
    assert client.post(f"/field/requests/{rid}/opened", headers=ctx["S"]).json()["opened_at"] == at   # opening twice keeps the first time
    assert _site(client, ctx, 4)[1][-1]["status"] == "acildi" and _mine(client, ctx, 4)["status"] == "acildi"
    fc = _check(client, ctx, 4, request_id=rid, panel_near=False, issues=["pano_yok"])
    done = _site(client, ctx, 4)[1][-1]
    assert done["status"] == "kontrol_edildi" and done["done_at"] and done["field_check_id"] == fc and done["opened_at"] == at
    assert _mine(client, ctx, 4) is None
    t = _task(client, ctx, 4)
    assert t["checked"] and not t["requested"] and t["mine"]      # stays on the list as the field worker's own check
    assert client.patch(f"/field/requests/{rid}", json={"cancel": True}, headers=ctx["H"]).status_code == 409
    # the problem still goes to the analyst as a field report (#128)
    reports = client.get("/field/reports", headers=ctx["H"]).json()["reports"]
    assert any(q["id"] == fc and q["kind"] == "problem" for q in reports)
    # a checked site can be asked again: a new request, and the site is open work again
    new = _ask(client, ctx, 4, "bir daha bak").json()["request"]
    assert new["id"] != rid and new["status"] == "istendi"
    t = _task(client, ctx, 4)
    assert t["checked"] and t["requested"] and t["request_id"] == new["id"] and t["request_note"] == "bir daha bak"
    assert [q["status"] for q in _site(client, ctx, 4)[1]] == ["kontrol_edildi", "istendi"]


def test_a_check_without_request_id_also_closes_the_open_request(client, ctx):
    rid = _ask(client, ctx, 5).json()["request"]["id"]
    _check(client, ctx, 5)
    last = _site(client, ctx, 5)[1][-1]
    assert last["id"] == rid and last["status"] == "kontrol_edildi" and last["note"] is None and last["opened_at"] is None


def test_roles(client, ctx):
    rid = _ask(client, ctx, 1, "rol denemesi").json()["request"]["id"]
    assert _ask(client, ctx, 1, who="S").status_code == 403                               # the field worker cannot ask
    assert _ask(client, ctx, 1, who="K").status_code == 403
    assert client.get("/field/requests", headers=ctx["H"]).status_code == 403             # the list is the field worker's
    assert client.get("/field/requests").status_code == 401
    assert client.post(f"/field/requests/{rid}/opened", headers=ctx["H"]).status_code == 403   # the analyst cannot open
    assert client.patch(f"/field/requests/{rid}", json={"cancel": True}, headers=ctx["S"]).status_code == 403
    assert client.patch(f"/field/requests/{rid}", json={"cancel": True}, headers=ctx["K"]).status_code == 403
    seen = client.get(f"/plans/{ctx['pid']}", headers=ctx["K"]).json()["field_requests"]   # the decision maker reads the state
    assert any(q["id"] == rid for q in seen)


def test_delete_my_data_unlinks_the_requests(client, ctx):
    A = login(client, "analist", "req_analist_gone")
    rid = client.post(f"/plans/{ctx['pid']}/field-request", json={"seq": 3, "note": "giden analist"}, headers=A).json()["request"]["id"]
    assert _mine(client, ctx, 3)["by"] == "req_analist_gone"
    client.delete("/me/data", headers=A)
    q = _mine(client, ctx, 3)
    assert q["id"] == rid and q["by"] is None and q["note"] == "giden analist"
