"""ABB Şeffaf Ankara neighbourhood layer (registered population) -> neighbourhood(src='seffaf').

    python -m pipeline.fetch_seffaf --date 2026-12-04 [--dry-run]

acikveri.ankara.bel.tr is unreachable; the layer comes from seffaf.ankara.bel.tr. Population year is not
stated on the site (01.07.2022 layer) -> shown as such in the UI. Licence to be confirmed on the site.
"""
from __future__ import annotations

import os

from pipeline.common.cli import Plan, parser, show

SITE = "https://seffaf.ankara.bel.tr"
EXPECTED = (1400, 1450)          # 1,425 neighbourhoods, 5,802,721 people


def plan(day: str) -> Plan:
    return Plan("seffaf", "seffaf", [
        f"download the neighbourhood GeoJSON from {SITE} (set SEFFAF_URL to the layer's service URL)",
        f"validate count in {EXPECTED} and total registered population ~ 5,802,721",
        "match each neighbourhood to its district (ST_Within on the centroid)", "load neighbourhood (src='seffaf')"],
        urls=[SITE], raw=[f"data/raw/seffaf/{day}.geojson"], tables=["neighbourhood"], needs=["SEFFAF_URL"])


def main(argv=None) -> int:
    a = parser(__doc__).parse_args(argv)
    if a.dry_run:
        show(plan(a.date))
        return 0
    if not os.environ.get("SEFFAF_URL"):
        raise SystemExit(f"set SEFFAF_URL (the layer service URL on {SITE})")
    raise SystemExit("download + load is GP2 work (Halilhan); the seed layer stays in use")


if __name__ == "__main__":
    raise SystemExit(main())
