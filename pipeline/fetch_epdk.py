"""EPDK charging stations (ana kaynak). Quota is very low (429 ERR-227): one call per day, cached.

    python -m pipeline.fetch_epdk --date 2026-12-04 [--dry-run] [--from-cache]
"""
from __future__ import annotations

import json
import math

from pipeline.common.cli import Plan, http_get, parser, raw_dir, show, snapshot

URL = "https://apigateway.epdk.gov.tr/sarjIstasyonlari"
SITE_MERGE_M = 50
EXPECTED_ANKARA = (1500, 4000)            # 2,176 on 27 Nov 2026


def plan(day: str) -> Plan:
    return Plan("epdk", "epdk", [
        f"GET {URL} with JSON body {{}} (whole Türkiye, ~17k records) unless data/raw/epdk/{day}.json exists",
        "keep records whose address ends with '/ ANKARA' or whose coordinates fall in the Ankara box",
        "address outside province but coordinates in Ankara -> address_outside_province = true",
        f"merge records within {SITE_MERGE_M} m into one station_site; sockets per record (AC/DC, kW, count)",
        f"validate Ankara record count in {EXPECTED_ANKARA}", "load station_site/station_record/socket, new data_snapshot"],
        urls=[URL], tables=["station_site", "station_record", "socket"], raw=[f"data/raw/epdk/{day}.json"])


def _m(a, b):
    return math.hypot((a[0] - b[0]) * 111320 * math.cos(math.radians(a[1])), (a[1] - b[1]) * 110574)


def transform(records: list[dict]):
    from pipeline.common.validate import in_box
    keep = []
    for r in records:
        addr = (r.get("adres") or r.get("address") or "").upper()
        try:
            lon, lat = float(r.get("boylam") or r.get("lon")), float(r.get("enlem") or r.get("lat"))
        except (TypeError, ValueError):
            continue
        in_ank = in_box(lon, lat)
        if addr.rstrip().endswith("/ ANKARA") or in_ank:
            keep.append({**r, "_lon": lon, "_lat": lat, "_outside": in_ank and not addr.rstrip().endswith("/ ANKARA")})
    sites: list[dict] = []
    for r in keep:
        p = (r["_lon"], r["_lat"])
        s = next((s for s in sites if _m(s["p"], p) <= SITE_MERGE_M), None)
        if s is None:
            s = {"p": p, "records": []}
            sites.append(s)
        s["records"].append(r)
    return keep, sites


def main(argv=None) -> int:
    ap = parser(__doc__)
    ap.add_argument("--from-cache", action="store_true")
    a = ap.parse_args(argv)
    if a.dry_run:
        show(plan(a.date))
        return 0
    from pipeline.common import db, runlog, validate
    from pipeline.common.wkb import point
    f = raw_dir("epdk") / f"{a.date}.json"
    if not f.exists():
        if a.from_cache:
            raise SystemExit(f"{f} not cached")
        f.write_bytes(http_get(URL, json_body={}))
    data = json.loads(f.read_text(encoding="utf-8"))
    records = data if isinstance(data, list) else data.get("data") or data.get("result") or []
    keep, sites = transform(records)
    validate.check_count("EPDK Ankara records", len(keep), *EXPECTED_ANKARA)
    with db.connect() as conn:
        run = runlog.start_run(conn, "epdk", "epdk", a.date, str(f.relative_to(f.parents[3])))
        for s in sites:
            recs = s["records"]
            socks = [(str(k.get("soketTipi") or k.get("type") or ""), str(k.get("akimTipi") or k.get("current") or "AC").upper(),
                      float(k.get("guc") or k.get("kw") or 0)) for r in recs for k in (r.get("soketler") or r.get("sockets") or [])]
            has_dc = any(c == "DC" for _, c, _ in socks)
            sid = conn.execute(
                "INSERT INTO station_site (geom, name, address, is_public, has_dc, max_kw, n_records, address_outside_province,"
                " epdk_nos, source_run_id) VALUES (ST_GeomFromEWKB(%s),%s,%s,true,%s,%s,%s,%s,%s,%s) RETURNING id",
                (point(*s["p"]), recs[0].get("istasyonAdi") or recs[0].get("name"), recs[0].get("adres"), has_dc,
                 int(max([kw for *_, kw in socks] or [0])), len(recs), any(r["_outside"] for r in recs),
                 ",".join(str(r.get("lisansNo") or r.get("epdk_no") or "") for r in recs), run)).fetchone()[0]
            for r in recs:
                rid = conn.execute("INSERT INTO station_record (site_id, epdk_no, operator, raw) VALUES (%s,%s,%s,%s) "
                                   "ON CONFLICT (epdk_no) DO NOTHING RETURNING id",
                                   (sid, r.get("lisansNo") or r.get("epdk_no"), r.get("lisansSahibi"),
                                    json.dumps(r, ensure_ascii=False, default=str))).fetchone()
                for t, c, kw in ([] if rid is None else [(t, c, kw) for t, c, kw in socks]):
                    conn.execute("INSERT INTO socket (record_id, current, type, kw, count) VALUES (%s,%s,%s,%s,1)",
                                 (rid[0], "DC" if c == "DC" else "AC", t, kw))
        runlog.finish_run(conn, run, len(keep), runlog.sha256_file(f))
        snapshot(conn, f"epdk {a.date}")
    print(f"EPDK: {len(keep)} Ankara records, {len(sites)} sites")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
