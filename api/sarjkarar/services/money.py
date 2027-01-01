"""Live money panel (proposal 24 Dec 2026): every suggestion of a Yer seç plan priced in one request.

The only per-cell input is demand: sessions a day = sockets × EPDK sessions per socket × k_cell × k_ses. k_cell comes
from the cell's own traffic, population and rival-distance values; k_ses from the district SES score; the yearly rent
from the median of the district's rent notices. Every other box is what the user typed; a box left empty stands for
the Orta price list of the suggestion's charger type (AC or DC) and the answer names it in `from_list` (#120).
Formula, weights and scenarios are assumptions and the answer says so."""
from __future__ import annotations

import dataclasses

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


def batch(h, plan: dict, inputs: dict, ranks: list[int] | None = None, per_rank: dict | None = None) -> dict:
    """per_rank: {seq: inputs} typed for one suggestion; it replaces `inputs` for that suggestion (24 Dec: every
    suggestion has its own money values). One rule for an empty box, the same as in `thresholds`: the Orta list of
    the suggestion's charger type; empty sessions = the cell's own estimate; empty rent = the district median."""
    fc = config()["finance_live"]
    dm = fc["demand"]
    g = h.grid
    raw = _raw(g, dm["weights"])
    ok = np.asarray(g.el) == 1
    raw_mean = float(raw[ok].mean()) if ok.any() else 0.0
    name, ses, ses_mean = _district(h)
    rent = _rent(name)
    common = {k: v for k, v in (inputs or {}).items() if v is not None}
    per = {int(k): v for k, v in (per_rank or {}).items()}
    base_cfg = dict(config().get("finance") or {})

    crit_names = config()["criteria"]
    cm = np.asarray(g.crit, dtype=np.float64).reshape(len(crit_names), -1)

    def drivers(i: int) -> dict:
        """What moves the automatic sessions: the weighted criteria values of the cell next to the window mean, and the
        parts of those values (KGM, bus / metro, unlisted chargers) when the window has them."""
        out = {k: {"cell": round(float(cm[crit_names.index(k), i]), 3),
                   "mean": round(float(cm[crit_names.index(k), ok].mean()), 3) if ok.any() else None, "weight": w}
               for k, w in dm["weights"].items()}
        parts = {}
        for key, v in (g.parts or {}).items():
            x = float(v[i])
            parts[key] = None if np.isnan(x) else round(x, 3)
        return {"criteria": out, "parts": parts}

    items = []
    for p in plan["picks"]:
        if ranks and p["seq"] not in ranks:
            continue
        ch = p["charger"]
        typ, kw = (ch["current"], ch["kw"]) if isinstance(ch, dict) else (ch, p["kw"])   # saved plans keep type and kw apart
        i = p["cell"]
        own = p["seq"] in per
        given = {k: v for k, v in (per[p["seq"]] if own else common).items() if v is not None}
        ref = reference(typ)
        from_list = sorted(k for k in ref if k not in given)
        auto_sessions = "sessions_per_day" not in given
        auto_rent = "rent_tl_per_m2_year" not in given
        d = finance.demand(float(raw[i]), raw_mean, ses, ses_mean, dm["sockets"][typ], dm["base_per_socket"][typ],
                           tuple(dm["k_cell"]), tuple(dm["k_ses"]))

        def run(over: dict, scale: float = 1.0, auto_sessions=auto_sessions, auto_rent=auto_rent, d=d):
            vals = {**base_cfg, **over}
            if auto_sessions:
                vals["sessions_per_day"] = d["sessions_per_day"] * scale
            if auto_rent and rent:
                vals["rent_tl_per_m2_year"] = rent["tl_per_m2_year"]
            inp = finance.FinanceInputs.from_dict(vals)
            return inp, finance.evaluate(inp, kw)

        inp, res = run({**ref, **given})
        rng = {}
        for sc in SCENARIOS:
            pre = fc["scenarios"][sc]
            vals = {k: v for k, v in pre.items() if k not in ("base_scale", "AC", "DC")}
            _, r = run({**vals, **(pre.get(typ) or {})}, pre.get("base_scale", 1.0))
            rng[sc] = r["payback_years"]
        items.append({"rank": p["seq"], "cell": i, "type": typ, "kw": kw, "lonlat": p["lonlat"], "score": p.get("score"),
                      "neighbourhood": p.get("neighbourhood"), "own_inputs": own, "auto_sessions": auto_sessions,
                      "from_list": from_list,
                      "demand": {**{k: round(v, 3) if isinstance(v, float) else v for k, v in d.items()},
                                 "used": round(inp.sessions_per_day, 2) if inp.sessions_per_day is not None else None,
                                 "mode": "otomatik" if auto_sessions else "elle", "drivers": drivers(i)},
                      "result": res, "range": rng, "top_driver": finance.top_driver(inp, kw),
                      "used_inputs": dataclasses.asdict(inp)})
    return {"items": items, "district": name, "auto_sessions": "sessions_per_day" not in common,
            "auto_rent": "rent_tl_per_m2_year" not in common,
            "ses": {"score": ses, "ankara_mean": round(ses_mean, 1) if ses_mean else None},
            "rent": rent, "scenarios": fc["scenarios"],
            "assumptions": {"formula": "günlük şarj = soket × soket başına günlük şarj × kare katsayısı × SES katsayısı",
                            "base_per_socket": dm["base_per_socket"], "sockets": dm["sockets"], "weights": dm["weights"],
                            "k_cell": dm["k_cell"], "k_ses": dm["k_ses"], "source": dm["source"],
                            "k_cell_mean": "çalışma penceresindeki uygun karelerin ortalaması",
                            "status": "varsayım: istasyon satış verisi gelince ayarlanmalı"}}


def reference(typ: str) -> dict:
    """The "Orta" scenario of the price list for one charger type: what an empty box stands for."""
    pre = config()["finance_live"]["scenarios"]["orta"]
    return {**{k: v for k, v in pre.items() if k not in ("base_scale", "AC", "DC")}, **(pre.get(typ) or {})}


def thresholds(h, plan: dict, rank: int, inputs: dict) -> dict:
    """How much is enough for each input of ONE suggestion: the value at which payback reaches the "cazip" target (5 y)
    and the stricter one (3 y), the other inputs kept as they are. A box left empty stands for the Orta price list, the
    cell's own demand and the district's median rent; a typed value stands for itself. One input is moved at a time."""
    pick = next((p for p in plan["picks"] if p["seq"] == rank), None)
    if pick is None:
        raise KeyError(rank)
    ch = pick["charger"]
    typ = ch["current"] if isinstance(ch, dict) else ch
    given = {k: v for k, v in (inputs or {}).items() if v is not None}
    out = batch(h, plan, given, [rank])                 # batch() fills the empty boxes from the same list
    it = out["items"][0]
    inp = finance.FinanceInputs.from_dict(it["used_inputs"])
    lim = config()["yer_sec"]["warnings"]
    good, great = lim["payback_bad_y"], lim["payback_warn_y"]   # the same two numbers as the pin marks
    # "5 yıl" / "3 yıl" button: starts from the ready list and the cell's own demand (typed boxes do not matter, so
    # 5 -> 3 -> 5 gives the same boxes), every box moved by the same share until payback is exactly the target
    base = it if not given else batch(h, plan, {}, [rank])["items"][0]
    binp = finance.FinanceInputs.from_dict(base["used_inputs"])
    fill = {str(int(y) if float(y).is_integer() else y): finance.fill_all(binp, it["kw"], y) for y in (good, great)}
    return {"rank": rank, "type": typ, "kw": it["kw"], "limits": {"good": good, "great": great},
            "payback_years": it["result"]["payback_years"],
            "demand": {"estimate": it["demand"]["sessions_per_day"], "used": it["demand"]["used"]},
            "reference": {k: v for k, v in reference(typ).items() if k not in given},
            "used": it["used_inputs"], "district": out["district"], "rent": out["rent"],
            "thresholds": finance.thresholds(inp, it["kw"], (good, great)), "fill": fill}


def choose(items: list[dict], saved: set[int], cfg: dict | None = None) -> dict:
    """Which suggestion to build, from the money values saved for each one (24 Dec).

    Rule (config finance_live.choose): the shortest payback wins; paybacks within `tie_years` of each other count as
    equal and then the higher NPV, then the higher score decides. A suggestion that never pays back comes last.
    The answer is final only when every suggestion has saved values; otherwise it names the ones still missing."""
    c = {"tie_years": 0.5, **(cfg or config()["finance_live"].get("choose") or {})}
    tie = float(c["tie_years"])
    rows = [x for x in items if x["rank"] in saved and x["result"].get("payback_years") is not None]
    never = [x["rank"] for x in items if x["rank"] in saved and x["result"].get("payback_years") is None
             and x["result"].get("net_year_tl") is not None]
    # not saved yet, or saved with a field still empty (no payback and no yearly net)
    missing = sorted(x["rank"] for x in items if x["rank"] not in saved
                     or (x["result"].get("payback_years") is None and x["result"].get("net_year_tl") is None))
    rows.sort(key=lambda x: x["result"]["payback_years"])
    order: list[dict] = []
    while rows:                                       # group paybacks within `tie` years, then NPV, then score
        head = rows[0]["result"]["payback_years"]
        grp = [x for x in rows if x["result"]["payback_years"] - head <= tie]
        rows = [x for x in rows if x not in grp]
        grp.sort(key=lambda x: (-(x["result"].get("npv_tl") or float("-inf")), -(x.get("score") or 0)))
        order += grp
    ranking = [x["rank"] for x in order] + never
    best = order[0] if order else None
    runner = order[1] if len(order) > 1 else None
    return {"rank": best["rank"] if best else None, "final": bool(best) and not missing, "missing": missing,
            "never": never, "ranking": ranking,
            "payback_years": best["result"]["payback_years"] if best else None,
            "npv_tl": best["result"].get("npv_tl") if best else None,
            "runner_up": {"rank": runner["rank"], "payback_years": runner["result"]["payback_years"]} if runner else None,
            "tie": bool(runner) and runner["result"]["payback_years"] - best["result"]["payback_years"] <= tie,
            "rule": c}
