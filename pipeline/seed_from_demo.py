"""One-time seed: decode ANK_DATA from reference/demo-v10.html and load it into PostGIS.

Every row gets source_run.source = 'demo_v10_seed'. Order of rows = order in the demo (the core
reads layers ORDER BY id, so results are identical to the demo).

    python -m pipeline.seed_from_demo [--html reference/demo-v10.html] [--reset]
"""
from __future__ import annotations

import argparse
import io
import json
import re
import sys
from datetime import date
from pathlib import Path

import numpy as np

from pipeline.common import db  # noqa: F401  (also puts api/ on sys.path)
from pipeline.common.wkb import linestring, multipolygon, point
from sarjkarar.data.ankdata import decode, load_ank_data

ROOT = Path(__file__).resolve().parents[1]
DATA_TABLES = ["socket", "station_record", "station_site", "osm_road", "osm_poi", "osm_mask", "osm_substation",
               "osm_powerline", "osm_landuse", "osm_transit", "osm_only_charger", "ocm_poi", "kgm_count",
               "kgm_class_line", "raster_grid", "place", "work_window", "neighbourhood"]


def copy(conn, table: str, cols: list[str], rows) -> int:
    n = 0
    with conn.cursor().copy(f"COPY {table} ({', '.join(cols)}) FROM STDIN") as cp:
        for r in rows:
            cp.write_row(r)
            n += 1
    return n


def d2iso(s: str) -> date | None:
    m = re.match(r"(\d{2})\.(\d{2})\.(\d{4})", s or "")
    if m:
        return date(int(m[3]), int(m[2]), int(m[1]))
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})", s or "")
    return date(int(m[1]), int(m[2]), int(m[3])) if m else None


SOCK = re.compile(r"(\d+)\s*×\s*(AC|DC)\s+(.*?)\s+([\d.,]+)\s*kW")


# demo EXP_W: three synthetic experts (is_synthetic = true), answers generated with pairs_from_w
EXP_W = [[0.36, 0.14, 0.10, 0.18, 0.05, 0.12, 0.05], [0.12, 0.34, 0.24, 0.07, 0.07, 0.06, 0.10],
         [0.22, 0.16, 0.10, 0.10, 0.16, 0.08, 0.18]]
EXP_PROFILE = ["Örnek: trafik ve ulaşım ağırlıklı bakış (sentetik)", "Örnek: nüfus ve ticaret ağırlıklı bakış (sentetik)",
               "Örnek: şebeke ve arsa maliyeti ağırlıklı bakış (sentetik)"]


def seed_experts(conn) -> None:
    from sarjkarar.core.ahp import ahp, matrix, pairs_from_w
    if conn.execute("SELECT count(*) FROM expert WHERE is_synthetic").fetchone()[0]:
        return
    for q, w in enumerate(EXP_W):
        pv = pairs_from_w(w)
        wv, cr = ahp(matrix(pv))
        eid = conn.execute("INSERT INTO expert (label, profile, is_synthetic) VALUES (%s,%s,true) RETURNING id",
                           (f"Örnek uzman {'ABC'[q]}", EXP_PROFILE[q])).fetchone()[0]
        conn.execute("INSERT INTO ahp_answer (expert_id, pairs, cr, weights) VALUES (%s,%s,%s,%s)",
                     (eid, pv, cr, [float(x) for x in wv]))


def main(argv=None) -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--html", default=str(ROOT / "reference" / "demo-v10.html"))
    ap.add_argument("--reset", action="store_true", help="delete earlier demo_v10_seed rows first")
    a = ap.parse_args(argv)
    if not Path(a.html).exists():
        sys.exit(f"{a.html} not found. Copy demo v10 to reference/demo-v10.html (it is git-ignored).")
    D = load_ank_data(a.html)
    A = decode(D)
    meta = D["meta"]
    with db.connect() as conn:
        exists = conn.execute("SELECT count(*) FROM source_run WHERE source='demo_v10_seed'").fetchone()[0]
        if exists and not a.reset:
            print("demo_v10_seed already loaded (use --reset to reload)")
            return
        if exists:
            for t in ["plan_pick", "plan_grid", "assumption", "approval", "field_check", "plan_run"]:
                conn.execute(f"DELETE FROM {t}")
            for t in DATA_TABLES + ["district"]:
                conn.execute(f"DELETE FROM {t}")
            conn.execute("DELETE FROM source_run WHERE source='demo_v10_seed'")
        lic = "demo v10 seed: OSM ODbL 1.0, EPDK, WorldPop CC BY 4.0, OCM CC BY 4.0, Copernicus DEM, Şeffaf Ankara, KGM"
        run = conn.execute(
            "INSERT INTO source_run (source, data_date, license, attribution, raw_path, notes) VALUES "
            "('demo_v10_seed', %s, %s, %s, %s, %s) RETURNING id",
            (d2iso(meta["dates"]["epdk"]), lic,
             "© OpenStreetMap katkıcıları · EPDK · WorldPop · Open Charge Map · Copernicus · Şeffaf Ankara · KGM",
             "reference/demo-v10.html", json.dumps({"dates": meta["dates"], "counts": meta["counts"]}, ensure_ascii=False))
        ).fetchone()[0]
        n = 0
        # districts keep the demo index so URLs and fixtures stay stable
        for di, d in enumerate(A.districts):
            stats = {k: v for k, v in d.items() if k not in ("win",)}
            did = conn.execute(
                "INSERT INTO district (idx, name, geom, area_km2, hgm_km2, pop, stats, source_run_id) "
                "VALUES (%s,%s,%s::geometry,%s,%s,%s,%s,%s) RETURNING id",
                (di, d["name"], multipolygon(A.dist_rings[di]), d.get("area"), d.get("hgm"), d.get("pop"),
                 json.dumps(stats, ensure_ascii=False), run)).fetchone()[0]
            for r, w in enumerate(d.get("win", [])):
                conn.execute("INSERT INTO work_window (district_id, rank, label, center, pop_est) VALUES (%s,%s,%s,%s::geometry,%s)",
                             (did, r, w["name"], point(w["lon"], w["lat"]), w.get("pop")))
            n += 1
        ids = dict(conn.execute("SELECT idx, id FROM district").fetchall())
        n += copy(conn, "neighbourhood", ["district_id", "name", "src", "registered_pop", "label_off", "geom", "source_run_id"],
                  ([ids[m["d"]], m["name"], "osm", m["pop"], 0, multipolygon(m["rings"]), run] for m in A.mah))
        n += copy(conn, "neighbourhood", ["district_id", "name", "src", "registered_pop", "label_off", "geom", "source_run_id"],
                  ([ids[m["d"]], m["name"], "seffaf", m["pop"], m["off"], multipolygon(m["rings"]), run] for m in A.mahs))
        n += copy(conn, "place", ["district_id", "name", "type", "geom", "source_run_id"],
                  ([ids.get(p["d"]), p["name"], p["type"], point(p["lon"], p["lat"]), run] for p in A.places))
        n += copy(conn, "osm_road", ["cls", "access_ok", "lanes", "geom", "source_run_id"],
                  ([r["cls"], bool(r["acc"]), r["lanes"], linestring(r["pts"]), run] for r in A.roads))
        n += copy(conn, "osm_mask", ["kind", "geom", "source_run_id"],
                  ([m["kind"], multipolygon(m["rings"]), run] for m in A.masks))
        n += copy(conn, "osm_poi", ["cat", "opening_24_7", "wheelchair", "geom", "source_run_id"],
                  ([int(p[2]), int(p[3]) & 3, int(p[3]) >> 2, point(p[0], p[1]), run] for p in A.poi))
        n += copy(conn, "osm_substation", ["voltage_kv", "geom", "source_run_id"],
                  ([int(t[2]), point(t[0], t[1]), run] for t in A.trafo))
        n += copy(conn, "osm_powerline", ["kind", "kv", "geom", "source_run_id"],
                  ([p["kind"], p["kv"], linestring(p["pts"]), run] for p in A.power))
        n += copy(conn, "osm_landuse", ["kind", "geom", "source_run_id"],
                  ([l["kind"], linestring(l["pts"]), run] for l in A.land))
        n += copy(conn, "osm_transit", ["kind", "geom", "source_run_id"],
                  ([k, point(x, y), run] for k, arr in (("bus", A.bus), ("metro", A.metro)) for x, y in arr))
        n += copy(conn, "osm_only_charger", ["name", "m", "geom", "source_run_id"],
                  ([o["name"], o["m"], point(o["lon"], o["lat"]), run] for o in A.oo))
        n += copy(conn, "ocm_poi", ["date_created", "has_dc", "geom", "source_run_id"],
                  ([date(2000 + int(o[2]), 1, 1) if o[2] else None, bool(o[3]), point(o[0], o[1]), run] for o in A.ocm))
        n += copy(conn, "kgm_count", ["aadt", "by_class", "kind", "motorway", "suspect", "rm", "road", "geom", "source_run_id"],
                  ([k["v"][5], k["v"], k["kind"], bool(k["oto"]), bool(k["bad"]), k["rm"], k["road"], point(k["lon"], k["lat"]), run]
                   for k in A.kgm))
        n += copy(conn, "kgm_class_line", ["cls", "motorway", "geom", "source_run_id"],
                  ([l["cls"], bool(l["oto"]), linestring(l["pts"]), run] for l in A.kgml))
        # stations: one site per 50 m merged EPDK location (+ records and sockets parsed from the text)
        for s in A.sites:
            sid = conn.execute(
                "INSERT INTO station_site (geom, name, brand, address, is_public, has_dc, max_kw, n_dc, n_ac, n_records, "
                "epdk_seq, doc_year, green, address_outside_province, epdk_nos, sockets, source_run_id) "
                "VALUES (%s::geometry,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id",
                (point(s["lon"], s["lat"]), s["name"], s["brand"], s["addr"], bool(s["pub"]), bool(s["dc"]), s["kw"],
                 s["ndc"], s["nac"], s["n"], s["seq"], s["dy"], bool(s["green"]), bool(s["odd"]), s["no"], s["sock"], run)
            ).fetchone()[0]
            nos = [x.strip() for x in re.split(r"[·,;]", s["no"] or "") if x.strip()]
            for no in nos:
                rid = conn.execute("INSERT INTO station_record (site_id, epdk_no, operator) VALUES (%s,%s,%s) "
                                   "ON CONFLICT (epdk_no) DO NOTHING RETURNING id", (sid, no, s["brand"])).fetchone()
                if rid and len(nos) == 1:
                    for cnt, cur, typ, kw in SOCK.findall(s["sock"] or ""):
                        conn.execute("INSERT INTO socket (record_id, current, type, kw, count) VALUES (%s,%s,%s,%s,%s)",
                                     (rid[0], cur, typ, float(kw.replace(",", ".")), int(cnt)))
            n += 1
        # rasters as compact grids (CSR population, bit-packed slope)
        buf = io.BytesIO()
        np.savez_compressed(buf, rows=A.pop_rows, cols=A.pop_cols, vals=A.pop_vals)
        conn.execute("INSERT INTO raster_grid (name, meta, data, source_run_id) VALUES ('pop', %s, %s, %s)",
                     (json.dumps(meta["pop_grid"]), buf.getvalue(), run))
        if A.slope is not None:
            sm = {k: v for k, v in A.slope.items() if k != "bits"}
            conn.execute("INSERT INTO raster_grid (name, meta, data, source_run_id) VALUES ('slope', %s, %s, %s)",
                         (json.dumps(sm), np.packbits(A.slope["bits"]).tobytes(), run))
        extra = {k: meta[k] for k in ("origin", "dates", "counts", "seq_cut", "epdk_monthly", "seffaf_date",
                                      "hgm_province_km2", "osm_province_km2", "kgm", "lane_share", "merge_m") if k in meta}
        conn.execute("INSERT INTO raster_grid (name, meta, data, source_run_id) VALUES ('meta', %s, %s, %s)",
                     (json.dumps(extra, ensure_ascii=False), b"", run))
        conn.execute("INSERT INTO data_snapshot (runs, note) VALUES (ARRAY[%s], 'demo v10 seed')", (run,))
        seed_experts(conn)
        conn.execute("UPDATE source_run SET row_count=%s WHERE id=%s", (n, run))
        print(f"seeded {n} rows (source_run {run})")


if __name__ == "__main__":
    main()
