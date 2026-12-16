"""Reader for the tiled GeoTIFF files of the Copernicus DEM (deflate, float32), numpy only."""
from __future__ import annotations

import struct
import zlib
from pathlib import Path

import numpy as np

SIZE = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 12: 8}
FORMAT = {1: "B", 3: "H", 4: "I", 12: "d"}


def read(path: str | Path) -> tuple[np.ndarray, float, float, float, float]:
    """(heights, lon of the left edge, lat of the top edge, pixel width, pixel height) of the full-resolution image."""
    b = Path(path).read_bytes()
    if b[:4] != b"II*\0":
        raise ValueError(f"{path}: not a little-endian TIFF")
    at, = struct.unpack_from("<I", b, 4)
    tag = {}
    for k in range(struct.unpack_from("<H", b, at)[0]):
        t, typ, n = struct.unpack_from("<HHI", b, at + 2 + 12 * k)
        pos = at + 10 + 12 * k
        if SIZE.get(typ, 1) * n > 4:
            pos, = struct.unpack_from("<I", b, pos)
        if typ in FORMAT:
            tag[t] = struct.unpack_from(f"<{n}{FORMAT[typ]}", b, pos)
    w, h, tw, th = tag[256][0], tag[257][0], tag[322][0], tag[323][0]
    predictor = tag.get(317, (1,))[0]
    if tag[258][0] != 32 or tag[259][0] not in (8, 32946) or predictor not in (1, 3):
        raise ValueError(f"{path}: only deflate-compressed float32 tiles are supported")
    across = -(-w // tw)
    z = np.zeros((-(-h // th) * th, across * tw), np.float32)
    for i, (off, n) in enumerate(zip(tag[324], tag[325])):
        raw = np.frombuffer(zlib.decompress(b[off:off + n]), np.uint8)
        if predictor == 3:             # byte planes, high byte first, each row stored as differences
            rows = np.cumsum(raw.reshape(th, tw * 4), axis=1, dtype=np.uint8).reshape(th, 4, tw)
            tile = np.ascontiguousarray(rows.transpose(0, 2, 1)).view(">f4")[..., 0]
        else:
            tile = raw.view("<f4").reshape(th, tw)
        y, x = i // across * th, i % across * tw
        z[y:y + th, x:x + tw] = tile
    (sx, sy, _), tie, keys = tag[33550], tag[33922], tag[34735]
    half = 0.5 if any(keys[i] == 1025 and keys[i + 3] == 2 for i in range(4, len(keys), 4)) else 0.0    # tie point = pixel centre
    return z[:h, :w], tie[3] - (tie[0] + half) * sx, tie[4] + (tie[1] + half) * sy, sx, sy
