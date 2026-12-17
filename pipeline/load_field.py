"""Field visits: measured prices and notes of charging stations -> layer metadata 'field_prices' (ONB-02).

    python -m pipeline.load_field --date 2026-12-14 [--dry-run] [--file CSV]

The table is pipeline/field_template.csv filled in: one row per station and visit. An empty price stays empty;
stations without a row stay "veri aranıyor". Run again after a seed reset, not after a new EPDK list.
"""
from __future__ import annotations

import csv
from datetime import date
from pathlib import Path

from pipeline.common.cli import Plan, parser, raw_dir, show, snapshot

COLUMNS = ("epdk_no", "visit_date", "ac_tl_kwh", "dc_tl_kwh", "note", "photo")
MAX_TL_KWH = 100                 # a larger figure is a typing error


def plan(day: str) -> Plan:
    return Plan("field", "field", [
        f"read data/raw/field/{day}.csv (columns {', '.join(COLUMNS)})",
        "every EPDK number must be in station_record, every date valid and not in the future",
        "write the rows to the layer metadata (field_prices), new data_snapshot"],
        raw=[f"data/raw/field/{day}.csv"], tables=["raster_grid (meta)"])


def price(s: str) -> float | None:
    """'12,50' or '12.50' -> 12.5; empty -> None."""
    s = (s or "").strip()
    if not s:
        return None
    v = float(s.replace(",", "."))
    if not 0 < v <= MAX_TL_KWH:
        raise ValueError(f"price {s} TL/kWh is outside 0..{MAX_TL_KWH}")
    return v


def read(path: Path, today: date | None = None) -> dict[str, dict]:
    """EPDK number -> newest visit. Accepts comma or semicolon files (Turkish Excel writes semicolons)."""
    text = path.read_text(encoding="utf-8-sig")
    head = text.split("\n", 1)[0]
    rows = csv.DictReader(text.splitlines(), delimiter=";" if ";" in head else ",")
    missing = set(COLUMNS) - set(rows.fieldnames or [])
    if missing:
        raise SystemExit(f"{path}: missing columns {sorted(missing)}")
    out: dict[str, dict] = {}
    for n, r in enumerate(rows, 2):
        no = (r["epdk_no"] or "").strip()
        if not no:
            continue
        try:
            day = date.fromisoformat(r["visit_date"].strip())
            if day > (today or date.today()):
                raise ValueError(f"date {day} is in the future")
            row = {"dc_tl_kwh": price(r["dc_tl_kwh"]), "ac_tl_kwh": price(r["ac_tl_kwh"]), "field_note": (r["note"] or "").strip() or None,
                   "field_source": "saha ziyareti (EVolve)", "field_date": day.isoformat()}
        except ValueError as e:
            raise SystemExit(f"{path}, line {n}: {e}")
        if no not in out or out[no]["field_date"] < row["field_date"]:
            out[no] = row
    return out


def main(argv=None) -> int:
    ap = parser(__doc__)
    ap.add_argument("--file", help="CSV to load instead of data/raw/field/<date>.csv")
    a = ap.parse_args(argv)
    if a.dry_run:
        show(plan(a.date))
        return 0
    from pipeline.common import db, runlog
    from pipeline.common.layers import set_meta
    f = Path(a.file) if a.file else raw_dir("field") / f"{a.date}.csv"
    if not f.exists():
        raise SystemExit(f"{f} not found: fill in pipeline/field_template.csv and save it there")
    rows = read(f)
    if not rows:
        raise SystemExit(f"{f}: no visits in the table; nothing loaded, prices stay 'veri aranıyor'")
    with db.connect() as conn:
        known = {r[0] for r in conn.execute("SELECT epdk_no FROM station_record WHERE epdk_no = ANY(%s)", (list(rows),)).fetchall()}
        if unknown := sorted(set(rows) - known):
            raise SystemExit(f"EPDK numbers not in the station list: {unknown}")
        run = runlog.start_run(conn, "field", "field", a.date, f"data/raw/field/{f.name}")
        set_meta(conn, dates={"field": max(v["field_date"] for v in rows.values())}, counts={"field": len(rows)}, field_prices=rows)
        runlog.finish_run(conn, run, len(rows), runlog.sha256_file(f))
        snapshot(conn, f"field {a.date}")
    print(f"field: {len(rows)} stations, {sum(v['dc_tl_kwh'] is not None for v in rows.values())} DC and "
          f"{sum(v['ac_tl_kwh'] is not None for v in rows.values())} AC prices")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
