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


def test_fill_all_moves_every_box_together_to_the_target():
    base = FinanceInputs(**TH)
    for lim in (5, 3):                                                       # the base pays back in about 8 years
        f = finance.fill_all(base, 120, lim)
        assert f is not None and set(f) == set(finance.FILL_INPUTS)          # every box but the site area
        assert _pb(**f) == pytest.approx(lim, abs=0.01)
        assert f["tariff_tl_per_kwh"] > TH["tariff_tl_per_kwh"] and f["capex_per_kw_tl"] < TH["capex_per_kw_tl"]
    # a stricter target (3 y) moves every box further than 5 y
    f5, f3 = finance.fill_all(base, 120, 5), finance.fill_all(base, 120, 3)
    assert f3["sessions_per_day"] > f5["sessions_per_day"] and f3["capex_per_kw_tl"] < f5["capex_per_kw_tl"]


def test_fill_all_none_without_boxes_and_works_when_base_is_already_better():
    assert finance.fill_all(FinanceInputs(), 120, 5) is None
    f = finance.fill_all(FinanceInputs(**TH), 120, 40)                        # a loose target: the boxes get worse, still exactly 40 y
    assert _pb(**f) == pytest.approx(40, abs=0.05)


# --- AC 22 kW price list (#120): the acceptance figures of the 27 Dec test, VAT excluded ---

def _ac_list() -> dict:
    from sarjkarar.settings import config
    sc = config()["finance_live"]["scenarios"]["orta"]
    return {**{k: v for k, v in sc.items() if k not in ("base_scale", "AC", "DC")}, **sc["AC"]}


def test_ac_list_is_its_own_and_dc_is_unchanged():
    from sarjkarar.settings import config
    sc = config()["finance_live"]["scenarios"]
    ac = _ac_list()
    assert (ac["capex_per_kw_tl"], ac["grid_connection_tl"], ac["tariff_tl_per_kwh"], ac["energy_cost_tl_per_kwh"]) == (2243, 45950, 8.25, 6.11)
    assert (ac["kwh_per_session"], ac["site_area_m2"], ac["opex_share_of_capex"], ac["discount_rate"]) == (20.4, 20, 0.10, 0.10)
    # Kötü and İyi: the same AC prices, their own kWh per session
    prices = [{k: v for k, v in sc[s]["AC"].items() if k != "kwh_per_session"} for s in ("kotu", "orta", "iyi")]
    assert prices[0] == prices[1] == prices[2]
    assert [sc[s]["AC"]["kwh_per_session"] for s in ("kotu", "orta", "iyi")] == [15.8, 20.4, 22.1]
    assert {k: v for k, v in sc["orta"].items() if k not in ("base_scale", "AC")} == ORTA      # the DC list did not move


@pytest.mark.parametrize("sessions, net, payback", [(2.5, 39_836, 2.39), (1.92, 30_594, 3.11)])
def test_ac_22_typed_values_without_yearly_costs(sessions, net, payback):
    ac = _ac_list()
    typed = {**{k: ac[k] for k in ("capex_per_kw_tl", "grid_connection_tl", "tariff_tl_per_kwh", "energy_cost_tl_per_kwh",
                                   "kwh_per_session")}, "opex_share_of_capex": 0, "rent_tl_per_m2_year": 0, "site_area_m2": 50}
    r = evaluate(FinanceInputs(**typed, sessions_per_day=sessions), 22)
    assert r["capex_tl"] == 95_296 and r["missing"] == {"npv": ["discount_rate"]}
    assert r["net_year_tl"] == pytest.approx(net, abs=1) and r["payback_years"] == pytest.approx(payback, abs=0.005)


@pytest.mark.parametrize("sessions, net, payback", [(3.456, 27_078, 3.52), (1.92, 2_603, 36.6)])
def test_ac_22_list_with_opex_and_the_cankaya_rent(sessions, net, payback):
    r = evaluate(FinanceInputs(**_ac_list(), sessions_per_day=sessions, rent_tl_per_m2_year=923.1), 22)
    assert r["capex_tl"] == 95_296 and r["rent_year_tl"] == pytest.approx(18_462) and r["missing"] == {}
    assert r["net_year_tl"] == pytest.approx(net, abs=1) and r["payback_years"] == pytest.approx(payback, abs=0.05)
