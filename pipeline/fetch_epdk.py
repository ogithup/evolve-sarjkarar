"""EPDK charging stations (main source). Quota is very low (429 ERR-227): one call per day, cached.

    python -m pipeline.fetch_epdk --date 2026-12-04 [--dry-run] [--from-cache]

The raw answer stays in data/raw/epdk/<date>.json. With that file in place no call is made.
"""
from __future__ import annotations

import json
import math
import re
from collections import Counter, defaultdict

from pipeline.common.cli import Plan, http_get, parser, raw_dir, show, snapshot

URL = "https://apigateway.epdk.gov.tr/sarjIstasyonlari"
SITE_MERGE_M = 50
EXPECTED_ANKARA = (1500, 4000)            # 2,192 on 16 Dec 2026
SOCKET_NAME = {"DC_CCS": "CCS", "DC_CHADEMO": "CHAdeMO", "AC_TYPE2": "Type 2"}


def plan(day: str) -> Plan:
    return Plan("epdk", "epdk", [
        f"GET {URL} with JSON body {{}} (whole Türkiye, ~17k records) unless data/raw/epdk/{day}.json exists",
        "keep records whose address ends with '/ ANKARA' or whose coordinates fall inside a district outline",
        "address outside province but coordinates in Ankara -> address_outside_province = true",
        f"merge records within {SITE_MERGE_M} m into one station_site; sockets per record (AC/DC, kW, count)",
        f"validate Ankara record count in {EXPECTED_ANKARA} and that every record has a socket",
        "replace station_site/station_record/socket, update district counts, new data_snapshot"],
        urls=[URL], tables=["station_site", "station_record", "socket"], raw=[f"data/raw/epdk/{day}.json"])


def records_of(data) -> list[dict]:
    """The record list of the raw answer ({statusCode, ..., data: [...]}) or of a plain list."""
    return data if isinstance(data, list) else data.get("data") or data.get("result") or []


def sockets_of(r: dict) -> list[tuple[str, str, float]]:
    """(AC|DC, plug type, kW) of every socket of one record."""
    out = []
    for k in r.get("soketler") or []:
        try:
            kw = float(str(k.get("soketGucu") or "0").replace(",", "."))
        except ValueError:
            kw = 0.0
        kind = str(k.get("soketTuru") or "")
        out.append(("DC" if k.get("soketTipi") == "DC" else "AC", SOCKET_NAME.get(kind, kind.replace("_", " ")), kw))
    return out


def seq_of(no) -> int:
    """'ŞRJ/7918' -> 7918 (the numbers follow the order of registration)."""
    m = re.search(r"(\d+)\s*$", str(no or ""))
    return int(m.group(1)) if m else 0


DOC_YEAR = [r"\d{1,2}[./-]\d{1,2}[./-](20[12]\d)", r"^(20[12]\d)\s*[/\-_. ]\s*\d", r"\d\s*[/\-_. ]\s*(20[12]\d)$", r"^\d{1,2}-(20[12]\d)-\d+$"]


def doc_year(doc) -> int:
    """Year inside the distribution company's document number; 0 when there is none."""
    for p in DOC_YEAR:
        m = re.search(p, str(doc or "").strip())
        if m:
            return int(m.group(1))
    return 0


def in_ankara_address(addr: str) -> bool:
    return addr.replace("İ", "I").upper().rstrip().endswith("ANKARA") and "/" in addr


def _merge(pts: list[tuple[float, float]]) -> list[list[int]]:
    """Groups of records that are linked by steps of at most SITE_MERGE_M, in order of their first record."""
    if not pts:
        return []
    kx = 111320 * math.cos(math.radians(sum(p[1] for p in pts) / len(pts)))
    xy = [(lon * kx, lat * 110574) for lon, lat in pts]
    parent = list(range(len(xy)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    cells = defaultdict(list)
    for i, (x, y) in enumerate(xy):
        cells[int(x // SITE_MERGE_M), int(y // SITE_MERGE_M)].append(i)
    for (cx, cy), here in cells.items():
        around = [j for dx in (-1, 0, 1) for dy in (-1, 0, 1) for j in cells.get((cx + dx, cy + dy), ())]
        for i in here:
            for j in around:
                if i < j and math.dist(xy[i], xy[j]) <= SITE_MERGE_M:
                    parent[find(i)] = find(j)
    groups = defaultdict(list)
    for i in range(len(xy)):
        groups[find(i)].append(i)
    return sorted(groups.values(), key=lambda g: g[0])


def transform(records: list[dict], inside=None):
    """(records kept for Ankara, sites). `inside(lon, lat)` tells whether a point lies in the province."""
    from pipeline.common.validate import in_box
    inside = inside or in_box
    keep = []
    for r in records:
        addr = " ".join((r.get("adres") or "").split())
        try:
            lon, lat = float(r["boylam"]), float(r["enlem"])
        except (KeyError, TypeError, ValueError):
            continue
        by_address = in_ankara_address(addr)
        if by_address or inside(lon, lat):
            keep.append({**r, "adres": addr, "_lon": lon, "_lat": lat, "_outside": not by_address})
    return keep, [site_of([keep[i] for i in g]) for g in _merge([(r["_lon"], r["_lat"]) for r in keep])]


def site_of(recs: list[dict]) -> dict:
    """One place on the map: the records within 50 m of each other, with their sockets counted together."""
    recs = sorted(recs, key=lambda r: r["_outside"])          # a record with an Ankara address gives the name
    socks = [s for r in recs for s in sockets_of(r)]
    count = Counter(socks)
    text = " · ".join(f"{n} × {cur} {typ} {kw:g} kW" for (cur, typ, kw), n in
                      sorted(count.items(), key=lambda t: (t[0][0] != "DC", -t[0][2], t[0][1])))
    years = [y for y in (doc_year(r.get("dagitimSirketiOlumluGorusBelgeNumarasi")) for r in recs) if y]
    nos = [r["sarjIstasyonuNo"] for r in recs if r.get("sarjIstasyonuNo")]
    return {"p": (sum(r["_lon"] for r in recs) / len(recs), sum(r["_lat"] for r in recs) / len(recs)), "records": recs,
            "name": (recs[0].get("sarjIstasyonuAdi") or "").strip(),
            "brand": " / ".join(sorted({(r.get("marka") or "").strip() for r in recs} - {""})),
            "address": re.sub(r"\s*/\s*ANKARA$", "", recs[0]["adres"], flags=re.I),
            "public": any(r.get("hizmetSekli") == "HALKA_ACIK" for r in recs),
            "n_dc": sum(c == "DC" for c, _, _ in socks), "n_ac": sum(c == "AC" for c, _, _ in socks),
            "max_kw": round(max([kw for c, _, kw in socks if c == "DC"] or [0])),
            "seq": min([s for s in map(seq_of, nos) if s] or [0]), "doc_year": min(years or [0]),
            "green": any(r.get("yesilSarjIstasyonuMu") == "EVET" for r in recs), "outside": any(r["_outside"] for r in recs),
            "nos": ", ".join(nos), "sockets": text}


def load(conn, sites: list[dict], run: int, find_district) -> None:
    from pipeline.common.layers import set_stats
    from pipeline.common.wkb import point
    for t in ("socket", "station_record", "station_site"):
        conn.execute(f"DELETE FROM {t}")
    per = defaultdict(Counter)
    for s in sites:
        sid = conn.execute(
            "INSERT INTO station_site (geom, name, brand, address, is_public, has_dc, max_kw, n_dc, n_ac, n_records, epdk_seq, "
            "doc_year, green, address_outside_province, epdk_nos, sockets, source_run_id) "
            "VALUES (%s::geometry,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id",
            (point(*s["p"]), s["name"], s["brand"], s["address"], s["public"], s["n_dc"] > 0, s["max_kw"], s["n_dc"], s["n_ac"],
             len(s["records"]), s["seq"], max(0, s["doc_year"] - 2000), s["green"], s["outside"], s["nos"], s["sockets"], run)
        ).fetchone()[0]
        d = find_district(*s["p"])
        per[d].update(epdk=len(s["records"]), sites=1, dc=int(s["n_dc"] > 0 and s["public"]))
        for r in s["records"]:
            raw = {k: v for k, v in r.items() if not k.startswith("_")}
            rid = conn.execute(
                "INSERT INTO station_record (site_id, epdk_no, operator, distribution_company, raw) VALUES (%s,%s,%s,%s,%s) RETURNING id",
                (sid, r.get("sarjIstasyonuNo"), r.get("sarjAgiIsletmecisiUnvan"), r.get("olumluGorusVerenDagitimSirketiLisansUnvani"),
                 json.dumps(raw, ensure_ascii=False))).fetchone()[0]
            for (cur, typ, kw), n in Counter(sockets_of(r)).items():
                conn.execute("INSERT INTO socket (record_id, current, type, kw, count) VALUES (%s,%s,%s,%s,%s)", (rid, cur, typ, kw, n))
    set_stats(conn, {d: dict(c) for d, c in per.items() if d is not None})


def main(argv=None) -> int:
    ap = parser(__doc__)
    ap.add_argument("--from-cache", action="store_true", help="never call the API; stop if the raw file is missing")
    a = ap.parse_args(argv)
    if a.dry_run:
        show(plan(a.date))
        return 0
    from pipeline.common import db, runlog, validate
    from pipeline.common.layers import Districts, set_meta
    f = raw_dir("epdk") / f"{a.date}.json"
    if not f.exists():
        if a.from_cache:
            raise SystemExit(f"{f} not cached")
        f.write_bytes(http_get(URL, json_body={}))
    records = records_of(json.loads(f.read_text(encoding="utf-8")))
    with db.connect() as conn:
        dist = Districts(conn)
        keep, sites = transform(records, lambda lon, lat: dist.find(lon, lat) is not None)
        validate.check_count("EPDK Ankara records", len(keep), *EXPECTED_ANKARA)
        empty = [r.get("sarjIstasyonuNo") for r in keep if not sockets_of(r)]
        if empty:
            print(f"warning: {len(empty)} records without a socket: {empty[:5]}")
        run = runlog.start_run(conn, "epdk", "epdk", a.date, f"data/raw/epdk/{f.name}")
        load(conn, sites, run, dist.find)
        dc = sum(s["public"] and s["n_dc"] > 0 for s in sites)
        set_meta(conn, dates={"epdk": a.date}, counts={"epdk_records": len(keep), "epdk_sites": len(sites), "epdk_public_dc_sites": dc})
        runlog.finish_run(conn, run, len(keep), runlog.sha256_file(f))
        snapshot(conn, f"epdk {a.date}")
    print(f"EPDK {a.date}: {len(keep)} Ankara records, {len(sites)} sites, {dc} public with DC, "
          f"{sum(s['n_ac'] for s in sites)} AC and {sum(s['n_dc'] for s in sites)} DC sockets")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
