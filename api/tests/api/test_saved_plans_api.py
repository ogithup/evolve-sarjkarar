"""#121 saved plans: the analyst's own list, the decision maker's inbox, ★ and the private note.
DB tests; skipped without a seeded PostGIS."""
import pytest

from tests.api.test_api_flow import login
from tests.api.test_yersec_api import LEVELS

pytestmark = pytest.mark.db


@pytest.fixture(scope="module")
def ctx(client):
    H = login(client, "analist", "saved_analist_a")
    areas = client.get("/areas", headers=H).json()
    lst = areas["areas"] if isinstance(areas, dict) else areas
    ck = next(a for a in lst if a["name"].startswith("Çankaya"))
    g = client.post("/grid", json={"district_id": ck.get("idx", ck.get("id"))}, headers=H).json()
    cell = client.get("/cells/search", params={"grid_id": g["grid_id"], "q": "ayranci"}, headers=H).json()[0]["cell_id"]
    return {"H": H, "B": login(client, "analist", "saved_analist_b"), "K": login(client, "karar", "saved_karar_a"),
            "K2": login(client, "karar", "saved_karar_b"), "g": g, "cell": cell}


def _plan(client, ctx, who="H"):
    ys = {"grid_id": ctx["g"]["grid_id"], "cell_id": ctx["cell"], "radius_m": 1000, "count": 5, "levels": LEVELS}
    r = client.post("/plans", json={"grid_id": ctx["g"]["grid_id"], "weights": [1] * 7, "yer_sec": ys}, headers=ctx[who])
    assert r.status_code == 200, r.text
    return r.json()


def _ids(client, H, **params):
    r = client.get("/plans", params=params, headers=H)
    assert r.status_code == 200, r.text
    return [x["id"] for x in r.json()]


def test_analyst_sees_only_own_plans_by_default(client, ctx):
    a, b = _plan(client, ctx, "H"), _plan(client, ctx, "B")
    mine = client.get("/plans", headers=ctx["H"]).json()
    assert a["id"] in [x["id"] for x in mine] and b["id"] not in [x["id"] for x in mine]
    assert {x["created_by_alias"] for x in mine} == {"saved_analist_a"}
    assert _ids(client, ctx["H"], mine=1) == [x["id"] for x in mine]
    assert b["id"] in _ids(client, ctx["H"], mine=0) and a["id"] not in _ids(client, ctx["B"])
    card = next(x for x in mine if x["id"] == a["id"])
    assert card["first_site"]["basis"] == "score" and card["first_site"]["percent"] is None
    best = max(a["picks"], key=lambda q: q["score"])
    assert card["first_site"]["seq"] == best["seq"] and card["first_site"]["type"] in ("AC", "DC")
    assert set(card["tilt"]) == {"mus", "kur", "kaz"} and sum(card["tilt"].values()) == pytest.approx(1, abs=0.01)
    assert card["tilt"]["mus"] > card["tilt"]["kaz"]                       # LEVELS: traffic and population are "çok"
    assert card["saved"] is False and card["seen"] is False and card["my_note"] is None and "data_changed" in card


def test_search_and_state_filter(client, ctx):
    a = _plan(client, ctx)
    assert _ids(client, ctx["H"], q=a["code"].lower()) == [a["id"]]
    assert a["id"] in _ids(client, ctx["H"], q="ayranci") and a["id"] in _ids(client, ctx["H"], q=ctx["cell"])
    assert _ids(client, ctx["H"], q="böyle bir plan yok") == []
    assert a["id"] in _ids(client, ctx["H"], state="taslak") and a["id"] not in _ids(client, ctx["H"], state="gonderildi")
    client.post(f"/plans/{a['id']}/submit", json={"note": "bak"}, headers=ctx["H"])
    assert a["id"] in _ids(client, ctx["H"], state="gonderildi,onaylandi") and a["id"] not in _ids(client, ctx["H"], state="taslak")
    assert client.get("/plans", params={"state": "bitti"}, headers=ctx["H"]).status_code == 422


def test_decision_maker_never_sees_an_unsent_draft(client, ctx):
    draft, sent = _plan(client, ctx), _plan(client, ctx)
    client.post(f"/plans/{sent['id']}/submit", json={"note": "rakip yakın"}, headers=ctx["H"])
    got = client.get("/plans", headers=ctx["K"]).json()
    ids = [x["id"] for x in got]
    assert sent["id"] in ids and draft["id"] not in ids and draft["id"] not in _ids(client, ctx["K"], mine=0)
    assert all(any(h["state"] == "gonderildi" for h in x["review"]["history"]) for x in got)
    assert next(x for x in got if x["id"] == sent["id"])["created_by_alias"] == "saved_analist_a"
    # a draft cannot be starred, noted or marked as opened by the decision maker either
    for method, path, body in (("put", "mark", None), ("put", "my-note", {"note": "x"}), ("post", "seen", None), ("delete", "mark", None)):
        r = client.request(method, f"/plans/{draft['id']}/{path}", json=body, headers=ctx["K"])
        assert r.status_code == 404, (path, r.text)
    # sent back: it stays in the decision maker's list, because it was sent once
    client.post(f"/plans/{sent['id']}/return", json={"reason": "trafo uzak"}, headers=ctx["K"])
    assert sent["id"] in _ids(client, ctx["K"], state="geri_gonderildi")


def test_star_and_private_note_belong_to_one_user(client, ctx):
    p = _plan(client, ctx)
    pid = p["id"]
    client.post(f"/plans/{pid}/submit", json={"note": "not"}, headers=ctx["H"])
    r = client.put(f"/plans/{pid}/mark", headers=ctx["K"])
    assert r.status_code == 200 and r.json()["saved"] is True and r.json()["saved_at"]
    r = client.put(f"/plans/{pid}/my-note", json={"note": "  Trafo sorulacak  "}, headers=ctx["K"])
    assert r.json() == {"plan_id": pid, "saved": True, "seen": False, "my_note": "Trafo sorulacak", "saved_at": r.json()["saved_at"]}
    mine = next(x for x in client.get("/plans", headers=ctx["K"]).json() if x["id"] == pid)
    assert mine["saved"] and mine["my_note"] == "Trafo sorulacak"
    assert client.get(f"/plans/{pid}", headers=ctx["K"]).json()["my_note"] == "Trafo sorulacak"
    # the analyst and another decision maker get their own (empty) values, never this user's
    for H in (ctx["H"], ctx["K2"]):
        other = next(x for x in client.get("/plans", headers=H).json() if x["id"] == pid)
        one = client.get(f"/plans/{pid}", headers=H).json()
        for x in (other, one):
            assert x["saved"] is False and x["my_note"] is None and "Trafo sorulacak" not in str(x)
    assert pid in _ids(client, ctx["K"], q="trafo sorulacak") and pid not in _ids(client, ctx["K2"], q="trafo sorulacak")
    assert client.put(f"/plans/{pid}/my-note", json={"note": "x" * 2001}, headers=ctx["K"]).status_code == 422
    assert client.put(f"/plans/{pid}/my-note", json={"note": " "}, headers=ctx["K"]).json()["my_note"] is None
    assert client.delete(f"/plans/{pid}/mark", headers=ctx["K"]).json()["saved"] is False
    assert client.put("/plans/999999/mark", headers=ctx["K"]).status_code == 404
    assert client.put(f"/plans/{pid}/mark", headers=login(client, "saha")).status_code == 403


def test_star_stays_after_a_decision_and_new_goes_after_the_first_open(client, ctx):
    back, ok = _plan(client, ctx), _plan(client, ctx)
    for p in (back, ok):
        client.post(f"/plans/{p['id']}/submit", json={"note": "bak"}, headers=ctx["H"])
        assert client.put(f"/plans/{p['id']}/mark", headers=ctx["K"]).json()["seen"] is False      # ☆ Kaydet does not open it
    r = client.post(f"/plans/{back['id']}/seen", headers=ctx["K"]).json()
    assert r["seen"] is True and r["saved"] is True
    assert client.post(f"/plans/{back['id']}/seen", headers=ctx["K"]).json() == r                  # only the first open counts
    assert client.post(f"/plans/{back['id']}/return", json={"reason": "eksik"}, headers=ctx["K"]).status_code == 200
    r = client.post(f"/plans/{ok['id']}/approve", json={"reason": "uygun"}, headers=ctx["K"])
    cards = {x["id"]: x for x in client.get("/plans", headers=ctx["K"]).json()}
    assert cards[back["id"]]["saved"] and cards[back["id"]]["seen"] and cards[back["id"]]["review"]["state"] == "geri_gonderildi"
    assert cards[ok["id"]]["saved"] and not cards[ok["id"]]["seen"]
    if r.status_code == 200:                                               # a plan with a hard-rule failure cannot be approved
        assert cards[ok["id"]]["review"]["state"] == "onaylandi"
    # the other decision maker still sees both as new and not saved
    other = {x["id"]: x for x in client.get("/plans", headers=ctx["K2"]).json()}
    assert not other[back["id"]]["seen"] and not other[back["id"]]["saved"]


def test_delete_my_data_removes_own_marks_only(client, ctx):
    p = _plan(client, ctx)
    client.post(f"/plans/{p['id']}/submit", json={"note": "bak"}, headers=ctx["H"])
    K3 = login(client, "karar", "saved_karar_delete")
    client.put(f"/plans/{p['id']}/mark", headers=K3)
    client.put(f"/plans/{p['id']}/my-note", json={"note": "silinecek not"}, headers=K3)
    client.put(f"/plans/{p['id']}/mark", headers=ctx["K2"])
    r = client.delete("/me/data", headers=K3)
    assert r.status_code == 200 and r.json()["deleted_plan_marks"] == 1
    mine = next(x for x in client.get("/plans", headers=K3).json() if x["id"] == p["id"])
    assert mine["saved"] is False and mine["my_note"] is None
    assert next(x for x in client.get("/plans", headers=ctx["K2"]).json() if x["id"] == p["id"])["saved"] is True
