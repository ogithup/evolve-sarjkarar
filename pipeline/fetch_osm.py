"""OSM layers for Ankara from the Geofabrik dump (responsible use: no bulk Overpass).

    python -m pipeline.fetch_osm --date 2026-12-04 [--dry-run]

Needs: osmium-tool, pyosmium (or QuackOSM). Overpass only for small tests.
"""
from __future__ import annotations

import shutil
import subprocess

from pipeline.common.cli import Plan, parser, raw_dir, show

PBF = "https://download.geofabrik.de/europe/turkey-latest.osm.pbf"
ROAD_CLS = {"motorway": 3, "motorway_link": 3, "trunk": 3, "trunk_link": 3, "primary": 2, "primary_link": 2,
            "secondary": 1, "secondary_link": 1, "tertiary": 0, "tertiary_link": 0}
POI_CAT = {("shop", "mall"): 1, ("shop", "supermarket"): 2, ("amenity", "parking"): 6, ("amenity", "fuel"): 7,
           ("highway", "services"): 9}
MASK_KIND = {("natural", "water"): 1, ("waterway", "riverbank"): 1, ("leisure", "park"): 2, ("landuse", "forest"): 2,
             ("landuse", "grass"): 2, ("landuse", "military"): 5, ("aeroway", "aerodrome"): 5, ("landuse", "cemetery"): 5}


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


def plan(day: str) -> Plan:
    return Plan("osm", "osm", [
        f"download {PBF} (+ .md5, verify)", "osmium extract -p ankara.poly -> ankara.osm.pbf",
        "roads: class 3 motorway/trunk(+link), 2 primary, 1 secondary, 0 tertiary; access=no/private -> access_ok=false",
        "POI categories 1 mall, 2 supermarket, 3-5 other shop/amenity, 6 parking, 7 fuel, 8 other, 9 services",
        "masks 1 water, 2 park/forest/green, 5 military/aerodrome/cemetery",
        "power=substation counted once (closes the 227/261 gap); power lines; transit stops",
        "OSM chargers with no EPDK record within 150 m -> osm_only_charger", "validate, load, new data_snapshot"],
        urls=[PBF, PBF + ".md5"], raw=[f"data/raw/osm/{day}/turkey-latest.osm.pbf"],
        tables=["osm_road", "osm_poi", "osm_mask", "osm_substation", "osm_powerline", "osm_landuse", "osm_transit",
                "osm_only_charger", "district", "neighbourhood(osm)"], needs=["osmium-tool", "pyosmium"])


def main(argv=None) -> int:
    a = parser(__doc__).parse_args(argv)
    if a.dry_run:
        show(plan(a.date))
        return 0
    if not shutil.which("osmium"):
        raise SystemExit("osmium-tool is not installed (apt install osmium-tool)")
    d = raw_dir("osm") / a.date
    d.mkdir(exist_ok=True)
    pbf = d / "turkey-latest.osm.pbf"
    if not pbf.exists():
        subprocess.run(["curl", "-fL", "-o", str(pbf), PBF], check=True)
        subprocess.run(["curl", "-fL", "-o", str(pbf) + ".md5", PBF + ".md5"], check=True)
    poly = d.parents[2] / "config" / "ankara.poly"
    if not poly.exists():
        raise SystemExit(f"{poly} missing: export the Ankara province boundary as an osmium .poly file")
    out = d / "ankara.osm.pbf"
    subprocess.run(["osmium", "extract", "-p", str(poly), str(pbf), "-o", str(out), "--overwrite"], check=True)
    raise SystemExit("extract done; tag filtering + load is implemented in GP2 (Halilhan). Seed data stays in use.")


if __name__ == "__main__":
    raise SystemExit(main())
