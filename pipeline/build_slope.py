"""Slope mask from Copernicus DEM GLO-30 (30 m) -> slope_mask; replaces the ~140x185 m seed mask.

    python -m pipeline.build_slope --date 2026-12-04 [--dry-run]

Tiles N39-N40 x E031-E033 from the public AWS bucket copernicus-dem-30m, reprojected to EPSG:5255,
slope % = 100 * |grad z| (numpy.gradient), steep = slope > 15 %. ONB-09: plan_pick.slope_ok is checked
on this 30 m raster at every proposed and locked point, not only at the cell centre.
"""
from __future__ import annotations

from pipeline.common.cli import Plan, parser, show

BUCKET = "https://copernicus-dem-30m.s3.amazonaws.com"
LIMIT_PCT = 15.0


def tiles() -> list[str]:
    out = []
    for lat in (39, 40):
        for lon in (31, 32, 33):
            n = f"Copernicus_DSM_COG_10_N{lat:02d}_00_E{lon:03d}_00_DEM"
            out.append(f"{BUCKET}/{n}/{n}.tif")
    return out


def slope_pct(z, dx: float, dy: float):
    import numpy as np
    gy, gx = np.gradient(z.astype("float64"), dy, dx)
    return 100.0 * np.hypot(gx, gy)


def plan(day: str) -> Plan:
    return Plan("dem", "copernicus", [
        "download 6 GLO-30 tiles", "mosaic + reproject to EPSG:5255 at 30 m (rasterio)",
        f"slope % with numpy.gradient; steep = slope > {LIMIT_PCT} %", "check: share > 15 % in the province ~ 34 %",
        "write raster_grid 'slope' (packbits) + slope_mask"], urls=tiles(), raw=[f"data/raw/dem/{day}/"],
        tables=["slope_mask", "raster_grid"], needs=["rasterio"])


def main(argv=None) -> int:
    a = parser(__doc__).parse_args(argv)
    if a.dry_run:
        show(plan(a.date))
        return 0
    try:
        import rasterio  # noqa: F401
    except ImportError:
        raise SystemExit("rasterio is not installed (pip install rasterio)")
    raise SystemExit("mosaic/reproject is GP2 work; the seed slope mask stays in use")


if __name__ == "__main__":
    raise SystemExit(main())
