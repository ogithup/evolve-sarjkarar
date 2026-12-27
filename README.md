# ŞarjKarar: EV fast-charging site selection decision support (EVolve, ABÜ GP1)

**Official title:** Multi-Criteria Decision Support System for Electric Vehicle Fast Charging Station Site Selection in Smart Cities
**Group 14** · Advisor: Asst. Prof. Didem Tufan · Ankara Science University

## Current status (updated 13 Dec 2026)
**Milestone:** [S1 week 2 checkpoint · 16 Dec](https://github.com/ogithup/evolve-sarjkarar/milestone/1) → [S1 end · v0.1-rc · 18 Dec](https://github.com/ogithup/evolve-sarjkarar/milestone/2) · [open issues](https://github.com/ogithup/evolve-sarjkarar/issues) · [weekly reports](docs/weekly/) · [meeting notes](docs/meetings/)

| | |
|---|---|
| **Done this week (7–11 Dec)** | API skeleton for the sprint (migration 0002, stub endpoints, `docs/sprint/CONTRACTS.md`), criteria metadata, money calculation (`finance.py`), charger rule v2, real PDF export, backtest investigation ([BACKTEST.md](docs/sprint/BACKTEST.md)), expert delete (PR #3). Full-page map on the District and Data screens, base-map picker, layer colours and legends, distance/area measure, DC/AC cluster rings, station card v2, investment inputs and money panel (PRs #4–#6). |
| **Next week (14–18 Dec)** | `/advise` with area and radius, snap to parking/parcel polygons, hard rules, MILP vs greedy, Pareto sweep (Oğuz); real EPDK, OCM, 30 m slope, OSM polygons, field prices, socio-economic and land/rent data (Halilhan); Plan screen on `/advise`, inputs to the API, experts/survey and assumptions screens, end-to-end test (Ezgi). Tag `v0.1-rc` on 18 Dec. |
| **Blockers** | Real data fetch has not started (all layers still come from the demo seed). No open neighbourhood-level income, car ownership or land price data for Ankara: district level only, the rest shows "veri aranıyor". No grid (transformer) data from the distribution company. |

## What it does
ŞarjKarar scores a 6.4 × 5.2 km work window of an Ankara district (pilot: Çankaya) on 7 criteria
(traffic, population, shops, main-road access, electricity, competition, land) with weights from
experts' AHP answers, removes cells that cannot host a station (water, parks, steep slope, military
areas, field-check failures), and recommends k sites with a greedy coverage–score selection. Every
recommendation comes with a reason card (score parts, why another cell was not chosen, what would
have to change, A/B comparison, TKGM parcel link), robustness tests and an exportable decision record.

![Çankaya suitability map](docs/img/cankaya_uygunluk.png)

## Quick start
```bash
cp .env.example .env
docker compose up -d db
make seed                 # reference/demo-v10.html -> PostGIS (one time, source='demo_v10_seed')
docker compose up api web # -> http://localhost:5173  (API: http://localhost:8000/docs)
```
`reference/demo-v10.html` (the demo with the embedded `ANK_DATA`) is **not** in the repository
(OSM-derived data, ODbL): copy it from the team Drive into `reference/` before `make seed`.
Stack: PostgreSQL 18 + PostGIS 3.6 (`postgis/postgis:18-3.6`; set `POSTGIS_IMAGE=postgis/postgis:17-3.5`
if it cannot be pulled), FastAPI + Pydantic v2 + SQLAlchemy 2 + GeoAlchemy2, NumPy/SciPy/Shapely/pyproj,
React + Vite + TypeScript + MapLibre GL JS + TanStack Query + Zustand.

Demo flow (v0): log in (pseudonym + role, two separate KVKK boxes) → **1 İlçe**: Çankaya → **3 Önemler**:
7 criteria, AHP of 3 sample experts (`is_synthetic=true`, group CR 0.0087) → **4 Uygunluk** →
**5 Plan** (k, d_min, α; slider preview in the browser) → **6 Gerekçe kartı** → GeoJSON / CSV / GPKG / PDF.

Optional services: `docker compose --profile worker up worker` (separate job worker, set `JOBS_INLINE=0`),
`docker compose --profile etl run --rm etl python -m pipeline.fetch_epdk --dry-run`.

Without Docker: PostgreSQL + PostGIS on localhost, `pip install -e "api[dev]"`, `make seed-local`,
`cd api && uvicorn sarjkarar.main:app`, `cd web && npm ci && npm run dev`.

## Fetching data from the sources
`make data` runs every fetch script with `--dry-run` (prints the plan, no network). A real run is
`python -m pipeline.fetch_epdk --date YYYY-MM-DD`. **EPDK allows about one call per day** (429 ERR-227):
the raw answer is cached in `data/raw/epdk/`. Scripts: `fetch_epdk`, `fetch_osm` (Geofabrik dump, not
Overpass), `fetch_worldpop`, `fetch_ocm` (full export; the seed has only 200 records), `fetch_seffaf`,
`build_slope` (Copernicus GLO-30). Only `--dry-run` has been tested so far.

## Architecture
See [docs/architecture.md](docs/architecture.md). The decision core `api/sarjkarar/core/` is pure Python
(no database, file or HTTP imports; enforced by a ruff rule and a test), so every number comes from one
tested path (ONFR-01). Store in EPSG:4326, compute in EPSG:5255 (TUREF / TM33).

## Algorithms
See [docs/algorithms.md](docs/algorithms.md): AHP (geometric mean, CR with RI = 1.32), WLC score × mask,
greedy selection with d_min and α, Monte Carlo (1,000 runs), the 7 robustness tests (+ Jaccard), Morris
screening, grid-offset test, minimal L1 weight change (linprog), access / Gini, TOPSIS, backtest.
Every alternative from the Planned Structure is a switch in `config/defaults.yaml`; defaults equal the demo.

## Tests
```bash
make test        # api (unit + parity + API flow) and web unit tests, core branch coverage >= 90 %
make e2e         # browser flow on a running stack (Playwright)
```
Parity with the demo (`api/tests/fixtures/*.json`, made by `tools/export_demo_fixture.js`):

| Check | Demo | Ours |
|---|---|---|
| Plan on the demo's own criteria (Çankaya, k=10, d=1, α=0.6) | picks 293, 1446, 2902, 2149, 2762, 1329, 2916, 328, 811, 2032; coverage 0.4378 | identical (exact) |
| Group CR / Kendall W | 0.0087 / 0.508 | identical |
| Own grid, demo frame (`compute_frame: demo_local`) | inside 3202, eligible 2018 | identical, criteria within 2e-7, same 10 picks |
| Own grid, EPSG:5255 (default) | | inside 3204, eligible 2026, coverage 0.431 (cells move ~100 m) |

## Data sources and licences
See [DATA_LICENSES.md](DATA_LICENSES.md); the single source is `config/licences.yaml`, shown on the map
corner and in every export.

## Assumptions and limits
- Traffic, electricity and land are approximations (KGM PDF digitised, OSM substations, land-use proxy).
- Population is WorldPop (a model estimate); neighbourhood totals come from Şeffaf Ankara (year not stated).
- The seed's slope mask is coarse (~140 × 185 m); plans check slope at every pick and lock (ONB-09).
- OCM in the seed is cut at 200 records; backtests are indicative until `fetch_ocm` is run.
- Expert answers in v0 are 3 synthetic sample experts.

## Deliberate deviations from the Planned Structure
1. **Web panel is React + MapLibre, not Streamlit:** the demo is already JS, and the Netcad feedback
   (large map, satellite/building base map, clustering, measuring, instant sliders) does not fit
   Streamlit's rerun-per-interaction model. The core is still pure Python.
2. **Field app is a PWA (offline queue, `client_uuid`), not Flutter:** the `/field/*` API stays the same,
   so Flutter can replace it in GP2.
3. **Selection is greedy (demo) by default:** MCLP-MILP (PuLP + HiGHS) is available with `selection: milp`
   in `config/defaults.yaml`; the comparison is in `docs/algorithms.md`.

## Team
| Name | Responsibility |
|---|---|
| Oğuz Aladağ | Decision core (weights, scoring, selection, justification) |
| Ezgi Naz Aydugan | Application and map (web, demo) |
| Halilhan Baydar | Data (sources, fetch scripts, tests of the data) |

## Documentation
- [System architecture (Planned Structure)](docs/architecture/EVolve_PlannedStructure.pdf) · [architecture notes](docs/architecture.md)
- [v0 scenario and weekly checklist](docs/v0_scenario.md)
- Checklists: [WCAG 2.2 AA](docs/checklists/wcag.md) · [OWASP ASVS L1](docs/checklists/asvs-l1.md)
- [Meeting notes (index)](docs/meetings/README.md)
- [Desk research on charging prices and EV-owner questions (issue #7)](docs/research/2026-12-27-issue7-desk-research.md)
- [Weekly reports](docs/weekly/2026-12-04_week02.md)
- [Project links (Google Drive)](docs/links.md)

Code: MIT ([LICENSE](LICENSE)). Data keeps its own licence.
