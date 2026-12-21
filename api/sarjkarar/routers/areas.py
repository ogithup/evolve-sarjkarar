from __future__ import annotations

import datetime as dt

import numpy as np
from fastapi import APIRouter, Depends, HTTPException, Query

from ..auth import need
from ..services.layers import provider
from ..settings import licences

r = APIRouter(tags=["areas & layers"])

MAX_FEATURES = 20000


@r.get("/areas")
def areas(p=Depends(need("ilce", "onem", "plan", "guven", "onay", "saha"))):
    P = provider()
    out = []
    for i, d in enumerate(P.a.districts):
        out.append({"id": i, "name": d["name"], "area_km2": d.get("area"), "hgm_km2": d.get("hgm"), "pop": d.get("pop"),
                    "seffaf_pop": d.get("spop"), "mahalle": d.get("smah") or d.get("mah"), "epdk_records": d.get("epdk"),
                    "sites": d.get("sites"), "dc_sites": d.get("dc"), "substations": d.get("trafo"), "ocm": d.get("ocm"),
                    "windows": [{"rank": k, "label": w["name"], "center": [w["lon"], w["lat"]], "pop": w.get("pop")}
                                for k, w in enumerate(d.get("win", []))]})
    return out


def _bbox_of(rings):
    a = np.vstack(rings)
    return [float(a[:, 0].min()), float(a[:, 1].min()), float(a[:, 0].max()), float(a[:, 1].max())]


@r.get("/areas/{idx}/overview")
def overview(idx: int, p=Depends(need("ilce", "onem", "plan", "guven", "onay", "saha"))):
    P = provider()
    if not 0 <= idx < len(P.a.districts):
        raise HTTPException(404, "district not found")
    rings = P.a.dist_rings[idx]
    bb = _bbox_of(rings)
    dc = [s for s in P.sites(bb) if s["dc"] and s["pub"]]
    return {"id": idx, "name": P.a.districts[idx]["name"], "bbox": bb,
            "boundary": {"type": "Feature", "properties": {}, "geometry": {"type": "MultiPolygon",
                         "coordinates": [[_closed(rg)] for rg in rings]}},
            "dc": [[s["lon"], s["lat"], s["kw"]] for s in dc]}


def _closed(rg):
    a = rg.tolist()
    if a and a[0] != a[-1]:
        a.append(a[0])
    return a


FIELD_KEYS = ("dc_tl_kwh", "ac_tl_kwh", "field_note", "field_source", "field_date")


def _field(prices: dict, epdk_nos: str | None) -> dict:
    """Newest field visit of the records at one place; every value is null when nobody has measured there."""
    seen = [prices[no] for no in (epdk_nos or "").split(", ") if no in prices]
    return max(seen, key=lambda v: v["field_date"]) if seen else dict.fromkeys(FIELD_KEYS)


@r.get("/layers/freshness")
def freshness(p=Depends(need("veri", "ilce"))):
    """Screen 2 table: layer, date, status, licence (LF-13, OFR-13)."""
    P = provider()
    meta = P.a.meta
    dates = meta.get("dates", {})
    counts = meta.get("counts", {})
    L = licences()
    today = dt.date.today()

    def age(s):
        try:
            if "." in s:
                d, m, y = map(int, s.split(".")[:3])
                return (today - dt.date(y, m, d)).days
            if "-" in s:
                y, m, d = map(int, s.split("-")[:3])
                return (today - dt.date(y, m, d)).days
            return (today - dt.date(int(s), 7, 1)).days
        except Exception:
            return None

    def row(layer, src, date, n, lic, approx=False, scored=True):
        a = age(date or "")
        status = "missing" if not n else ("fresh" if a is not None and a <= 30 else "old" if a is not None and a > 365 else "ok")
        return {"layer": layer, "source": src, "date": date, "age_days": a, "count": n, "status": status,
                "licence": L[lic]["licence"], "attribution": L[lic]["attribution"], "approx": approx, "scored": scored}

    return {"rows": [
        row("istasyonlar", "EPDK", dates.get("epdk"), counts.get("epdk_sites"), "epdk"),
        row("yollar", "OpenStreetMap", dates.get("osm"), counts.get("roads"), "osm"),
        row("market / AVM (POI)", "OpenStreetMap", dates.get("osm"), counts.get("pois"), "osm"),
        row("trafo ≈", "OpenStreetMap power=substation", dates.get("osm"), len(P.a.trafo), "osm", approx=True),
        row("elenen alanlar", "OpenStreetMap", dates.get("osm"), counts.get("masks"), "osm"),
        row("eğim > %15", meta.get("slope_source", "Copernicus DEM GLO-90"), "2021", 1 if P.has_slope() else 0, "copernicus"),
        row("nüfus", "WorldPop 2023 100 m", dates.get("worldpop"), counts.get("pop_pixels"), "worldpop"),
        row("mahalle", "Şeffaf Ankara", meta.get("seffaf_date"), counts.get("mahalle_seffaf"), "seffaf"),
        row("Open Charge Map", "OCM", dates.get("ocm"), counts.get("ocm"), "ocm", scored=False),
        row("KGM sayımları", "KGM 2025 PDF", "2025", counts.get("kgm_stations"), "kgm", scored=False),
        row("KGM trafik sınıfı çizgileri", "KGM 2025 PDF", "2025", len(P.a.kgml), "kgm", scored=False),
        row("otobüs durağı ve metro girişi", "OpenStreetMap", dates.get("osm"), len(P.a.bus) + len(P.a.metro), "osm", scored=False),
        row("enerji hatları", "OpenStreetMap", dates.get("osm"), len(P.a.power), "osm", scored=False),
        row("arazi kullanımı", "OpenStreetMap", dates.get("osm"), len(P.a.land), "osm", scored=False),
        row("EPDK'da olmayan OSM şarj noktaları", "OpenStreetMap", dates.get("osm"), len(P.a.oo), "osm", scored=False),
        row("otopark / AVM / boş parsel poligonları", "OpenStreetMap", dates.get("parking_sites"), counts.get("parking_sites"), "osm",
            scored=False),
        row("ilçe alanları", "HGM", "2026", len(P.a.districts), "hgm", scored=False),
        row("sosyoekonomik skor (ilçe)", "TÜİK", dates.get("ses"), counts.get("ses"), "tuik", scored=False),
        row("otomobil ve elektrikli otomobil (il)", "TÜİK", dates.get("cars"), counts.get("cars"), "tuik_cars", scored=False),
        row("gelişmişlik endeksi (ilçe, yedek)", "SEGE-2022", dates.get("sege"), counts.get("sege"), "sege", scored=False),
        row("kira ve arsa bedelleri", "belediye ihale ilanları", dates.get("land"), counts.get("land"), "land", scored=False),
        row("saha fiyatları ve notları", "saha ziyareti", dates.get("field"), counts.get("field"), "field", scored=False),
    ], "note_trafo": f"meta: {counts.get('substations')} / çözülen: {len(P.a.trafo)}",
        "attribution": [v["attribution"] for v in L.values()]}


def _price_summary(rows: list[dict]) -> dict:
    """Count, lowest, median and highest price per m² for rents and for land sales; None where there is no notice."""
    out = {}
    for kind, unit in (("kira", "₺/m²/yıl"), ("satis", "₺/m²")):
        v = [x["tl_per_m2"] for x in rows if x["kind"] == kind]
        out[kind] = {"n": len(v), "unit": unit, "min": min(v), "median": float(np.median(v)), "max": max(v)} if v else None
    return out


@r.get("/layers/land_prices")
def land_prices(p=Depends(need("veri", "uygunluk", "plan", "guven", "onay", "saha", "ilce"))):
    """ONB-06: rents and land prices of municipal tender notices, each with source and date. Shown, not scored.
    Placed on the neighbourhood of the notice; geometry is null when only the district is known. `by_district` has the range
    of each district, `province_scale` two province figures that are not the price of a place."""
    meta = provider().a.meta
    rows = meta.get("land_prices", [])
    feats = [{"type": "Feature", "geometry": {"type": "Point", "coordinates": x["lonlat"]} if x["lonlat"] else None,
              "properties": {k: v for k, v in x.items() if k != "lonlat"}} for x in rows]
    by_district = {d: _price_summary([x for x in rows if x["district"] == d]) for d in sorted({x["district"] for x in rows})}
    scale = [{**s, "label": "≈ il ölçeği"} for s in (meta.get("land_province"), meta.get("land_index")) if s]
    asked = meta.get("land_tax_requested")
    return {"type": "FeatureCollection", "features": feats, "summary": _price_summary(rows), "by_district": by_district,
            "province": meta.get("land_province"), "province_scale": scale, "scored": False,
            "land_tax_value": {"status": "veri aranıyor", "note": "bilgi edinme başvurusu yapıldı" if asked else None, "requested": asked},
            "label": "belediye ihalesi, tahmini bedel", "status": "ok" if rows else "veri aranıyor"}


@r.get("/layers/ses")
def ses(p=Depends(need("veri", "uygunluk", "plan", "guven", "onay", "saha", "ilce"))):
    """ONB-05: TÜİK socio-economic score per district, with the index SEGE-2022 as backup. Shown, not scored; nothing is
    published per neighbourhood."""
    a, L = provider().a, licences()
    backup = {"of": 973, "year": 2022, "source": L["sege"]["name"], "url": L["sege"]["url"]}
    feats = [{"type": "Feature", "geometry": {"type": "MultiPolygon", "coordinates": [[_closed(np.round(rg, 6))] for rg in rings]},
              "properties": {"district": d["name"], "score": d["ses_score"], "levels": d.get("ses_levels"), "year": 2023, "level": "ilçe",
                             "source": "TÜİK Sosyoekonomik Seviye, 2023", "url": L["tuik"]["url"],
                             "sege_2022": {**d["sege_2022"], **backup} if d.get("sege_2022") else None}}
             for d, rings in zip(a.districts, a.dist_rings) if d.get("ses_score") is not None]
    return {"type": "FeatureCollection", "features": feats, "province": a.meta.get("province_cars"), "scored": False,
            "neighbourhood_level": "veri aranıyor", "status": "ok" if feats else "veri aranıyor"}


@r.get("/layers/{name}")
def layer(name: str, bbox: str = Query(..., description="lon0,lat0,lon1,lat1"), src: str = Query("seffaf", pattern="^(seffaf|osm)$"),
          p=Depends(need("veri", "uygunluk", "plan", "guven", "onay", "saha", "ilce"))):
    try:
        q = tuple(float(x) for x in bbox.split(","))
        assert len(q) == 4
    except Exception:
        raise HTTPException(422, "bbox must be lon0,lat0,lon1,lat1")
    P = provider()
    A = P.a
    feats = []

    def pt(lon, lat, **props):
        feats.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]},
                      "properties": props})

    def ln(pts, **props):
        feats.append({"type": "Feature", "geometry": {"type": "LineString", "coordinates": np.round(pts, 6).tolist()},
                      "properties": props})

    inb = lambda lon, lat: q[0] <= lon <= q[2] and q[1] <= lat <= q[3]
    if name == "stations":
        cut = A.meta.get("seq_cut")
        prices = A.meta.get("field_prices", {})
        for s in P.sites(q):
            ocm_year = None
            near = P.ocm((s["lon"] - 0.0015, s["lat"] - 0.0011, s["lon"] + 0.0015, s["lat"] + 0.0011))
            kx = 111.32 * float(np.cos(np.radians(s["lat"])))
            best = [(float(o[2]), (((o[0] - s["lon"]) * kx) ** 2 + ((o[1] - s["lat"]) * 111.32) ** 2) ** 0.5) for o in near if o[2]]
            best = sorted(y for y, d in best if d <= 0.1)
            if best:
                ocm_year = 2000 + int(best[0])
            pt(s["lon"], s["lat"], name=s["name"], brand=s["brand"], dc=bool(s["dc"]), public=bool(s["pub"]),
               kw=s["kw"], n_dc=s["ndc"], n_ac=s["nac"], address=s["addr"], epdk_no=s["no"], sockets=s["sock"],
               green=bool(s["green"]), odd=bool(s["odd"]), n_rec=s["n"], seq=s["seq"], seq_cut=cut,
               dist_year=(2000 + s["dy"]) if s["dy"] else None, ocm_year=ocm_year,
               **_field(prices, s["no"]), c_lon=round(s["lon"], 5), c_lat=round(s["lat"], 5),
               kind="dc" if s["dc"] and s["pub"] else "ac" if s["pub"] else "private")
    elif name == "substations":
        for t in P.trafo(q):
            pt(t[0], t[1], kv=int(t[2]))
    elif name == "roads":
        for cls, acc, pts in P.roads(q):
            ln(pts, cls=cls, access=bool(acc))
    elif name == "lanes":
        for rd, bb in zip(A.roads, P._road_bb):
            if rd["lanes"] and not (bb[2] < q[0] or bb[0] > q[2] or bb[3] < q[1] or bb[1] > q[3]):
                ln(rd["pts"], lanes=rd["lanes"])
    elif name == "masks":
        for k, rings in P.masks(q):
            feats.append({"type": "Feature", "properties": {"kind": k},
                          "geometry": {"type": "MultiPolygon", "coordinates": [[_closed(np.round(r, 6))] for r in rings]}})
    elif name == "neighbourhoods":
        for di in range(len(A.districts)):
            for m in P.neighbourhoods(di, q, src):
                feats.append({"type": "Feature", "properties": {"name": m["name"], "pop": m["pop"], "off": m.get("off") or 0},
                              "geometry": {"type": "MultiPolygon", "coordinates": [[_closed(np.round(r, 6))] for r in m["rings"]]}})
    elif name == "poi":
        for x in P.poi(q):
            pt(x[0], x[1], cat=int(x[2]), opening=int(x[3]) & 3, wheelchair=int(x[3]) >> 2)
    elif name in ("bus", "metro"):
        for lon, lat in getattr(A, name):
            if inb(lon, lat):
                pt(lon, lat)
    elif name == "power":
        for pw in A.power:
            if (pw["pts"][:, 0] >= q[0]).any() and (pw["pts"][:, 0] <= q[2]).any() and (pw["pts"][:, 1] >= q[1]).any() and (pw["pts"][:, 1] <= q[3]).any():
                ln(pw["pts"], kind=pw["kind"], kv=pw["kv"])
    elif name == "landuse":
        for l in A.land:
            if inb(*l["pts"][0]):
                feats.append({"type": "Feature", "properties": {"kind": l["kind"]},
                              "geometry": {"type": "Polygon", "coordinates": [_closed(np.round(l["pts"], 6))]}})
    elif name == "kgm":
        for k in A.kgm:
            if inb(k["lon"], k["lat"]):
                pt(k["lon"], k["lat"], aadt=k["v"][5], motorway=bool(k["oto"]), road=k["road"], suspect=bool(k["bad"]))
    elif name == "kgm_lines":
        for l in A.kgml:
            if inb(*l["pts"][0]) or inb(*l["pts"][-1]):
                ln(l["pts"], cls=l["cls"], motorway=bool(l["oto"]))
    elif name == "osm_only_chargers":
        for o in A.oo:
            if inb(o["lon"], o["lat"]):
                pt(o["lon"], o["lat"], name=o["name"])
    elif name == "ocm":
        for o in P.ocm(q):
            pt(o[0], o[1], year=2000 + int(o[2]) if o[2] else None, dc=bool(o[3]))
    else:
        raise HTTPException(404, f"unknown layer {name}")
    return {"type": "FeatureCollection", "name": name, "features": feats[:MAX_FEATURES],
            "truncated": len(feats) > MAX_FEATURES, "attribution": licences()["osm"]["attribution"]}
