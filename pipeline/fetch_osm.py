"""Candidate site polygons for Ankara from an OSM extract -> parking_site (ONB-17).

    python -m pipeline.fetch_osm --date 2026-12-04 [--dry-run] [--pbf FILE]

Reads a regional extract (no bulk Overpass). Any .osm.pbf that covers Ankara works, also Geofabrik's Turkey
file; the default is the smaller Central Anatolia extract. The other OSM layers still come from the seed.
"""
from __future__ import annotations

import subprocess
from collections import Counter
from pathlib import Path

from pipeline.common.cli import Plan, parser, raw_dir, show, snapshot

PBF = "https://download.openstreetmap.fr/extracts/europe/turkey/central_anatolia-latest.osm.pbf"
GEOFABRIK = "https://download.geofabrik.de/europe/turkey-latest.osm.pbf"
ROAD_CLS = {"motorway": 3, "motorway_link": 3, "trunk": 3, "trunk_link": 3, "primary": 2, "primary_link": 2,
            "secondary": 1, "secondary_link": 1, "tertiary": 0, "tertiary_link": 0}
POI_CAT = {("shop", "mall"): 1, ("shop", "supermarket"): 2, ("amenity", "parking"): 6, ("amenity", "fuel"): 7,
           ("highway", "services"): 9}
MASK_KIND = {("natural", "water"): 1, ("waterway", "riverbank"): 1, ("leisure", "park"): 2, ("landuse", "forest"): 2,
             ("landuse", "grass"): 2, ("landuse", "military"): 5, ("aeroway", "aerodrome"): 5, ("landuse", "cemetery"): 5}
# first match wins; buildings are limited to the ones customers drive to (the province has ~245,000 outlines)
SITE_KIND = {("amenity", "parking"): "parking", ("building", "parking"): "parking", ("amenity", "fuel"): "fuel",
             ("shop", "mall"): "mall", ("building", "mall"): "mall",
             ("landuse", "brownfield"): "parcel", ("landuse", "greenfield"): "parcel",
             ("building", "supermarket"): "building", ("building", "retail"): "building", ("building", "commercial"): "building"}
MIN_AREA_M2 = 100                         # room for a few parking bays
EXPECTED = (1500, 50000)


def road_class(tags: dict) -> int | None:
    return ROAD_CLS.get(tags.get("highway", ""))


def access_ok(tags: dict) -> bool:
    return tags.get("access") not in ("no", "private")


def poi_cat(tags: dict) -> int | None:
    for (k, v), c in POI_CAT.items():
        if tags.get(k) == v:
            return c
    if "shop" in tags:
        return 3
    if "amenity" in tags:
        return 4 if tags["amenity"] in ("restaurant", "cafe", "fast_food") else 5
    return None


def mask_kind(tags: dict) -> int | None:
    return next((c for (k, v), c in MASK_KIND.items() if tags.get(k) == v), None)


def site_kind(tags: dict) -> str | None:
    """parking, fuel, mall, parcel (vacant land) or building; None for anything else and for private access."""
    if not access_ok(tags):
        return None
    return next((c for (k, v), c in SITE_KIND.items() if tags.get(k) == v), None)


def plan(day: str) -> Plan:
    return Plan("osm", "osm", [
        f"read data/raw/osm/{day}.osm.pbf, or download {PBF}",
        "tag filter: " + ", ".join(f"{k}={v} -> {c}" for (k, v), c in SITE_KIND.items()) + "; access=no/private left out",
        f"outlines from closed ways and multipolygons, inside the district outlines, {MIN_AREA_M2} m2 and larger (EPSG:5255)",
        f"validate count in {EXPECTED}", "replace parking_site, new data_snapshot"],
        urls=[PBF, GEOFABRIK], raw=[f"data/raw/osm/{day}.osm.pbf"], tables=["parking_site"])


def polygon_of(area):
    """Valid shapely (multi)polygon in lon/lat, or None when the outline does not close."""
    from shapely import MultiPolygon, make_valid, union_all
    from shapely.geometry import LineString
    from shapely.ops import polygonize, unary_union

    def faces(lines):
        return union_all(list(polygonize(unary_union([LineString(p) for p in lines])))) if lines else MultiPolygon()

    g = make_valid(faces(area.outer).difference(faces(area.inner)))
    parts = [p for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon" and not p.is_empty]
    return MultiPolygon(parts) if parts else None


def main(argv=None) -> int:
    ap = parser(__doc__)
    ap.add_argument("--pbf", help="use this extract instead of data/raw/osm/<date>.osm.pbf")
    a = ap.parse_args(argv)
    if a.dry_run:
        show(plan(a.date))
        return 0
    import numpy as np
    import shapely
    from pyproj import Transformer

    from pipeline.common import crs, db, pbf, runlog, validate
    from pipeline.common.layers import Districts, set_meta
    f = Path(a.pbf) if a.pbf else raw_dir("osm") / f"{a.date}.osm.pbf"
    if not f.exists():
        subprocess.run(["curl", "-fL", "-o", str(f), PBF], check=True)
    to_m = Transformer.from_crs(crs.STORE_EPSG, crs.COMPUTE_EPSG, always_xy=True)
    found = pbf.areas(f, lambda t: site_kind(t) is not None)
    with db.connect() as conn:
        dist = Districts(conn)
        rows, small, broken = [], 0, 0
        for s in found:
            lon, lat = s.outer[0][0]
            if not validate.in_box(lon, lat):
                continue
            g = polygon_of(s)
            if g is None:
                broken += 1
                continue
            c = g.representative_point()
            if dist.find(c.x, c.y) is None:
                continue
            m2 = shapely.transform(g, lambda q: np.column_stack(to_m.transform(q[:, 0], q[:, 1]))).area
            if m2 < MIN_AREA_M2:
                small += 1
                continue
            rows.append((site_kind(s.tags), s.tags.get("name"), m2, shapely.to_wkb(shapely.set_srid(g, crs.STORE_EPSG), hex=True, include_srid=True)))
        validate.check_count("candidate polygons", len(rows), *EXPECTED)
        run = runlog.start_run(conn, "osm", "osm", a.date, f"data/raw/osm/{f.name}", "parking_site only")
        conn.execute("DELETE FROM parking_site")
        with conn.cursor() as cur:
            cur.executemany("INSERT INTO parking_site (kind, name, area_m2, geom, source, source_run_id) VALUES (%s,%s,%s,%s::geometry,%s,%s)",
                            [(*r, f"OpenStreetMap, {a.date}", run) for r in rows])
        kinds = dict(Counter(r[0] for r in rows).most_common())
        set_meta(conn, dates={"parking_sites": a.date}, counts={"parking_sites": len(rows)})
        runlog.finish_run(conn, run, len(rows), runlog.sha256_file(f))
        snapshot(conn, f"osm parking_site {a.date}")
    print(f"OSM {a.date}: {len(rows)} polygons {kinds}; left out: {small} under {MIN_AREA_M2} m2, {broken} open outlines")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
