import struct
import zlib

import numpy as np
import pytest
from pipeline import fetch_osm as F
from pipeline.common import pbf

from tests.data.conftest import loaded


def vi(n):
    out = b""
    while True:
        n, b = n >> 7, n & 127
        if not n:
            return out + bytes([b])
        out += bytes([b | 128])


ln = lambda f, b: vi(f << 3 | 2) + vi(len(b)) + b
zz = lambda n: vi(n << 1 if n >= 0 else (-n << 1) - 1)
packed = lambda v: b"".join(zz(b - a) for a, b in zip([0, *v], v))


def write_pbf(path, nodes, ways, rels):
    """Tiny .osm.pbf: nodes {id: (lon, lat)}, ways [(id, refs, tags)], rels [(id, [(way, role)], tags)]."""
    st = [b""]

    def s(x):
        x = x.encode()
        if x not in st:
            st.append(x)
        return st.index(x)

    tags = lambda t: ln(2, b"".join(vi(s(k)) for k in t)) + ln(3, b"".join(vi(s(v)) for v in t.values()))
    ids = sorted(nodes)
    dense = ln(1, packed(ids)) + ln(8, packed([round(nodes[i][1] * 1e7) for i in ids])) + ln(9, packed([round(nodes[i][0] * 1e7) for i in ids]))
    grp = [ln(2, dense)]
    grp.append(b"".join(ln(3, vi(1 << 3) + vi(i) + tags(t) + ln(8, packed(r))) for i, r, t in ways))
    grp.append(b"".join(ln(4, vi(1 << 3) + vi(i) + tags(t) + ln(8, b"".join(vi(s(q)) for _, q in m)) + ln(9, packed([w for w, _ in m]))
                           + ln(10, b"".join(vi(1) for _ in m))) for i, m, t in rels))
    block = ln(1, b"".join(ln(1, x) for x in st)) + b"".join(ln(2, g) for g in grp)
    blob = ln(3, zlib.compress(block))
    head = ln(1, b"OSMData") + vi(3 << 3) + vi(len(blob))
    path.write_bytes(struct.pack(">I", len(head)) + head + blob)


def square(x, y, d):
    return [(x, y), (x + d, y), (x + d, y + d), (x, y + d)]


@pytest.fixture
def extract(tmp_path):
    pts = square(32.80, 39.90, 0.01) + square(32.803, 39.903, 0.002) + square(32.85, 39.90, 0.001)
    nodes = {i + 1: p for i, p in enumerate(pts)}
    ways = [(10, [1, 2, 3], {}), (11, [3, 4, 1], {}), (12, [5, 6, 7, 8, 5], {}),
            (13, [9, 10, 11, 12, 9], {"amenity": "parking", "name": "Örnek Otopark"}),
            (14, [9, 10, 11, 12, 9], {"amenity": "parking", "access": "private"}),
            (15, [9, 10, 11, 99, 9], {"amenity": "fuel"})]                       # node 99 is not in the file
    rels = [(20, [(10, "outer"), (11, "outer"), (12, "inner")], {"type": "multipolygon", "shop": "mall"})]
    f = tmp_path / "a.osm.pbf"
    write_pbf(f, nodes, ways, rels)
    return f


def test_reader_keeps_tagged_complete_areas(extract):
    got = {a.osm_id: a for a in pbf.areas(extract, lambda t: F.site_kind(t) is not None)}
    assert set(got) == {"w13", "r20"}
    assert got["w13"].tags["name"] == "Örnek Otopark"
    assert np.allclose(got["w13"].outer[0][:2], [(32.85, 39.90), (32.851, 39.90)])
    g = F.polygon_of(got["r20"])
    assert g.is_valid and g.area == pytest.approx(0.01 ** 2 - 0.002 ** 2)        # the inner ring is a hole


def test_site_kinds():
    assert F.site_kind({"building": "parking"}) == "parking" and F.site_kind({"landuse": "greenfield"}) == "parcel"
    assert F.site_kind({"building": "yes"}) is None and F.site_kind({"amenity": "fuel", "access": "no"}) is None


@pytest.mark.db
def test_loaded_polygons(conn, client):
    if not loaded(conn, "osm"):
        pytest.skip("OSM polygons not loaded (python -m pipeline.fetch_osm)")
    q = lambda sql: conn.execute(sql).fetchone()[0]
    assert q("SELECT count(*) FROM parking_site") >= F.EXPECTED[0]
    assert q("SELECT count(*) FROM parking_site WHERE NOT ST_IsValid(geom) OR area_m2 < 100 OR source IS NULL") == 0
