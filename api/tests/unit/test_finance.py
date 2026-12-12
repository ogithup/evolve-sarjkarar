"""Money panel: nothing is invented, missing inputs stay None."""
import pytest

from sarjkarar.core import finance
from sarjkarar.core.finance import FinanceInputs, evaluate, irr, npv

FULL = dict(capex_per_kw_tl=10_000, grid_connection_tl=200_000, land_tl_per_m2=1_000, site_area_m2=100,
            tariff_tl_per_kwh=10.0, energy_cost_tl_per_kwh=6.0, opex_share_of_capex=0.05,
            sessions_per_day=20, kwh_per_session=30, years=10, discount_rate=0.1)


def test_nothing_known_is_all_none():
    out = evaluate(FinanceInputs(), 120)
    assert out["status"] == "veri aranıyor"
    for k in ("capex_tl", "annual_kwh", "revenue_tl", "net_year_tl", "payback_years", "npv_tl", "irr"):
        assert out[k] is None
    assert out["missing"]["capex"] == ["capex_per_kw_tl", "grid_connection_tl"]


def test_full_inputs_hand_computed():
    out = evaluate(FinanceInputs(**FULL), 120)
    capex = 10_000 * 120 + 200_000 + 1_000 * 100          # 1 500 000
    kwh = 20 * 30 * 365                                    # 219 000
    net = kwh * 10 - kwh * 6 - 0.05 * capex                # 876 000 - 75 000
    assert out["land_included"] and out["capex_tl"] == capex and out["annual_kwh"] == kwh
    assert out["net_year_tl"] == pytest.approx(net)
    assert out["payback_years"] == pytest.approx(capex / net)
    flows = [-capex] + [net] * 10
    assert out["npv_tl"] == pytest.approx(npv(0.1, flows))
    assert npv(out["irr"], flows) == pytest.approx(0, abs=1e-3)
    assert out["status"] == "tam" and out["missing"] == {}


def test_land_is_optional_and_flagged():
    d = {**FULL, "land_tl_per_m2": None}
    out = evaluate(FinanceInputs.from_dict(d), 120)
    assert not out["land_included"] and out["capex_tl"] == 10_000 * 120 + 200_000


def test_partial_status_and_missing_npv():
    d = {**FULL, "discount_rate": None}
    out = evaluate(FinanceInputs.from_dict(d), 120)
    assert out["npv_tl"] is None and out["irr"] is not None and out["missing"]["npv"] == ["discount_rate"]
    assert out["status"] == "kısmi"
    d = {k: FULL[k] for k in ("capex_per_kw_tl", "grid_connection_tl")}
    out = evaluate(FinanceInputs(**d), 60)
    assert out["capex_tl"] == 800_000 and out["status"] == "kısmi" and out["net_year_tl"] is None


def test_loss_making_site_has_no_payback():
    d = {**FULL, "tariff_tl_per_kwh": 6.0}
    out = evaluate(FinanceInputs.from_dict(d), 120)
    assert out["net_year_tl"] < 0 and out["payback_years"] is None and "geri ödemiyor" in out["note"]
    assert out["irr"] is None


def test_irr_edge_cases():
    assert irr([100, 50, 50]) is None                       # no sign change
    assert irr([-100, 110]) == pytest.approx(0.10, abs=1e-5)
    assert finance.FinanceInputs.from_dict({"years": None, "bogus": 1}).years == 10
