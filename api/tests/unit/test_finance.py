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


# --- live money panel (24 Dec proposal) ---
ORTA = dict(capex_per_kw_tl=16_700, grid_connection_tl=600_000, tariff_tl_per_kwh=12.4, energy_cost_tl_per_kwh=6.1,
            kwh_per_session=29, opex_share_of_capex=0.10, discount_rate=0.10, site_area_m2=50)


def test_rent_is_a_yearly_cost_and_needs_the_area():
    no_rent = evaluate(FinanceInputs(**ORTA, sessions_per_day=8.44), 120)
    rent = evaluate(FinanceInputs(**ORTA, sessions_per_day=8.44, rent_tl_per_m2_year=923), 120)
    assert rent["rent_year_tl"] == pytest.approx(46_150)
    assert no_rent["net_year_tl"] - rent["net_year_tl"] == pytest.approx(46_150)
    # the PDF's Öneri 4 (2 × 3.7 × 0.95 × 1.20 sessions): payback 10.2 years
    assert rent["payback_years"] == pytest.approx(10.2, abs=0.1)
    no_area = evaluate(FinanceInputs(**{**ORTA, "site_area_m2": None}, sessions_per_day=8.44, rent_tl_per_m2_year=923), 120)
    assert no_area["net_year_tl"] is None and "site_area_m2" in no_area["missing"]["net_year"]


def test_demand_is_clamped_and_multiplies():
    d = finance.demand(0.95, 1.0, 178.11, 127.8, 2, 3.7)
    assert d["k_cell"] == pytest.approx(0.95) and d["k_ses"] == 1.2
    assert d["sessions_per_day"] == pytest.approx(2 * 3.7 * 0.95 * 1.2)
    assert finance.demand(5.0, 1.0, 50, 127.8, 2, 3.7)["k_cell"] == 1.5
    assert finance.demand(0.1, 1.0, 50, 127.8, 2, 3.7)["k_ses"] == 0.8
    unknown = finance.demand(1.0, 1.0, None, 127.8, 2, 3.7)
    assert unknown["k_ses"] == 1.0 and unknown["ses_known"] is False
    assert finance.demand(1.0, 0.0, None, None, 2, 3.7)["k_cell"] == 1.0


def test_top_driver_names_the_input_that_moves_payback_most():
    inp = FinanceInputs(**ORTA, sessions_per_day=8.44, rent_tl_per_m2_year=923)
    top = finance.top_driver(inp, 120)
    assert top["input"] == "tariff_tl_per_kwh"          # thin margin: −20 % sale price almost never pays back
    assert finance.top_driver(FinanceInputs(), 120) is None


def test_panel_example_ac_22_pays_back_in_5_3_years():
    """The worked example of the Gerekçe money panel: typed values only, rent and area given, no scenario."""
    from sarjkarar.core.finance import FinanceInputs, evaluate
    inp = FinanceInputs(capex_per_kw_tl=16700, grid_connection_tl=300000, tariff_tl_per_kwh=12.4, energy_cost_tl_per_kwh=6.1,
                        sessions_per_day=5, kwh_per_session=18.3, opex_share_of_capex=0.1, rent_tl_per_m2_year=900,
                        site_area_m2=20, discount_rate=0.1)
    r = evaluate(inp, 22)
    assert round(r["payback_years"], 1) == 5.3 and r["missing"] == {}


# --- thresholds: the value of one input at which payback reaches 12 / 9 years, the others fixed ---

TH = dict(capex_per_kw_tl=16700, grid_connection_tl=600000, tariff_tl_per_kwh=12.4, energy_cost_tl_per_kwh=6.1,
          sessions_per_day=9.5, kwh_per_session=29, opex_share_of_capex=0.1, rent_tl_per_m2_year=923, site_area_m2=50)


def _pb(**over):
    return evaluate(FinanceInputs(**{**TH, **over}), 120)["payback_years"]


def test_threshold_is_the_value_where_payback_hits_the_limit():
    th = finance.thresholds(FinanceInputs(**TH), 120, (12, 9))
    for field in TH:
        for lim in (12, 9):
            t = th[field][str(lim)]
            assert t["kind"] in ("min", "max"), (field, lim, t)
            assert _pb(**{field: t["value"]}) == pytest.approx(lim, abs=0.01), (field, lim)
    assert th["sessions_per_day"]["12"]["kind"] == "min" and th["capex_per_kw_tl"]["12"]["kind"] == "max"
    # a stricter target needs more demand and a smaller cost
    assert th["sessions_per_day"]["9"]["value"] > th["sessions_per_day"]["12"]["value"]
    assert th["capex_per_kw_tl"]["9"]["value"] < th["capex_per_kw_tl"]["12"]["value"]


def test_threshold_never_when_one_input_alone_cannot_help():
    # 22 kW AC with 2.5 cars a day: even a free charger leaves the 600 000 grid connection unpaid
    ac = {**TH, "sessions_per_day": 2.5, "kwh_per_session": 18.3}
    th = finance.thresholds(FinanceInputs(**ac), 22, (12, 9))
    assert th["capex_per_kw_tl"]["12"]["kind"] == "never" and th["grid_connection_tl"]["12"]["kind"] == "never"
    assert th["sessions_per_day"]["12"]["kind"] == "min" and th["tariff_tl_per_kwh"]["12"]["kind"] == "min"
    assert evaluate(FinanceInputs(**{**ac, "sessions_per_day": th["sessions_per_day"]["12"]["value"]}), 22)["payback_years"] == pytest.approx(12, abs=0.01)


def test_threshold_skips_inputs_that_are_not_given():
    th = finance.thresholds(FinanceInputs(**{**TH, "rent_tl_per_m2_year": None}), 120, (12,))
    assert "rent_tl_per_m2_year" not in th and "sessions_per_day" in th
