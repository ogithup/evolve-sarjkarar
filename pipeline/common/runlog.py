"""source_run bookkeeping: every script run writes one row; data rows carry its id."""
from __future__ import annotations

import hashlib
from pathlib import Path

import yaml

LIC = Path(__file__).resolve().parents[2] / "config" / "licences.yaml"


def licence(key: str) -> dict:
    return yaml.safe_load(LIC.read_text(encoding="utf-8"))[key]


def start_run(conn, source: str, licence_key: str, data_date=None, raw_path=None, notes=None) -> int:
    L = licence(licence_key)
    return conn.execute(
        "INSERT INTO source_run (source, data_date, license, attribution, raw_path, notes) "
        "VALUES (%s,%s,%s,%s,%s,%s) RETURNING id",
        (source, data_date, L["licence"], L["attribution"], raw_path, notes)).fetchone()[0]


def finish_run(conn, run_id: int, row_count: int, sha256: str | None = None) -> None:
    conn.execute("UPDATE source_run SET row_count=%s, sha256=%s WHERE id=%s", (row_count, sha256, run_id))


def sha256_file(p: str | Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()
