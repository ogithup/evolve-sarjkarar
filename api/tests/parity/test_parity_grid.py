"""Section 9.1 step 2: our own grid from the decoded ANK_DATA, compared with the demo fixtures (tolerance)."""
import functools

import numpy as np
import pytest

from sarjkarar.core.grid import build_grid
from sarjkarar.core.plan import make_plan, sim_xy
from sarjkarar.core.robust import xy_of
from sarjkarar.core.score import score
from tests.conftest import REFERENCE, has_reference, load_fixture

pytestmark = [pytest.mark.reference,
              pytest.mark.skipif(not has_reference(), reason="reference/demo-v10.html not present (gitignored)")]


@functools.lru_cache(maxsize=1)
def provider():
    from sarjkarar.data.ankdata import decode, load_ank_data
    from sarjkarar.data.provider_ank import AnkProvider
    return AnkProvider(decode(load_ank_data(str(REFERENCE))))


def grid_for(f, frame):
    from sarjkarar.services.window import build_window
    win, _ = build_window(provider(), f["district_index"], f["center"][0], f["center"][1], frame, 6.4, 5.2, "seffaf", ())
    return build_grid(win, f["cell_m"])


@pytest.mark.parametrize("name", ["cankaya_w1_100m.json", "cankaya_w1_250m.json", "kecioren_w1_100m.json"])
def test_demo_local_frame_matches_demo(name):
    f = load_fixture(name)
    g = grid_for(f, "demo_local")
    assert g.n_in == f["nIn"] and g.n_el == f["nEl"]
    assert np.array_equal(g.inside, np.array(f["inside"], np.uint8))
    assert np.array_equal(g.mask, np.array(f["mask"], np.uint8))
    assert np.abs(g.crit - np.array(f["crit"], np.float32)).max() < 1e-5
    w = np.array(f["weights"])
    p = make_plan(g, score(g.crit, w, g.el), 10, 1.0, 0.6)
    assert p.picks == f["plan"]["picks"]
    assert p.coverage == pytest.approx(f["plan"]["coverage"], abs=1e-4)


def test_epsg5255_frame_close_to_demo():
    f = load_fixture("cankaya_w1_100m.json")
    g = grid_for(f, "epsg5255")
    assert abs(g.n_in - 3202) <= 0.01 * 3202 and abs(g.n_el - 2018) <= 0.02 * 2018
    w = np.array(f["weights"])
    p = make_plan(g, score(g.crit, w, g.el), 10, 1.0, 0.6)
    ref = np.column_stack([(np.array(f["plan"]["picks"]) % 64 + 0.5) * 0.1, (np.array(f["plan"]["picks"]) // 64 + 0.5) * 0.1])
    assert sim_xy(ref, xy_of(g, p.picks), 0.35) >= 0.7
    assert p.coverage == pytest.approx(0.4378, abs=0.02)
