"""#128 field reports: a field check with a problem reaches the analyst (list for the bell and the Veri map),
Görüldü / Çözüldü, the photo, and who may do what. DB tests; skipped without a seeded PostGIS."""
import base64
import uuid

import pytest

from tests.api.test_api_flow import login
from tests.api.test_yersec_api import LEVELS

pytestmark = pytest.mark.db

JPEG = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff\xd9").decode()


@pytest.fixture(scope="module")
def ctx(client):
    H = login(client, "analist", "field_analist_a")
    areas = client.get("/areas", headers=H).json()
    lst = areas["areas"] if isinstance(areas, dict) else areas
    ck = next(a for a in lst if a["name"].startswith("Çankaya"))
    idx = ck.get("idx", ck.get("id"))
    g = client.post("/grid", json={"district_id": idx}, headers=H).json()
    cell = client.get("/cells/search", params={"grid_id": g["grid_id"], "q": "ayranci"}, headers=H).json()[0]["cell_id"]
    ys = {"grid_id": g["grid_id"], "cell_id": cell, "radius_m": 1000, "count": 5, "levels": LEVELS}
    r = client.post("/plans", json={"grid_id": g["grid_id"], "weights": [1] * 7, "yer_sec": ys}, headers=H)
    assert r.status_code == 200, r.text
    return {"H": H, "B": login(client, "analist", "field_analist_b"), "K": login(client, "karar", "field_karar"),
            "S": login(client, "saha", "field_saha_07"), "plan": r.json(), "district": idx, "areas": lst}


def _send(client, ctx, seq=1, who="S", **kw):
    body = {"plan_id": ctx["plan"]["id"], "seq": seq, "client_uuid": str(uuid.uuid4()), "site_ok": True, "open_24_7": True,
            "accessible_parking": None, "panel_near": True, **kw}
    return body, client.post("/field/checks", json=body, headers=ctx[who])


def _reports(client, ctx, who="H", **params):
    r = client.get("/field/reports", params={"district": ctx["district"], **params}, headers=ctx[who])
    assert r.status_code == 200, r.text
    return r.json()


def test_problem_with_chip_and_note_becomes_a_report(client, ctx):
    body, r = _send(client, ctx, panel_near=False, issues=["pano_yok"], note="Otoparkta pano yok; en yakın trafo karşı caddede.")
    assert r.status_code == 200, r.text
    assert r.json()["report"] is True and r.json()["data_changed"] is False
    again = client.post("/field/checks", json=body, headers=ctx["S"]).json()      # the offline queue sends twice
    assert again == {"id": r.json()["id"], "duplicate": True}
    x = next(q for q in _reports(client, ctx)["reports"] if q["id"] == r.json()["id"])
    pick = next(q for q in ctx["plan"]["picks"] if q["seq"] == 1)
    assert x["plan"] == ctx["plan"]["code"] and x["seq"] == 1 and x["lonlat"] == pytest.approx(pick["lonlat"])
    assert x["kind"] == "problem" and x["status"] == "yeni" and x["by"] == "field_saha_07" and x["status_by"] is None
    assert x["sentence"] == "Elektrik panosu yakın değil." and x["note"].startswith("Otoparkta pano yok")
    assert x["answers"] == {"site_ok": True, "open_24_7": True, "accessible_parking": None, "panel_near": False}
    assert x["issues"] == ["pano_yok"] and x["issue_labels"] == ["Pano yok"] and x["has_photo"] is False
    assert x["cell"] and "photo_path" not in x
    assert x["district_idx"] == ctx["district"] and x["district_name"].startswith("Çankaya")


def test_unknown_issue_kind_and_long_note_are_refused(client, ctx):
    assert _send(client, ctx, issues=["uzayli"])[1].status_code == 422
    assert _send(client, ctx, note="x" * 501)[1].status_code == 422


def test_all_yes_is_no_report_unless_asked_for(client, ctx):
    rid = _send(client, ctx, seq=2)[1].json()["id"]
    assert rid not in [q["id"] for q in _reports(client, ctx)["reports"]]
    ok = next(q for q in _reports(client, ctx, include_ok=1)["reports"] if q["id"] == rid)
    assert ok["kind"] == "ok" and ok["sentence"] == "Sorun yok."


def test_reports_are_filtered_by_district_and_status(client, ctx):
    rid = _send(client, ctx, issues=["girilemiyor"])[1].json()["id"]
    assert rid in [q["id"] for q in _reports(client, ctx)["reports"]]
    other = client.get("/field/reports", params={"district": ctx["district"] + 1}, headers=ctx["H"]).json()
    assert rid not in [q["id"] for q in other["reports"]]
    assert rid in [q["id"] for q in _reports(client, ctx, status="yeni")["reports"]]
    assert rid not in [q["id"] for q in _reports(client, ctx, status="goruldu,cozuldu")["reports"]]
    assert client.get("/field/reports", params={"status": "bitti"}, headers=ctx["H"]).status_code == 422


def test_without_district_reports_of_every_district_come_and_name_theirs(client, ctx):
    """#131: the bell asks without a district, so a report reaches the analyst whichever district is open."""
    far = next(a for a in ctx["areas"] if a["name"].startswith("Yenimahalle"))
    far_idx = far.get("idx", far.get("id"))
    g = client.post("/grid", json={"district_id": far_idx}, headers=ctx["H"]).json()
    other = client.post("/plans", json={"grid_id": g["grid_id"], "weights": [1] * 7}, headers=ctx["H"])
    assert other.status_code == 200, other.text
    body = {"plan_id": other.json()["id"], "seq": 1, "client_uuid": str(uuid.uuid4()), "site_ok": True, "issues": ["girilemiyor"]}
    there = client.post("/field/checks", json=body, headers=ctx["S"]).json()["id"]
    here = _send(client, ctx, issues=["dolu"])[1].json()["id"]
    r = client.get("/field/reports", headers=ctx["H"])
    assert r.status_code == 200, r.text
    by_id = {q["id"]: q for q in r.json()["reports"]}
    assert by_id[here]["district_idx"] == ctx["district"] and by_id[here]["district_name"].startswith("Çankaya")
    assert by_id[there]["district_idx"] == far_idx and by_id[there]["district_name"].startswith("Yenimahalle")
    assert all(q["district_idx"] is not None and q["district_name"] for q in by_id.values())
    assert r.json()["unseen"] >= 2
    only_here = [q["id"] for q in _reports(client, ctx)["reports"]]                 # the filter still works
    assert here in only_here and there not in only_here
    only_there = client.get("/field/reports", params={"district": far_idx}, headers=ctx["H"]).json()["reports"]
    assert [q["id"] for q in only_there if q["id"] in (here, there)] == [there]


def test_seen_lowers_the_count_for_every_analyst(client, ctx):
    rid = _send(client, ctx, issues=["dolu"])[1].json()["id"]
    before = _reports(client, ctx, who="B")["unseen"]
    r = client.patch(f"/field/reports/{rid}", json={"status": "goruldu"}, headers=ctx["H"])
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "goruldu" and r.json()["status_by"] == "field_analist_a"
    after = _reports(client, ctx, who="B")
    assert after["unseen"] == before - 1
    assert next(q for q in after["reports"] if q["id"] == rid)["status_by"] == "field_analist_a"
    assert client.patch(f"/field/reports/{rid}", json={"status": "cozuldu"}, headers=ctx["B"]).json()["status"] == "cozuldu"
    assert client.patch(f"/field/reports/{rid}", json={"status": "sildim"}, headers=ctx["H"]).status_code == 422
    assert client.patch("/field/reports/0", json={"status": "goruldu"}, headers=ctx["H"]).status_code == 404


def test_roles(client, ctx):
    rid = _send(client, ctx, issues=["diger"])[1].json()["id"]
    assert client.get("/field/reports", headers=ctx["S"]).status_code == 403          # the field worker cannot list
    assert client.get("/field/reports").status_code == 401
    assert rid in [q["id"] for q in _reports(client, ctx, who="K")["reports"]]          # the decision maker reads
    assert client.patch(f"/field/reports/{rid}", json={"status": "goruldu"}, headers=ctx["K"]).status_code == 403
    assert client.patch(f"/field/reports/{rid}", json={"status": "goruldu"}, headers=ctx["S"]).status_code == 403
    assert _send(client, ctx, who="H")[1].status_code == 403                             # only Saha sends a check


def test_photo_needs_a_login_and_the_right_role(client, ctx):
    rid = _send(client, ctx, issues=["dolu"], photo_b64=JPEG)[1].json()["id"]
    assert next(q for q in _reports(client, ctx)["reports"] if q["id"] == rid)["has_photo"] is True
    assert client.get(f"/field/reports/{rid}/photo").status_code == 401
    assert client.get(f"/field/reports/{rid}/photo", headers=ctx["S"]).status_code == 403
    for who in ("H", "K"):
        r = client.get(f"/field/reports/{rid}/photo", headers=ctx[who])
        assert r.status_code == 200 and r.headers["content-type"] == "image/jpeg" and r.content[:2] == b"\xff\xd8"
    plain = _send(client, ctx, issues=["dolu"])[1].json()["id"]
    assert client.get(f"/field/reports/{plain}/photo", headers=ctx["H"]).status_code == 404


def test_task_list_carries_the_chips_and_the_own_last_check(client, ctx):
    client.post(f"/plans/{ctx['plan']['id']}/field-request", json={"seq": 3}, headers=ctx["H"])
    asked = next(t for t in client.get("/field/tasks", headers=ctx["S"]).json()["tasks"] if t["plan_id"] == ctx["plan"]["id"] and t["seq"] == 3)
    assert asked["requested"] and asked["requested_at"] and not asked["checked"]
    _send(client, ctx, seq=3, note="girişte bariyer var")
    out = client.get("/field/tasks", headers=ctx["S"]).json()
    assert [k["key"] for k in out["issue_kinds"]] == ["dolu", "girilemiyor", "pano_yok", "engelli_park_yok", "diger"]
    t3 = next(t for t in out["tasks"] if t["plan_id"] == ctx["plan"]["id"] and t["seq"] == 3)
    assert not t3["requested"] and t3["checked"] and t3["mine"] and t3["cell"]        # the check closed the request (#133)
    assert t3["last"]["kind"] == "problem" and t3["last"]["sentence"] == "Not bırakıldı."
    other = client.get("/field/tasks", headers=login(client, "saha", "field_saha_08")).json()["tasks"]
    t3b = next(t for t in other if t["plan_id"] == ctx["plan"]["id"] and t["seq"] == 3)
    assert t3b["checked"] and not t3b["mine"]


def test_delete_my_data_unlinks_the_reports(client, ctx):
    S = login(client, "saha", "field_saha_gone")
    body = {"plan_id": ctx["plan"]["id"], "seq": 4, "client_uuid": str(uuid.uuid4()), "site_ok": True, "issues": ["girilemiyor"]}
    rid = client.post("/field/checks", json=body, headers=S).json()["id"]
    assert next(q for q in _reports(client, ctx)["reports"] if q["id"] == rid)["by"] == "field_saha_gone"
    assert client.delete("/me/data", headers=S).json()["unlinked_field_checks"] == 1
    x = next(q for q in _reports(client, ctx)["reports"] if q["id"] == rid)
    assert x["by"] is None and x["sentence"] == "Girilemiyor."
