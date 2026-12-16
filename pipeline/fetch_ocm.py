"""Open Charge Map, full Türkiye export -> ocm_poi (the 'before' state of the Ankara backtest).

    python -m pipeline.fetch_ocm --date 2026-12-04 [--dry-run] [--from-cache]

Source: GitHub openchargemap/ocm-export, folder data/TR, one JSON per POI. The folder is listed with the git
trees API, because the contents API stops at 1,000 files. Fallback: the OCM API with OCM_API_KEY.
DateCreated = day added to OCM, not the opening day. DataProviderID is kept (licence may differ per record).
"""
from __future__ import annotations

import json
import os
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

from pipeline.common.cli import Plan, http_get, parser, raw_dir, show, snapshot

TREE = "https://api.github.com/repos/openchargemap/ocm-export/git/trees/main:data/TR"
FILE = "https://raw.githubusercontent.com/openchargemap/ocm-export/main/data/TR/{name}"
API = "https://api.openchargemap.io/v3/poi?countrycode=TR&maxresults=5000&compact=true&key={key}"
EXPECTED_TR = (1500, 20000)      # 2,098 files on 16 Dec 2026 (last change of the folder: 22 Apr 2026)
EXPECTED_ANKARA = (150, 5000)    # 200 of them lie inside the province


def plan(day: str) -> Plan:
    return Plan("ocm", "ocm", [
        "list data/TR in openchargemap/ocm-export and download every JSON (or call the API with OCM_API_KEY)",
        "the number of POIs must equal the number of listed files, so a cut list cannot be loaded",
        "keep POIs inside the district outlines; has_dc = any connection with CurrentTypeID 30 (DC)",
        f"validate: Türkiye count in {EXPECTED_TR}, Ankara count in {EXPECTED_ANKARA}",
        "replace ocm_poi, update district counts, new data_snapshot"],
        urls=[TREE, API.format(key="$OCM_API_KEY")], raw=[f"data/raw/ocm/{day}.json"], tables=["ocm_poi"],
        needs=["OCM_API_KEY (only for the API fallback)"])


def has_dc(p: dict) -> bool:
    return any((c.get("CurrentTypeID") == 30) or (c.get("CurrentType") or {}).get("ID") == 30 for c in p.get("Connections") or [])


def created(p: dict) -> str | None:
    return (p.get("DateCreated") or "")[:10] or None


def names_of(tree: dict) -> list[str]:
    """File names of the folder listing; a truncated listing is refused."""
    if tree.get("truncated"):
        raise SystemExit("GitHub cut the file list of data/TR; refusing to load a partial export")
    return [t["path"] for t in tree["tree"] if t["type"] == "blob" and t["path"].endswith(".json")]


def download() -> list[dict]:
    key = os.environ.get("OCM_API_KEY")
    if key:
        return json.loads(http_get(API.format(key=key)))
    names = names_of(json.loads(http_get(TREE)))
    with ThreadPoolExecutor(8) as ex:
        return list(ex.map(lambda n: json.loads(http_get(FILE.format(name=n))), names))


def ankara(pois: list[dict], find) -> list[tuple[int, dict]]:
    """(district id, POI) inside the province, oldest first."""
    out = []
    for p in pois:
        ai = p.get("AddressInfo") or {}
        if ai.get("Longitude") is None or ai.get("Latitude") is None:
            continue
        d = find(ai["Longitude"], ai["Latitude"])
        if d is not None:
            out.append((d, p))
    return sorted(out, key=lambda t: created(t[1]) or "")


def main(argv=None) -> int:
    ap = parser(__doc__)
    ap.add_argument("--from-cache", action="store_true", help="no download; stop if the raw file is missing")
    a = ap.parse_args(argv)
    if a.dry_run:
        show(plan(a.date))
        return 0
    from pipeline.common import db, runlog, validate
    from pipeline.common.layers import Districts, set_meta, set_stats
    from pipeline.common.wkb import point
    f = raw_dir("ocm") / f"{a.date}.json"
    if not f.exists():
        if a.from_cache:
            raise SystemExit(f"{f} not cached")
        f.write_text(json.dumps(download(), ensure_ascii=False), encoding="utf-8")
    pois = json.loads(f.read_text(encoding="utf-8"))
    validate.check_count("OCM Türkiye", len(pois), *EXPECTED_TR)
    with db.connect() as conn:
        dist = Districts(conn)
        ank = ankara(pois, dist.find)
        validate.check_count("OCM Ankara", len(ank), *EXPECTED_ANKARA)
        run = runlog.start_run(conn, "ocm", "ocm", a.date, f"data/raw/ocm/{f.name}", f"{len(pois)} POIs in Türkiye")
        conn.execute("DELETE FROM ocm_poi")
        for _, p in ank:
            ai = p["AddressInfo"]
            conn.execute("INSERT INTO ocm_poi (ocm_id, date_created, has_dc, geom, raw, source_run_id) "
                         "VALUES (%s,%s,%s,%s::geometry,%s,%s)",
                         (p["ID"], created(p), has_dc(p), point(ai["Longitude"], ai["Latitude"]),
                          json.dumps({"DataProviderID": p.get("DataProviderID"), "title": ai.get("Title")}, ensure_ascii=False), run))
        days = [created(p) for _, p in ank if created(p)]
        per = Counter(d for d, _ in ank)
        set_stats(conn, {did: {"ocm": per[did]} for did, *_ in dist.items})
        set_meta(conn, dates={"ocm": days[-1]}, counts={"ocm": len(ank), "ocm_turkiye": len(pois)})
        runlog.finish_run(conn, run, len(ank), runlog.sha256_file(f))
        snapshot(conn, f"ocm {a.date}")
    years = " · ".join(f"{y}: {n}" for y, n in sorted(Counter(d[:4] for d in days).items()))
    print(f"OCM {a.date}: {len(pois)} POIs in Türkiye, {len(ank)} in Ankara, added {days[0]} to {days[-1]} ({years})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
