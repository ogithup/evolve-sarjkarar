"""Common shape of every fetch script (PDF 7.2):

    python -m pipeline.fetch_x --date 2026-12-04 [--dry-run]

open a source_run row -> write the raw file to data/raw/<source>/ (sha256) -> transform -> validate.py
checks -> load -> new data_snapshot. `--dry-run` only prints the plan: no network, no database.
"""
from __future__ import annotations

import argparse
import json
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw"
UA = "sarjkarar-pipeline/0.1 (graduation project; contact via repository)"


@dataclass
class Plan:
    source: str
    licence_key: str
    steps: list[str]
    urls: list[str] = field(default_factory=list)
    tables: list[str] = field(default_factory=list)
    raw: list[str] = field(default_factory=list)
    needs: list[str] = field(default_factory=list)     # external tools / env vars


def parser(desc: str) -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=desc)
    ap.add_argument("--date", default=date.today().isoformat(), help="data date (YYYY-MM-DD)")
    ap.add_argument("--dry-run", action="store_true", help="print what would happen; no network, no database")
    return ap


def show(plan: Plan) -> None:
    print(json.dumps({"dry_run": True, **plan.__dict__}, ensure_ascii=False, indent=2))


def raw_dir(source: str) -> Path:
    d = RAW / source
    d.mkdir(parents=True, exist_ok=True)
    return d


def snapshot(conn, note: str) -> int:
    """New data_snapshot = latest run of every source."""
    runs = [r[0] for r in conn.execute("SELECT max(id) FROM source_run GROUP BY source").fetchall()]
    return conn.execute("INSERT INTO data_snapshot (runs, note) VALUES (%s,%s) RETURNING id", (runs, note)).fetchone()[0]


def http_get(url: str, *, json_body=None, timeout: int = 120, headers: dict | None = None) -> bytes:
    import requests
    h = {"User-Agent": UA, **(headers or {})}
    r = requests.request("GET", url, json=json_body, timeout=timeout, headers=h)
    if r.status_code == 429:
        raise SystemExit(f"{url}: 429 (rate limit). Use the cached raw file or try tomorrow.")
    r.raise_for_status()
    return r.content
