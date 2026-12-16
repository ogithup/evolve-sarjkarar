"""Slope mask from Copernicus DEM GLO-30 (30 m) -> raster_grid 'slope'; replaces the ~140x185 m seed mask.

    python -m pipeline.build_slope --date 2026-12-16 [--dry-run]

Twelve 1-degree tiles of the public AWS bucket copernicus-dem-30m cover the province. The slope is computed on
the pixels of the tiles with their true width and height in metres, so no pixel is moved by a reprojection.
GLO-30 is a surface model: roofs and trees are in it, and a single roof edge looks like a steep hill. The heights
are therefore averaged over 3x3 pixels before the slope is taken. Steep = more than 15 %.
"""
from __future__ import annotations

import json

import numpy as np

from pipeline.common.cli import Plan, http_get, parser, raw_dir, show, snapshot

BUCKET = "https://copernicus-dem-30m.s3.amazonaws.com"
LIMIT_PCT = 15.0
BOX = (30.81, 38.65, 33.90, 40.78)        # province with a small margin
SHARE = (15.0, 50.0)                      # steep part of the box in percent
ROWS = 600                                # rows per block, keeps the memory small
M_PER_DEG_LAT, M_PER_DEG_LON = 110574.0, 111320.0


def names() -> list[str]:
    return [f"Copernicus_DSM_COG_10_N{lat:02d}_00_E{lon:03d}_00_DEM" for lat in (38, 39, 40) for lon in (30, 31, 32, 33)]


def tiles() -> list[str]:
    return [f"{BUCKET}/{n}/{n}.tif" for n in names()]


def slope_pct(z, dx, dy: float):
    """Slope in percent; dx may differ per row (a degree of longitude gets shorter to the north)."""
    gy, gx = np.gradient(np.asarray(z, np.float64))
    return 100.0 * np.hypot(gx / np.reshape(dx, (-1, 1)), gy / dy)


def mean3(z):
    """Mean of each pixel and its eight neighbours."""
    p = np.pad(np.asarray(z, np.float64), 1, mode="edge")
    rows = p[:-2] + p[1:-1] + p[2:]
    return (rows[:, :-2] + rows[:, 1:-1] + rows[:, 2:]) / 9


def steep_mask(z, lat_top: float, sx: float, sy: float, limit: float = LIMIT_PCT):
    """1 where the smoothed slope is above the limit, worked through in blocks with a margin of two rows."""
    out = np.zeros(z.shape, np.uint8)
    for a in range(0, len(z), ROWS):
        lo, hi = max(0, a - 2), min(len(z), a + ROWS + 2)
        lat = lat_top - (np.arange(lo, hi) + 0.5) * sy
        s = slope_pct(mean3(z[lo:hi]), sx * M_PER_DEG_LON * np.cos(np.radians(lat)), sy * M_PER_DEG_LAT)
        out[a:a + ROWS] = s[a - lo:a - lo + ROWS] > limit
    return out


def mosaic(files):
    """(heights of BOX, lon of the left edge, lat of the top edge, pixel width, pixel height)."""
    from pipeline.common import tif
    z = None
    for f in files:
        t, x, y, sx, sy = tif.read(f)
        if z is None:
            x0, y0 = x + np.floor((BOX[0] - x) / sx) * sx, y - np.floor((y - BOX[3]) / sy) * sy
            z = np.full((int(np.ceil((y0 - BOX[1]) / sy)), int(np.ceil((BOX[2] - x0) / sx))), np.nan, np.float32)
        r, c = round((y0 - y) / sy), round((x - x0) / sx)
        ra, rb, ca, cb = max(r, 0), min(r + t.shape[0], z.shape[0]), max(c, 0), min(c + t.shape[1], z.shape[1])
        if ra < rb and ca < cb:
            z[ra:rb, ca:cb] = t[ra - r:rb - r, ca - c:cb - c]
    if np.isnan(z).any():
        raise SystemExit("the tiles do not cover the province")
    return z, float(x0), float(y0), sx, sy


def plan(day: str) -> Plan:
    return Plan("dem", "copernicus", [
        "download 12 GLO-30 tiles (about 460 MB) unless they are in data/raw/dem",
        "mean height of 3x3 pixels, then slope % with numpy.gradient on the true pixel size in metres",
        f"steep = slope > {LIMIT_PCT} %; check: steep part of the box in {SHARE} %",
        "replace raster_grid 'slope' (one bit per pixel), new data_snapshot"],
        urls=tiles(), raw=["data/raw/dem/*.tif"], tables=["raster_grid"])


def main(argv=None) -> int:
    a = parser(__doc__).parse_args(argv)
    if a.dry_run:
        show(plan(a.date))
        return 0
    from pipeline.common import db, runlog
    from pipeline.common.layers import set_meta
    files = []
    for name, url in zip(names(), tiles()):
        f = raw_dir("dem") / f"{name}.tif"
        if not f.exists():
            f.write_bytes(http_get(url, timeout=900))
        files.append(f)
    z, x0, y0, sx, sy = mosaic(files)
    steep = steep_mask(z, y0, sx, sy)
    share = 100.0 * steep.mean()
    if not SHARE[0] <= share <= SHARE[1]:
        raise SystemExit(f"{share:.1f} % of the box is steep, expected {SHARE}; refusing to load")
    meta = {"x0": x0, "y0": y0, "sx": sx, "sy": sy, "nc": steep.shape[1], "nr": steep.shape[0], "limit_percent": LIMIT_PCT,
            "share_percent": round(share, 1), "source": "GLO-30"}
    with db.connect() as conn:
        run = runlog.start_run(conn, "dem", "copernicus", a.date, "data/raw/dem/", f"{len(files)} GLO-30 tiles, heights averaged over 3x3 pixels")
        conn.execute("INSERT INTO raster_grid (name, meta, data, source_run_id) VALUES ('slope', %s, %s, %s) ON CONFLICT (name) DO UPDATE "
                     "SET meta = EXCLUDED.meta, data = EXCLUDED.data, source_run_id = EXCLUDED.source_run_id",
                     (json.dumps(meta), np.packbits(steep).tobytes(), run))
        set_meta(conn, slope_source="Copernicus DEM GLO-30")
        runlog.finish_run(conn, run, int(steep.sum()))
        snapshot(conn, f"slope {a.date}")
    print(f"slope: {steep.shape[1]} x {steep.shape[0]} pixels of 30 m, {share:.1f} % steeper than {LIMIT_PCT:g} %")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
