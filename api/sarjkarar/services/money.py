"""Live money panel (proposal 24 Dec 2026): every suggestion of a Yer seç plan priced in one request.

The only per-cell input is demand: sessions a day = sockets × EPDK sessions per socket × k_cell × k_ses. k_cell comes
from the cell's own traffic, population and rival-distance values; k_ses from the district SES score; the yearly rent
from the median of the district's rent notices. Everything else is what the user typed (or a scenario button filled).
Formula, weights and scenarios are assumptions and the answer says so."""
from __future__ import annotations

import numpy as np

from ..core import finance
from ..settings import config
from .layers import provider

SCENARIOS = ("kotu", "orta", "iyi")


def _district(h) -> tuple[str | None, float | None, float | None]:
    a = provider().a
    scores = [d["ses_score"] for d in a.districts if d.get("ses_score") is not None]
    d = a.districts[h.key.district] if 0 <= h.key.district < len(a.districts) else {}
    return d.get("name"), d.get("ses_score"), (float(np.mean(scores)) if scores else None)


def _rent(name: str | None) -> dict | None:
    if not name:
        return None
    low = name.casefold()
    v = [x["tl_per_m2"] for x in provider().a.meta.get("land_prices", []) if x["kind"] == "kira" and str(x["district"]).casefold() == low]
    return {"tl_per_m2_year": float(np.median(v)), "n": len(v), "source": "belediye kira ihale ilanları (land_prices)"} if v else None


def _raw(g, weights: dict) -> np.ndarray:
    crit = config()["criteria"]
    n = g.n
    c = np.asarray(g.crit, dtype=np.float64).reshape(len(crit), n)
    return sum(w * c[crit.index(k)] for k, w in weights.items())


def batch(h, plan: dict, inputs: dict, ranks: list[int] | None = None) -> dict:
    fc = config()["finance_live"]
    dm = fc["demand"]
    g = h.grid
    raw = _raw(g, dm["weights"])
    ok = np.asarray(g.el) == 1
    raw_mean = float(raw[ok].mean()) if ok.any() else 0.0
    name, ses, ses_mean = _district(h)
    rent = _rent(name)
    given = {k: v for k, v in (inputs or {}).items() if v is not None}
    auto_sessions = "sessions_per_day" not in given
    auto_rent = "rent_tl_per_m2_year" not in given
    base_cfg = dict(config().get("finance") or {})

    items = []
    for p in plan["picks"]:
        if ranks and p["seq"] not in ranks:
            continue
        ch = p["charger"]
        typ, kw = (ch["current"], ch["kw"]) if isinstance(ch, dict) else (ch, p["kw"])   # saved plans keep type and kw apart
        i = p["cell"]
        d = finance.demand(float(raw[i]), raw_mean, ses, ses_mean, dm["sockets"][typ], dm["base_per_socket"][typ],
                           tuple(dm["k_cell"]), tuple(dm["k_ses"]))

        def run(over: dict, scale: float = 1.0):
            vals = {**base_cfg, **over}
            if auto_sessions:
                vals["sessions_per_day"] = d["sessions_per_day"] * scale
            if auto_rent and rent:
                vals["rent_tl_per_m2_year"] = rent["tl_per_m2_year"]
            inp = finance.FinanceInputs.from_dict(vals)
            return inp, finance.evaluate(inp, kw)

        inp, res = run(given)
        rng = {}
        for sc in SCENARIOS:
            pre = fc["scenarios"][sc]
            vals = {k: v for k, v in pre.items() if k not in ("base_scale", "AC", "DC")}
            _, r = run({**vals, **(pre.get(typ) or {})}, pre.get("base_scale", 1.0))
            rng[sc] = r["payback_years"]
        items.append({"rank": p["seq"], "cell": i, "type": typ, "kw": kw, "lonlat": p["lonlat"],
                      "demand": {**{k: round(v, 3) if isinstance(v, float) else v for k, v in d.items()},
                                 "used": round(inp.sessions_per_day, 2) if inp.sessions_per_day is not None else None,
                                 "mode": "otomatik" if auto_sessions else "elle"},
                      "result": res, "range": rng, "top_driver": finance.top_driver(inp, kw)})
    return {"items": items, "district": name, "auto_sessions": auto_sessions, "auto_rent": auto_rent,
            "ses": {"score": ses, "ankara_mean": round(ses_mean, 1) if ses_mean else None},
            "rent": rent, "scenarios": fc["scenarios"],
            "assumptions": {"formula": "günlük şarj = soket × soket başına günlük şarj × kare katsayısı × SES katsayısı",
                            "base_per_socket": dm["base_per_socket"], "sockets": dm["sockets"], "weights": dm["weights"],
                            "k_cell": dm["k_cell"], "k_ses": dm["k_ses"], "source": dm["source"],
                            "k_cell_mean": "çalışma penceresindeki uygun karelerin ortalaması",
                            "status": "varsayım: istasyon satış verisi gelince ayarlanmalı"}}
