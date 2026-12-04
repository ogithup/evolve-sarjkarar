"""Open Charge Map, full Türkiye export (the seed was cut at 200 records) -> ocm_poi.

    python -m pipeline.fetch_ocm --date 2026-12-04 [--dry-run]

Preferred: GitHub openchargemap/ocm-export data/TR (one JSON per POI). Fallback: the API with OCM_API_KEY.
DateCreated = day added to OCM, not the opening day. DataProvider is kept (licence may differ per record).
"""
from __future__ import annotations

import json
import os

from pipeline.common.cli import Plan, http_get, parser, raw_dir, show, snapshot

EXPORT = "https://api.github.com/repos/openchargemap/ocm-export/contents/data/TR"
API = "https://api.openchargemap.io/v3/poi?countrycode=TR&maxresults=5000&compact=true&key={key}"


def plan(day: str) -> Plan:
    return Plan("ocm", "ocm", [
        "list data/TR in openchargemap/ocm-export and download every JSON (or call the API with OCM_API_KEY)",
        "keep POIs in the Ankara box; has_dc = any connection with CurrentTypeID 30 (DC)",
        "validate: Ankara count > 200 and years start in 2018 or earlier", "load ocm_poi, new data_snapshot"],
        urls=[EXPORT, API.format(key="$OCM_API_KEY")], raw=[f"data/raw/ocm/{day}.json"], tables=["ocm_poi"],
        needs=["OCM_API_KEY (only for the API fallback)"])


def has_dc(p: dict) -> bool:
    return any((c.get("CurrentTypeID") == 30) or (c.get("CurrentType") or {}).get("ID") == 30 for c in p.get("Connections") or [])


def main(argv=None) -> int:
    a = parser(__doc__).parse_args(argv)
    if a.dry_run:
        show(plan(a.date))
        return 0
    from pipeline.common import db, runlog, validate
    from pipeline.common.wkb import point
    f = raw_dir("ocm") / f"{a.date}.json"
    if not f.exists():
        key = os.environ.get("OCM_API_KEY")
        if key:
            pois = json.loads(http_get(API.format(key=key)))
        else:
            pois = [json.loads(http_get(e["download_url"])) for e in json.loads(http_get(EXPORT)) if e["name"].endswith(".json")]
        f.write_text(json.dumps(pois, ensure_ascii=False), encoding="utf-8")
    pois = json.loads(f.read_text(encoding="utf-8"))
    ank = [p for p in pois if validate.in_box(p["AddressInfo"]["Longitude"], p["AddressInfo"]["Latitude"])]
    validate.check_count("OCM Ankara", len(ank), 201, 5000)
    with db.connect() as conn:
        run = runlog.start_run(conn, "ocm", "ocm", a.date, str(f))
        for p in ank:
            ai = p["AddressInfo"]
            conn.execute("INSERT INTO ocm_poi (ocm_id, date_created, has_dc, geom, raw, source_run_id) "
                         "VALUES (%s,%s,%s,ST_GeomFromEWKB(%s),%s,%s)",
                         (p["ID"], (p.get("DateCreated") or "")[:10] or None, has_dc(p), point(ai["Longitude"], ai["Latitude"]),
                          json.dumps({"DataProviderID": p.get("DataProviderID")}), run))
        runlog.finish_run(conn, run, len(ank), runlog.sha256_file(f))
        snapshot(conn, f"ocm {a.date}")
    print(f"OCM: {len(ank)} Ankara POIs")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
