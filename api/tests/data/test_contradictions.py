import pytest

from sarjkarar.services import layers
from tests.api.test_api_flow import login


@pytest.mark.db
def test_contradictions_match_the_grid(client):
    """Same cells and masks as the grid of the window, and a reason on every row."""
    from sarjkarar.services import grids
    prov = layers.provider()
    di = next(i for i, d in enumerate(prov.a.districts) if d["name"].startswith("Çankaya"))
    w = prov.a.districts[di]["win"][0]
    H = login(client, "analist")
    res = client.post("/grid", json={"district_id": di, "center": [w["lon"], w["lat"]]}, headers=H).json()
    got = client.get("/layers/contradictions?bbox=" + ",".join(map(str, res["bbox"])), headers=H).json()
    h = grids.from_id(res["grid_id"])
    g = h.grid
    want = set()
    for s in h.sites_xy:
        i = g.at(s["x"], s["y"])
        if i >= 0 and g.inside[i] and g.mask[i]:
            want.add((s["seq"], int(g.mask[i])))
    feats = got["features"]
    assert got["status"] == "ok" and feats and want
    assert want == {(f["properties"]["seq"], f["properties"]["mask"]) for f in feats if g.inside[h.cell_of(*f["geometry"]["coordinates"])]}
    assert all(f["properties"]["reason"] and f["properties"]["cell"] and f["geometry"]["type"] == "Point" for f in feats)


@pytest.mark.db
def test_no_station_no_contradiction(client):
    H = login(client, "analist")
    got = client.get("/layers/contradictions?bbox=31.00,39.00,31.01,39.01", headers=H).json()
    assert got == {"type": "FeatureCollection", "features": [], "status": "ok"}
    assert client.get("/layers/contradictions?bbox=x", headers=H).status_code == 422
