"""Final snapshot of the raw downloads: data/snapshots/raw_<date>.zip with a list of files and checksums.

    python -m pipeline.raw_snapshot --date 2026-12-18 [--dry-run]

The zip stays under data/ and is never committed. SOURCES.csv inside it names size and sha256 of every file,
so a later load can be checked against it.
"""
from __future__ import annotations

import csv
import io
import zipfile
from pathlib import Path

from pipeline.common.cli import RAW, Plan, parser, show
from pipeline.common.runlog import sha256_file


def plan(day: str) -> Plan:
    return Plan("snapshot", "osm", ["list every file under data/raw with size and sha256", f"write data/snapshots/raw_{day}.zip",
                                    "refuse to overwrite an existing snapshot"], raw=["data/raw/**"])


def write(raw: Path, out: Path) -> list[tuple[str, int, str]]:
    files = sorted(p for p in raw.rglob("*") if p.is_file())
    if not files:
        raise SystemExit(f"{raw} is empty: nothing to keep")
    if out.exists():
        raise SystemExit(f"{out} exists already; snapshots are not overwritten")
    rows = [(p.relative_to(raw).as_posix(), p.stat().st_size, sha256_file(p)) for p in files]
    table = io.StringIO()
    csv.writer(table, lineterminator="\n").writerows([("file", "bytes", "sha256"), *rows])
    out.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("SOURCES.csv", table.getvalue())
        for p, (name, _, _) in zip(files, rows):
            z.write(p, f"raw/{name}")
    return rows


def main(argv=None) -> int:
    a = parser(__doc__).parse_args(argv)
    if a.dry_run:
        show(plan(a.date))
        return 0
    out = RAW.parent / "snapshots" / f"raw_{a.date}.zip"
    rows = write(RAW, out)
    print(f"{out}: {len(rows)} files, {sum(r[1] for r in rows) / 1e6:.0f} MB raw")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
