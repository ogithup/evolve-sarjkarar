"""#70: Az / Orta / Çok -> weights."""
import numpy as np
import pytest

from sarjkarar.core.geom import cell_index, cell_name
from sarjkarar.core.levels import levels_of, norm_level, weights_from_levels
from sarjkarar.core.params import CRITERIA

MOCKUP = {"trafik": "cok", "nufus": "cok", "market": "orta", "anayol": "orta", "rakip": "orta", "arsa": "az", "elektrik": "az"}


def test_all_orta_gives_equal_weights():
    w = weights_from_levels({k: "orta" for k in CRITERIA})
    assert np.allclose(w, 1 / 7)
    assert np.allclose(weights_from_levels({}), 1 / 7)        # missing = Orta


def test_mockup_percentages_and_sum():
    w = dict(zip(CRITERIA, weights_from_levels(MOCKUP)))
    assert sum(w.values()) == pytest.approx(1.0)
    assert round(w["trafik"] * 100) == 21 and round(w["nufus"] * 100) == 21
    assert round(w["market"] * 100) == 14 and round(w["rakip"] * 100) == 14
    assert round(w["arsa"] * 100) == 7 and round(w["elektrik"] * 100) == 7
    assert w["trafik"] == pytest.approx(3 / 14)


def test_spellings():
    assert norm_level("Çok") == norm_level("çok") == norm_level(" COK ") == "cok"
    assert levels_of({"trafik": "Çok"})["trafik"] == "cok" and levels_of({})["arsa"] == "orta"


@pytest.mark.parametrize("bad", [{"trafik": "biraz"}, {"trafik": ""}, {"yok": "az"}])
def test_unknown_level_or_criterion_is_an_error(bad):
    with pytest.raises(ValueError):
        weights_from_levels(bad)


def test_cell_index_is_the_inverse_of_cell_name():
    for nx, ny in ((64, 52), (700, 3)):
        for i in range(0, nx * ny, 13):
            assert cell_index(cell_name(i, nx), nx, ny) == i
    assert cell_index("ay-14", 64, 52) == cell_index("AY-14", 64, 52)
    assert cell_index("17", 64, 52) == 17
    for bad in ("ZZZ-01", "A-99", "A1", "Ç-01", "-", "99999"):
        assert cell_index(bad, 64, 52) == -1
