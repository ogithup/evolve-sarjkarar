"""Socio-economic score of the districts (TÜİK 2023, SEGE-2022 as backup) -> district.stats and layer metadata (ONB-05).

    python -m pipeline.load_ses --date 2026-12-16 [--dry-run]

pipeline/ses_2023.csv holds the 25 Ankara rows of the table "İl ve ilçe bazında sosyoekonomik seviye skoru ..." of
press release 57942, saved by hand from TÜİK's data portal. For districts TÜİK gives the households in five groups
(A and A+, B, C1 and C2, D, E). The finest level is the district, for cars the province, so nothing is spread to
neighbourhoods: there the answer stays "veri aranıyor". Shown, not scored.

pipeline/sege_2022.csv holds the 25 Ankara rows of the development index SEGE-2022 (annex of the report): score, rank among
the 973 districts, rank inside the province and level 1 (most developed) to 6.
"""
from __future__ import annotations

import csv
from pathlib import Path

from pipeline.common.cli import Plan, parser, show, snapshot

CSV = Path(__file__).with_name("ses_2023.csv")
SEGE = Path(__file__).with_name("sege_2022.csv")
SEGE_DISTRICTS = 973
PRESS = "https://veriportali.tuik.gov.tr/tr/press/57942"
YEAR = 2023
LEVELS = ("upper_a", "lower_upper_b", "middle_c", "lower_d", "lowest_e")
# read by hand from cip.tuik.gov.tr on 16 Dec 2026; province level is the finest TÜİK publishes
CARS = {"level": "il", "place": "Ankara", "cars": 2295604, "cars_period": "2026-11", "cars_per_1000": 367, "cars_per_1000_period": "2025",
        "source": "TÜİK Coğrafi İstatistik Portalı, otomobil sayısı", "url": "https://cip.tuik.gov.tr/"}


def plan(day: str) -> Plan:
    return Plan("tuik", "tuik", [
        f"read pipeline/{CSV.name}, match the 25 districts by name",
        "every score must lie in 50..250, the five shares must add up to 100, no district may be missing",
        f"read pipeline/{SEGE.name}: the same 25 districts, rank 1..{SEGE_DISTRICTS}, level 1..6",
        "district.stats ses_score, ses_levels and sege_2022, province car figures in the layer metadata, new data_snapshot"],
        urls=[PRESS], raw=[f"pipeline/{CSV.name}", f"pipeline/{SEGE.name}"], tables=["district (stats)", "raster_grid (meta)"])


def read(path: Path, ids: dict[str, int]) -> dict[int, dict]:
    """District id -> {ses_score, ses_levels}. Stops on a missing district or an implausible row."""
    from pipeline.common.layers import tr_lower
    out = {}
    with open(path, encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f, delimiter=";"):
            did, score = ids.get(tr_lower(r["district"])), float(r["score"])
            levels = {k: float(r[k]) for k in LEVELS}
            if did is None or not 50 <= score <= 250 or abs(sum(levels.values()) - 100) > 0.1:
                raise SystemExit(f"{path}: unexpected row {r}")
            out[did] = {"ses_score": score, "ses_levels": levels}
    if missing := [n for n, i in ids.items() if i not in out]:
        raise SystemExit(f"{path}: no row for {missing}")
    return out


def read_sege(path: Path, ids: dict[str, int]) -> dict[int, dict]:
    """District id -> {sege_2022: {score, rank, rank_in_province, level}}. A better rank must have the higher score."""
    from pipeline.common.layers import tr_lower
    out = {}
    with open(path, encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f, delimiter=";"):
            did = ids.get(tr_lower(r["district"]))
            v = {"score": float(r["score"]), **{k: int(r[k]) for k in ("rank", "rank_in_province", "level")}}
            if did is None or not 1 <= v["rank"] <= SEGE_DISTRICTS or not 1 <= v["level"] <= 6:
                raise SystemExit(f"{path}: unexpected row {r}")
            out[did] = {"sege_2022": v}
    if missing := [n for n, i in ids.items() if i not in out]:
        raise SystemExit(f"{path}: no row for {missing}")
    rows = sorted((v["sege_2022"] for v in out.values()), key=lambda v: v["rank"])
    if any(a["score"] < b["score"] or a["level"] > b["level"] for a, b in zip(rows, rows[1:])):
        raise SystemExit(f"{path}: scores, levels and ranks do not agree")
    return out


def main(argv=None) -> int:
    a = parser(__doc__).parse_args(argv)
    if a.dry_run:
        show(plan(a.date))
        return 0
    from pipeline.common import db, runlog
    from pipeline.common.layers import Districts, set_meta, set_stats
    with db.connect() as conn:
        dist = Districts(conn)
        got = read(CSV, dist.ids_by_name())
        sege = read_sege(SEGE, dist.ids_by_name())
        run = runlog.start_run(conn, "tuik", "tuik", f"{YEAR}-12-31", f"pipeline/{CSV.name}", f"loaded on {a.date}")
        set_stats(conn, {d: {**got[d], **sege[d]} for d in got})
        set_meta(conn, dates={"ses": str(YEAR), "sege": "2022"}, counts={"ses": len(got), "sege": len(sege)}, province_cars=CARS)
        runlog.finish_run(conn, run, len(got), runlog.sha256_file(CSV))
        snapshot(conn, f"tuik {a.date}")
        name = {d: n for d, _, n, *_ in dist.items}
    top = sorted(got, key=lambda d: got[d]["ses_score"])
    print(f"TÜİK {YEAR}: {len(got)} districts (SEGE-2022: {len(sege)}), " + " to ".join(f"{name[d]} {got[d]['ses_score']:.1f}" for d in (top[0], top[-1])))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
