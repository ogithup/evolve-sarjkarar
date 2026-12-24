"""Site economics (money panel, screen 6). Pure Python, no I/O.

Nothing is invented: every input is optional and an output is computed only when all the inputs it needs are
given. Missing outputs are None and `missing` names the inputs to supply (the UI shows "veri aranıyor").
"""
from __future__ import annotations

import math
from dataclasses import dataclass, fields, replace

DAYS = 365


@dataclass(frozen=True)
class FinanceInputs:
    capex_per_kw_tl: float | None = None
    grid_connection_tl: float | None = None
    land_tl_per_m2: float | None = None
    site_area_m2: float | None = None
    rent_tl_per_m2_year: float | None = None
    tariff_tl_per_kwh: float | None = None
    energy_cost_tl_per_kwh: float | None = None
    opex_share_of_capex: float | None = None
    sessions_per_day: float | None = None
    kwh_per_session: float | None = None
    years: int = 10
    discount_rate: float | None = None

    @classmethod
    def from_dict(cls, d: dict | None) -> "FinanceInputs":
        d = d or {}
        names = {f.name for f in fields(cls)}
        kw = {k: v for k, v in d.items() if k in names and v is not None}
        return cls(**kw)


def _need(inp: FinanceInputs, *names: str) -> list[str]:
    return [n for n in names if getattr(inp, n) is None]


def npv(rate: float, flows: list[float]) -> float:
    """flows[0] is year 0."""
    return sum(f / (1 + rate) ** t for t, f in enumerate(flows))


def irr(flows: list[float], lo: float = -0.99, hi: float = 10.0, tol: float = 1e-7) -> float | None:
    """Bisection on NPV(rate); None when the flows do not change sign."""
    f_lo, f_hi = npv(lo, flows), npv(hi, flows)
    if f_lo * f_hi > 0:
        return None
    for _ in range(200):
        mid = (lo + hi) / 2
        f_mid = npv(mid, flows)
        if abs(f_mid) < tol:
            return mid
        if f_lo * f_mid <= 0:
            hi, f_hi = mid, f_mid
        else:
            lo, f_lo = mid, f_mid
    return (lo + hi) / 2


def evaluate(inp: FinanceInputs, kw: float) -> dict:
    """Capex, yearly cash flow, payback, NPV and IRR for one site with `kw` of charger power."""
    missing: dict[str, list[str]] = {}
    out: dict = {"kw": kw, "years": inp.years, "land_included": False}

    m = _need(inp, "capex_per_kw_tl", "grid_connection_tl")
    capex = None
    if m:
        missing["capex"] = m
    else:
        capex = inp.capex_per_kw_tl * kw + inp.grid_connection_tl
        if inp.land_tl_per_m2 is not None and inp.site_area_m2 is not None:
            capex += inp.land_tl_per_m2 * inp.site_area_m2
            out["land_included"] = True
    out["capex_tl"] = capex

    m = _need(inp, "sessions_per_day", "kwh_per_session")
    kwh = None if m else inp.sessions_per_day * inp.kwh_per_session * DAYS
    if m:
        missing["annual_kwh"] = m
    out["annual_kwh"] = kwh

    m = _need(inp, "sessions_per_day", "kwh_per_session", "tariff_tl_per_kwh")
    revenue = None if m else kwh * inp.tariff_tl_per_kwh
    if m:
        missing["revenue"] = m
    out["revenue_tl"] = revenue

    # a rented site: the yearly rent is a cost (the purchase price land_tl_per_m2 stays in capex)
    rent = None
    if inp.rent_tl_per_m2_year is not None:
        if inp.site_area_m2 is None:
            missing["rent"] = ["site_area_m2"]
        else:
            rent = inp.rent_tl_per_m2_year * inp.site_area_m2
    out["rent_year_tl"] = rent

    m = _need(inp, "sessions_per_day", "kwh_per_session", "tariff_tl_per_kwh", "energy_cost_tl_per_kwh",
              "opex_share_of_capex", "capex_per_kw_tl", "grid_connection_tl")
    if "rent" in missing:
        m = m + ["site_area_m2"]
    net = None
    if m:
        missing["net_year"] = m
    else:
        net = revenue - kwh * inp.energy_cost_tl_per_kwh - inp.opex_share_of_capex * capex - (rent or 0.0)
    out["net_year_tl"] = net

    out["payback_years"] = (capex / net) if (net is not None and net > 0) else None
    if net is not None and net <= 0:
        out["note"] = "yıllık net nakit akışı ≤ 0: yatırım kendini geri ödemiyor"

    if net is None:
        out["npv_tl"] = None
        out["irr"] = None
    else:
        flows = [-capex] + [net] * inp.years
        out["irr"] = irr(flows)
        if inp.discount_rate is None:
            out["npv_tl"] = None
            missing["npv"] = ["discount_rate"]
        else:
            out["npv_tl"] = npv(inp.discount_rate, flows)

    out["missing"] = missing
    out["status"] = "tam" if not missing else ("veri aranıyor" if all(out[k] is None for k in
                     ("capex_tl", "revenue_tl", "net_year_tl")) else "kısmi")
    return out


# --- live money panel (24 Dec proposal): demand per cell, scenario range, the input that moves payback most ---

def clamp(v: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, v))


def demand(raw_cell: float, raw_mean: float, ses: float | None, ses_mean: float | None, sockets: int, base: float,
           k_cell_range=(0.5, 1.5), k_ses_range=(0.8, 1.2)) -> dict:
    """Charging sessions a day at one site: sockets × base × k_cell × k_ses.

    k_cell = the cell's demand value (weighted traffic, population, distance to rival DC) ÷ the mean of the suitable
    cells of the same work window; k_ses = district SES score ÷ Ankara mean. Both clamped. An unknown SES gives 1."""
    k_cell = clamp(raw_cell / raw_mean, *k_cell_range) if raw_mean > 0 else 1.0
    k_ses = clamp(ses / ses_mean, *k_ses_range) if ses is not None and ses_mean else 1.0
    n = sockets * base * k_cell * k_ses
    return {"sessions_per_day": n, "k_cell": k_cell, "k_ses": k_ses, "sockets": sockets, "base": base,
            "ses_known": ses is not None and bool(ses_mean)}


DRIVERS = ("tariff_tl_per_kwh", "energy_cost_tl_per_kwh", "sessions_per_day", "kwh_per_session", "capex_per_kw_tl",
           "grid_connection_tl", "opex_share_of_capex", "rent_tl_per_m2_year")


def top_driver(inp: FinanceInputs, kw: float, step: float = 0.2) -> dict | None:
    """Move each given input by ±step alone; the one whose payback moves most. A run that never pays back counts as
    the farthest move. None when the base case has no payback."""
    base = evaluate(inp, kw)["payback_years"]
    if base is None:
        return None
    best = None
    for name in DRIVERS:
        v = getattr(inp, name)
        if not v:
            continue
        lo = evaluate(replace(inp, **{name: v * (1 - step)}), kw)["payback_years"]
        hi = evaluate(replace(inp, **{name: v * (1 + step)}), kw)["payback_years"]
        move = max(abs((x if x is not None else math.inf) - base) for x in (lo, hi))
        if best is None or move > best["move"]:
            best = {"input": name, "move": move, "low": lo, "high": hi}
    if best is not None and math.isinf(best["move"]):
        best["move"] = None
    return best
