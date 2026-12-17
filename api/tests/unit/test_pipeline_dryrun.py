"""Fetch scripts: only --dry-run is exercised (no network; EPDK has a daily quota)."""
import importlib
import subprocess
import sys

import pytest

from tests.conftest import ROOT

SCRIPTS = ["fetch_epdk", "fetch_osm", "fetch_worldpop", "fetch_ocm", "fetch_seffaf", "build_slope"]


@pytest.mark.parametrize("name", SCRIPTS)
def test_dry_run(name):
    r = subprocess.run([sys.executable, "-m", f"pipeline.{name}", "--dry-run", "--date", "2026-12-04"],
                       cwd=ROOT, capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    assert '"dry_run": true' in r.stdout


def _mod(name):
    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))
    return importlib.import_module(f"pipeline.{name}")


def test_epdk_transform_merges_sites():
    m = _mod("fetch_epdk")
    recs = [{"adres": "Kızılay / ANKARA", "boylam": 32.85, "enlem": 39.92},
            {"adres": "Kızılay / ANKARA", "boylam": 32.8502, "enlem": 39.9201},
            {"adres": "Merkez / KONYA", "boylam": 32.49, "enlem": 37.87},
            {"adres": "Yanlış il / ESKİŞEHİR", "boylam": 32.7, "enlem": 39.9},
            {"adres": "bozuk", "boylam": None, "enlem": None}]
    keep, sites = m.transform(recs)
    assert len(keep) == 3 and len(sites) == 2
    assert keep[2]["_outside"] is True


def test_osm_classifiers_and_slope():
    o = _mod("fetch_osm")
    assert o.road_class({"highway": "trunk_link"}) == 3 and o.road_class({"highway": "residential"}) is None
    assert not o.access_ok({"access": "private"})
    assert o.poi_cat({"shop": "mall"}) == 1 and o.poi_cat({"shop": "bakery"}) == 3 and o.poi_cat({"amenity": "cafe"}) == 4
    assert o.poi_cat({"amenity": "bank"}) == 5 and o.poi_cat({}) is None
    assert o.mask_kind({"landuse": "cemetery"}) == 5 and o.mask_kind({}) is None
    import numpy as np
    s = _mod("build_slope")
    z = np.tile(np.arange(5) * 6.0, (5, 1))          # 6 m per 30 m = 20 %
    assert s.slope_pct(z, 30, 30).mean() == pytest.approx(20)
    assert len(s.tiles()) == 12
    assert _mod("fetch_ocm").has_dc({"Connections": [{"CurrentTypeID": 30}]})
