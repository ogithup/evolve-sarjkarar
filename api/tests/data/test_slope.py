import struct
import zlib

import numpy as np
import pytest
from pipeline import build_slope as B
from pipeline.common import tif

from tests.data.conftest import loaded


def test_plane_has_one_slope():
    """A plane that rises 20 m per 100 m to the east is steep, one with 10 m is not; blocks leave no seam."""
    sx = sy = 1 / 3600
    lat = 40.0 - (np.arange(1300) + 0.5) * sy
    east = np.arange(40) * (sx * B.M_PER_DEG_LON * np.cos(np.radians(lat)))[:, None]
    assert B.steep_mask(0.20 * east, 40.0, sx, sy)[:, 1:-1].all()
    assert not B.steep_mask(0.10 * east, 40.0, sx, sy).any()


def test_single_roof_is_smoothed_away():
    z = np.zeros((20, 20))
    z[10, 10] = 12.0
    assert B.slope_pct(z, 24.0, 31.0).max() > 15
    assert not B.steep_mask(z, 40.0, 1 / 3600, 1 / 3600).any()


def test_tile_reader(tmp_path):
    """One float32 tile with predictor 3 and a tie point at the pixel centre, as in the Copernicus files."""
    z = np.arange(16, dtype=np.float32).reshape(4, 4) * 1.5 + 900
    planes = z.astype(">f4").view(np.uint8).reshape(4, 4, 4).transpose(0, 2, 1).reshape(4, 16)
    raw = zlib.compress(np.diff(planes, axis=1, prepend=np.uint8(0)).astype(np.uint8).tobytes())
    tags = [(256, 3, (4,)), (257, 3, (4,)), (258, 3, (32,)), (259, 3, (8,)), (317, 3, (3,)), (322, 3, (4,)), (323, 3, (4,)),
            (324, 4, None), (325, 4, (len(raw),)), (33550, 12, (0.5, 0.25, 0.0)), (33922, 12, (0.0, 0.0, 0.0, 32.0, 40.0, 0.0)),
            (34735, 3, (1, 1, 0, 1, 1025, 0, 1, 2))]
    extra = 8 + 2 + 12 * len(tags) + 4
    body, ifd = b"", b""
    for t, typ, v in tags:
        v = v or (extra + sum(len(struct.pack(f"<{len(x)}{tif.FORMAT[y]}", *x)) for _, y, x in tags if x and len(x) * tif.SIZE[y] > 4),)
        data = struct.pack(f"<{len(v)}{tif.FORMAT[typ]}", *v)
        if len(data) > 4:
            ifd += struct.pack("<HHII", t, typ, len(v), extra + len(body))
            body += data
        else:
            ifd += struct.pack("<HHI", t, typ, len(v)) + data.ljust(4, b"\0")
    f = tmp_path / "t.tif"
    f.write_bytes(b"II*\0" + struct.pack("<IH", 8, len(tags)) + ifd + b"\0" * 4 + body + raw)
    got, x0, y0, sx, sy = tif.read(f)
    assert np.array_equal(got, z) and (x0, y0, sx, sy) == (31.75, 40.125, 0.5, 0.25)


@pytest.mark.db
def test_loaded_slope(conn, client):
    if not loaded(conn, "dem"):
        pytest.skip("30 m slope not loaded (python -m pipeline.build_slope)")
    from sarjkarar.services.layers import provider
    m = conn.execute("SELECT meta FROM raster_grid WHERE name='slope'").fetchone()[0]
    assert m["sx"] == pytest.approx(1 / 3600) and m["nc"] * m["nr"] == len(provider().a.slope["bits"])
