"""Land prices and rents from municipal tender notices -> layer metadata 'land_prices' (ONB-06).

    python -m pipeline.load_land --date 2026-12-16 [--dry-run]

pipeline/land_prices.csv is filled in by hand from official notices, one row per property, with its link.
kind: kira = estimated yearly rent, satis = estimated sale price of land. Both are the municipality's estimate
before the tender, without VAT, not a market price. Of every notice used, all properties with a stated area are in the file.
Listing sites are not used (their terms forbid automatic collection).
"""
from __future__ import annotations

import csv
from datetime import date
from pathlib import Path

from pipeline.common.cli import Plan, parser, show, snapshot

CSV = Path(__file__).with_name("land_prices.csv")
KINDS = ("kira", "satis")
# province figures are a scale only, not the price of a place: asking rent of flats, and the price index of flats
PROVINCE = {"place": "Ankara", "what": "konut ilan kirası, il ortalaması", "value": 292.3, "unit": "₺/m²/ay", "period": "2026-10",
            "source": "BETAM sahibindex Kiralık Konut Piyasası Görünümü, Kasım 2026",
            "url": "https://betam.bahcesehir.edu.tr/2026/11/sahibindex-kiralik-konut-piyasasi-gorunumu-kasim-2026/"}
PRICE_INDEX = {"place": "Ankara", "what": "konut fiyat endeksi", "value": 269.6, "unit": "2023=100", "period": "2026-11", "yearly_change_pct": 19.3,
               "source": "TCMB Konut Fiyat Endeksi, Kasım 2026",
               "url": "https://www.tcmb.gov.tr/wps/wcm/connect/TR/TCMB+TR/Main+Menu/Istatistikler/Reel+Sektor+Istatistikleri/Konut+Fiyat+Endeksi"}
# land tax value (rayiç): no open list. Type the day the request to Çankaya Belediyesi was sent (YYYY-MM-DD); the note then appears.
LAND_TAX_REQUESTED: str | None = None


def plan(day: str) -> Plan:
    return Plan("land", "land", [
        f"read pipeline/{CSV.name}", "every row needs area, price, notice date, source and link",
        "TL per m2 = price / area (kira: per year)", "place by neighbourhood name; no position when the name is not in the layer",
        "write the rows to the layer metadata (land_prices), new data_snapshot"], raw=[f"pipeline/{CSV.name}"], tables=["raster_grid (meta)"])


def read(path: Path = CSV) -> list[dict]:
    out = []
    with open(path, encoding="utf-8-sig", newline="") as f:
        for n, r in enumerate(csv.DictReader(f, delimiter=";"), 2):
            try:
                area, price = float(r["area_m2"]), float(r["price_tl"])
                notice = date.fromisoformat(r["notice_date"])
                if r["kind"] not in KINDS or area <= 0 or price <= 0 or not r["source"] or not r["url"].startswith("https://"):
                    raise ValueError("kind, area, price, source or link is missing or wrong")
            except (KeyError, ValueError) as e:
                raise SystemExit(f"{path}, line {n}: {e}")
            out.append({**r, "term_years": int(r.get("term_years") or 0) or None, "area_m2": area, "price_tl": price, "notice_date": notice.isoformat(), "tl_per_m2": round(price / area, 1)})
    return out


def main(argv=None) -> int:
    a = parser(__doc__).parse_args(argv)
    if a.dry_run:
        show(plan(a.date))
        return 0
    from pipeline.common import db, runlog
    from pipeline.common.layers import Districts, set_meta, tr_lower
    rows = read()
    with db.connect() as conn:
        ids = Districts(conn).ids_by_name()
        at = {(d, tr_lower(n)): (x, y) for d, n, x, y in conn.execute(
            "SELECT district_id, name, ST_X(p), ST_Y(p) FROM (SELECT district_id, name, ST_PointOnSurface(ST_MakeValid(geom)) AS p "
            "FROM neighbourhood WHERE src='seffaf') q").fetchall()}
        for r in rows:
            did = ids.get(tr_lower(r["district"]))
            if did is None:
                raise SystemExit(f"district {r['district']!r} is not in the district table")
            r["lonlat"] = at.get((did, tr_lower(r["neighbourhood"])))
            r["level"] = "mahalle" if r["lonlat"] else "ilçe"
        run = runlog.start_run(conn, "land", "land", a.date, f"pipeline/{CSV.name}")
        set_meta(conn, dates={"land": max(r["notice_date"] for r in rows)}, counts={"land": len(rows)}, land_prices=rows,
                 land_province=PROVINCE, land_index=PRICE_INDEX, land_tax_requested=LAND_TAX_REQUESTED)
        runlog.finish_run(conn, run, len(rows), runlog.sha256_file(CSV))
        snapshot(conn, f"land {a.date}")
    print(f"land: {sum(r['kind'] == 'kira' for r in rows)} rents, {sum(r['kind'] == 'satis' for r in rows)} land sales, "
          f"{sum(r['level'] == 'mahalle' for r in rows)} placed on a neighbourhood")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
