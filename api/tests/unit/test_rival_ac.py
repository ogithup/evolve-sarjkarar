"""ONB-08: AC rivals in the 'rakip' question. Share 0 must reproduce the demo exactly."""
import dataclasses

import numpy as np

from sarjkarar.core.grid import build_base, build_grid
from sarjkarar.core.params import CoreParams
from tests.conftest import synthetic_window


def test_share_zero_is_the_demo_and_share_changes_only_rakip():
    w = synthetic_window()
    p0 = CoreParams()
    b = build_base(w, 100, p0)
    g0 = build_grid(w, 100, base=b, p=p0)
    g3 = build_grid(w, 100, base=b, p=dataclasses.replace(p0, rival_ac_share=0.3))
    assert np.array_equal(g0.crit[[0, 1, 2, 3, 4, 6]], g3.crit[[0, 1, 2, 3, 4, 6]])
    assert not np.array_equal(g0.crit[5], g3.crit[5])
    # a cell right next to the AC site is worth less to a new DC site once AC rivals count
    i = g0.at(1.5, 1.8)
    assert g3.crit[5][i] < g0.crit[5][i]


def test_no_ac_sites_means_no_change():
    w = synthetic_window()
    w.ac_pub = np.zeros((0, 2))
    p0 = CoreParams()
    b = build_base(w, 100, p0)
    g0 = build_grid(w, 100, base=b, p=p0)
    g3 = build_grid(w, 100, base=b, p=dataclasses.replace(p0, rival_ac_share=0.3))
    assert np.array_equal(g0.crit[5], g3.crit[5])


def test_config_reaches_the_core():
    from sarjkarar.settings import core_params
    assert core_params().rival_ac_share == 0.0
    assert core_params({"rival_ac_share": 0.3}).rival_ac_share == 0.3
