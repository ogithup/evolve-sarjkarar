"""WorldPop 2023 constrained 100 m population for Türkiye -> pop_raster (Ankara box).

    python -m pipeline.fetch_worldpop --date 2026-12-04 [--dry-run]
"""
from __future__ import annotations

import shutil
import subprocess

from pipeline.common.cli import Plan, parser, raw_dir, show

PAGE = "https://hub.worldpop.org/geodata/summary?id=75773"
FILE = "tur_pop_2023_CN_100m_R2025A_v1.tif"
EXPECTED_ANKARA_SUM = 5.91e6


def plan(day: str) -> Plan:
    return Plan("worldpop", "worldpop", [
        f"download {FILE} (~77 MB) from the link on {PAGE}", "gdal_translate -projwin to the Ankara box",
        f"raster2pgsql -s 4326 -t 256x256 -> pop_raster; check Ankara sum ~ {EXPECTED_ANKARA_SUM:,.0f} (+-5%)",
        "also write raster_grid 'pop' (float32, no quantisation)", "new data_snapshot"],
        urls=[PAGE], raw=[f"data/raw/worldpop/{FILE}"], tables=["pop_raster", "raster_grid"],
        needs=["gdal (gdal_translate)", "raster2pgsql", "WORLDPOP_URL env (direct file link from the page)"])


def main(argv=None) -> int:
    a = parser(__doc__).parse_args(argv)
    if a.dry_run:
        show(plan(a.date))
        return 0
    import os
    url = os.environ.get("WORLDPOP_URL")
    if not url:
        raise SystemExit(f"set WORLDPOP_URL to the direct GeoTIFF link from {PAGE}")
    for tool in ("gdal_translate", "raster2pgsql"):
        if not shutil.which(tool):
            raise SystemExit(f"{tool} is not installed")
    f = raw_dir("worldpop") / FILE
    if not f.exists():
        subprocess.run(["curl", "-fL", "-o", str(f), url], check=True)
    clip = f.with_name("ankara_pop.tif")
    subprocess.run(["gdal_translate", "-projwin", "30.83", "40.76", "33.88", "38.67", str(f), str(clip)], check=True)
    print(f"clipped to {clip}; load with: raster2pgsql -s 4326 -t 256x256 -I {clip} pop_raster | psql $DATABASE_URL")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
