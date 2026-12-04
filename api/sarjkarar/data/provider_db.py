"""Load the layers from PostGIS into memory (ORDER BY id = demo order) and serve them like AnkProvider."""
from __future__ import annotations

import io
import json

import numpy as np
from sqlalchemy import text

from .ankdata import AnkData
from .provider_ank import AnkProvider


def _rings(geojson: str) -> list[np.ndarray]:
    g = json.loads(geojson)
    out = []
    polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
    for poly in polys:
        for ring in poly:
            a = np.asarray(ring, np.float64)
            if len(a) > 1 and (a[0] == a[-1]).all():
                a = a[:-1]
            # drop padding added by the writer (leading repeats of the first vertex)
            while len(a) > 1 and (a[0] == a[1]).all():
                a = a[1:]
            out.append(a)
    return out


def _line(geojson: str) -> np.ndarray:
    a = np.asarray(json.loads(geojson)["coordinates"], np.float64)
    return a


def load_ank_from_db(engine) -> AnkData:
    q = lambda sql, **kw: conn.execute(text(sql), kw).fetchall()
    with engine.connect() as conn:
        drows = q("SELECT id, idx, name, ST_AsGeoJSON(geom, 15), area_km2, hgm_km2, pop, stats FROM district ORDER BY idx")
        idx_of = {r[0]: r[1] for r in drows}
        districts, dist_rings = [], []
        for did, idx, name, gj, area, hgm, pop, stats in drows:
            d = dict(stats or {})
            d.update(name=name, area=area, hgm=hgm, pop=pop, id=did, idx=idx)
            d["win"] = [dict(name=r[0], lon=r[1], lat=r[2], pop=r[3]) for r in
                        q("SELECT label, ST_X(center), ST_Y(center), pop_est FROM work_window WHERE district_id=:d ORDER BY rank", d=did)]
            districts.append(d)
            dist_rings.append(_rings(gj))

        def mahs(src):
            return [dict(d=idx_of.get(r[0], -1), name=r[1], pop=r[2], off=r[3] or 0, rings=_rings(r[4])) for r in
                    q("SELECT district_id, name, registered_pop, label_off, ST_AsGeoJSON(geom, 15) FROM neighbourhood "
                      "WHERE src=:s ORDER BY id", s=src)]

        roads = [dict(cls=r[0], acc=int(r[1]), lanes=r[2] or 0, pts=_line(r[3])) for r in
                 q("SELECT cls, access_ok, lanes, ST_AsGeoJSON(geom, 15) FROM osm_road ORDER BY id")]
        masks = [dict(kind=r[0], rings=_rings(r[1])) for r in q("SELECT kind, ST_AsGeoJSON(geom, 15) FROM osm_mask ORDER BY id")]
        poi = np.array([(r[0], r[1], r[2], (r[3] or 0) | ((r[4] or 0) << 2)) for r in
                        q("SELECT ST_X(geom), ST_Y(geom), cat, opening_24_7, wheelchair FROM osm_poi ORDER BY id")]).reshape(-1, 4)
        trafo = np.array(q("SELECT ST_X(geom), ST_Y(geom), coalesce(voltage_kv,0) FROM osm_substation ORDER BY id"),
                         np.float64).reshape(-1, 3)
        sites = [dict(id=r[0], lon=r[1], lat=r[2], name=r[3], brand=r[4], addr=r[5], pub=int(r[6]), dc=int(r[7]), kw=r[8],
                      ndc=r[9], nac=r[10], n=r[11], seq=r[12] or 0, dy=r[13] or 0, green=int(r[14] or 0),
                      odd=int(r[15] or 0), no=r[16], sock=r[17]) for r in
                 q("SELECT id, ST_X(geom), ST_Y(geom), name, brand, address, is_public, has_dc, max_kw, n_dc, n_ac, n_records, "
                   "epdk_seq, doc_year, green, address_outside_province, epdk_nos, sockets FROM station_site ORDER BY id")]
        ocm = np.array([(r[0], r[1], (r[2] - 2000) if r[2] else 0, int(r[3])) for r in
                        q("SELECT ST_X(geom), ST_Y(geom), extract(year from date_created)::int, has_dc FROM ocm_poi ORDER BY id")],
                       np.float64).reshape(-1, 4)
        places = [dict(lon=r[0], lat=r[1], type=r[2], d=idx_of.get(r[3], -1), name=r[4]) for r in
                  q("SELECT ST_X(geom), ST_Y(geom), type, district_id, name FROM place ORDER BY id")]
        rg = {r[0]: (r[1], bytes(r[2])) for r in q("SELECT name, meta, data FROM raster_grid")}
        meta = dict(rg["meta"][0]) if "meta" in rg else {}
        rows = cols = np.zeros(0, np.int32)
        vals = np.zeros(0, np.float32)
        if "pop" in rg:
            meta["pop_grid"] = rg["pop"][0]
            z = np.load(io.BytesIO(rg["pop"][1]))
            rows, cols, vals = z["rows"], z["cols"], z["vals"]
        slope = None
        if "slope" in rg:
            sm = dict(rg["slope"][0])
            bits = np.unpackbits(np.frombuffer(rg["slope"][1], np.uint8))[: sm["nc"] * sm["nr"]]
            sm["bits"] = bits
            slope = sm
        pts = lambda k: np.array(q("SELECT ST_X(geom), ST_Y(geom) FROM osm_transit WHERE kind=:k ORDER BY id", k=k),
                                 np.float64).reshape(-1, 2)
        power = [dict(kind=r[0], kv=r[1], pts=_line(r[2])) for r in
                 q("SELECT kind, kv, ST_AsGeoJSON(geom, 15) FROM osm_powerline ORDER BY id")]
        land = [dict(kind=r[0], pts=_line(r[1])) for r in q("SELECT kind, ST_AsGeoJSON(geom, 15) FROM osm_landuse ORDER BY id")]
        kgm = [dict(lon=r[0], lat=r[1], v=list(r[2] or []), kind=r[3], oto=int(r[4]), bad=int(r[5]), rm=r[6], road=r[7]) for r in
               q("SELECT ST_X(geom), ST_Y(geom), by_class, kind, motorway, suspect, rm, road FROM kgm_count ORDER BY id")]
        kgml = [dict(cls=r[0], oto=int(r[1]), pts=_line(r[2])) for r in
                q("SELECT cls, motorway, ST_AsGeoJSON(geom, 15) FROM kgm_class_line ORDER BY id")]
        oo = [dict(lon=r[0], lat=r[1], m=r[2], name=r[3]) for r in
              q("SELECT ST_X(geom), ST_Y(geom), m, name FROM osm_only_charger ORDER BY id")]
        osm_mah, seffaf_mah = mahs("osm"), mahs("seffaf")
        bus, metro = pts("bus"), pts("metro")
    if "pop_grid" not in meta:
        meta["pop_grid"] = {"x0": 0, "y0": 0, "sx": 1, "sy": 1, "nc": 1, "nr": 1, "k": 40}
    return AnkData(meta=meta, districts=districts, dist_rings=dist_rings, mah=osm_mah, mahs=seffaf_mah, roads=roads,
                   masks=masks, poi=poi, trafo=trafo, sites=sites, ocm=ocm, places=places, pop_rows=rows, pop_cols=cols,
                   pop_vals=vals, slope=slope, bus=bus, metro=metro, power=power, land=land, kgm=kgm,
                   kgml=kgml, oo=oo)


class DbProvider(AnkProvider):
    def __init__(self, engine):
        super().__init__(load_ank_from_db(engine))
