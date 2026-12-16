"""ABB Şeffaf Ankara neighbourhood layer (registered population) -> neighbourhood(src='seffaf').

    python -m pipeline.fetch_seffaf --date 2026-12-04 [--dry-run] [--file GEOJSON]

The file is saved by hand with the site's own buttons: map layer "Nüfus ve Demografi", Veri İndir, a rectangle
around the whole province, GeoJSON İndir. The script does not call the data service behind the site.
The site dates the layer 01.07.2022 and does not state the year of the population figures.
"""
from __future__ import annotations

import json
from pathlib import Path

from pipeline.common.cli import Plan, parser, raw_dir, show, snapshot

SITE = "https://seffaf.ankara.bel.tr"
LAYER_DATE = "01.07.2022"
EXPECTED = (1400, 1450)          # 1,425 neighbourhoods
EXPECTED_POP = (5_700_000, 5_950_000)   # 5,802,721 people


def plan(day: str) -> Plan:
    return Plan("seffaf", "seffaf", [
        f"read data/raw/seffaf/{day}.geojson, saved by hand from {SITE}",
        f"validate count in {EXPECTED} and registered population in {EXPECTED_POP}",
        "match each neighbourhood to its district by the district name in the file",
        "WorldPop people per neighbourhood from the population grid", "replace neighbourhood (src='seffaf')"],
        urls=[SITE], raw=[f"data/raw/seffaf/{day}.geojson"], tables=["neighbourhood"])


def rings_of(geom: dict) -> list:
    """All rings of a (Multi)Polygon as lon/lat arrays (even-odd rule, as in the seed)."""
    import numpy as np
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    return [np.asarray(r, np.float64)[:, :2] for poly in polys for r in poly if len(r) >= 4]


def people_in(prov, rings) -> float:
    """WorldPop people whose pixel centre lies inside the rings."""
    import numpy as np
    a = np.vstack(rings)
    px = prov.pop_pixels((*a.min(axis=0), *a.max(axis=0)))
    x, y = px["lon"], px["lat"]
    inside = np.zeros(len(x), bool)
    for r in rings:
        for (x0, y0), (x1, y1) in zip(r[:-1], r[1:]):
            if y0 != y1:
                inside ^= ((y0 > y) != (y1 > y)) & (x < (x1 - x0) * (y - y0) / (y1 - y0) + x0)
    return float(px["val"][inside].sum())


def main(argv=None) -> int:
    ap = parser(__doc__)
    ap.add_argument("--file", help="GeoJSON to load instead of data/raw/seffaf/<date>.geojson")
    a = ap.parse_args(argv)
    if a.dry_run:
        show(plan(a.date))
        return 0
    from pipeline.common import db, runlog, validate
    from pipeline.common.layers import Districts, set_meta, set_stats, tr_lower, tr_title
    from pipeline.common.wkb import multipolygon
    from sarjkarar.services.layers import provider
    f = Path(a.file) if a.file else raw_dir("seffaf") / f"{a.date}.geojson"
    if not f.exists():
        raise SystemExit(f"{f} not found: save the layer from {SITE} there (see the top of this script)")
    feats = [q for q in json.loads(f.read_text(encoding="utf-8"))["features"] if q.get("geometry")]
    prov = provider()
    with db.connect() as conn:
        ids = Districts(conn).ids_by_name()
        rows = []
        for q in feats:
            p = q["properties"]
            did = ids.get(tr_lower(p["ilce"]))
            if did is None:
                raise SystemExit(f"district {p['ilce']!r} of {p['mahalle']!r} is not in the district table")
            rows.append((did, tr_title(p["mahalle"]), int(p["toplam_nufus"] or 0), rings_of(q["geometry"])))
        rows.sort(key=lambda r: (r[0], tr_lower(r[1])))
        total = sum(r[2] for r in rows)
        validate.check_count("Şeffaf Ankara neighbourhoods", len(rows), *EXPECTED)
        validate.check_count("Şeffaf Ankara population", total, *EXPECTED_POP)
        run = runlog.start_run(conn, "seffaf", "seffaf", a.date, f"data/raw/seffaf/{f.name}", f"layer dated {LAYER_DATE} on the site")
        conn.execute("DELETE FROM neighbourhood WHERE src='seffaf'")
        for did, name, registered, rings in rows:
            est = round(people_in(prov, rings))
            # the reader takes registered_pop as the WorldPop estimate and label_off as the registered figure (see the seed)
            conn.execute("INSERT INTO neighbourhood (district_id, name, src, registered_pop, worldpop_sum, label_off, geom, source_run_id) "
                         "VALUES (%s,%s,'seffaf',%s,%s,%s,%s::geometry,%s)", (did, name, est, est, registered, multipolygon(rings), run))
        set_stats(conn, {d: {"smah": sum(r[0] == d for r in rows), "spop": sum(r[2] for r in rows if r[0] == d)} for d in ids.values()})
        set_meta(conn, counts={"mahalle_seffaf": len(rows), "population_seffaf": total}, seffaf_date=LAYER_DATE)
        runlog.finish_run(conn, run, len(rows), runlog.sha256_file(f))
        snapshot(conn, f"seffaf {a.date}")
    print(f"Şeffaf Ankara: {len(rows)} neighbourhoods in {len(ids)} districts, {total} registered people")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
