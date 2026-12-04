"""Administrator actions: refresh a source (runs a pipeline script), add a district (YAML)."""
from __future__ import annotations

import subprocess
import sys

from ..settings import ROOT

SCRIPTS = {"epdk": "fetch_epdk", "osm": "fetch_osm", "worldpop": "fetch_worldpop", "ocm": "fetch_ocm",
           "seffaf": "fetch_seffaf", "slope": "build_slope"}


def refresh_job(params: dict, progress) -> dict:
    src = params["source"]
    mod = SCRIPTS[src]
    args = [sys.executable, "-m", f"pipeline.{mod}"] + (["--dry-run"] if params.get("dry_run", True) else [])
    progress(0.1)
    r = subprocess.run(args, cwd=str(ROOT), capture_output=True, text=True, timeout=1800)
    progress(1.0)
    if r.returncode != 0:
        raise RuntimeError(r.stderr[-2000:])
    from .layers import reset
    if not params.get("dry_run", True):
        reset()
    return {"source": src, "dry_run": params.get("dry_run", True), "stdout": r.stdout[-4000:]}
