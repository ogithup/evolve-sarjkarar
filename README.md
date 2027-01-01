# ŞarjKarar: EV fast-charging site selection decision support (EVolve, ABÜ GP1)

**Official title:** Multi-Criteria Decision Support System for Electric Vehicle Fast Charging Station Site Selection in Smart Cities
**Group 14** · Advisor: Asst. Prof. Didem Tufan · Ankara Science University

## Current status (updated 1 Jan 2027)
[Open issues](https://github.com/ogithup/evolve-sarjkarar/issues) · [weekly reports](docs/weekly/) · [meeting notes](docs/meetings/)

The app is a working six-step flow on real Ankara data (Çankaya pilot). What each screen does today:

| Screen | What you do there |
|---|---|
| **İlçe** | Pick the district and see its layers on a full-page map. |
| **Veri** | See every data layer, its source, date and licence; field reports from the Saha role show up here. |
| **Yer seç** | Choose a work window and a search radius, say how much each of the 7 criteria matters (Az / Orta / Çok), and get the nearest suggestions with a one-line reason each. |
| **Gerekçe kartı** | One suggestion in detail: charger type (AC 22 kW or DC 120 kW) and why, hard rules as sentences, "Puan nereden geldi?" per criterion, and the **money panel** on the right. |
| **Güven ve onay** | Eight checks in one screen, the place to build first, a ready note, and sending the plan for approval (the decision maker approves or sends it back). |

The score of a cell is built from the things around it, and the sentences on the screens say which ones
(nearest bus stop and metro, KGM count point, road class and lanes, transformer and line, DC chargers
and unregistered chargers nearby). See `criteria_inner` in [config/defaults.yaml](config/defaults.yaml).

**Open items:** field-measured prices are still missing (AC installation cost and parts of the grid connection have no
source; the price sheet says so); neighbourhood-level income, car ownership and land price are district level only
("veri aranıyor"); no transformer capacity data from the distribution company; OSM place names are from the 27 Nov 2026 extract.

## Screens
The numbers in these images come from the running app on the demo window; they are examples.

**Yer seç**: the window, radius and importance on the left, the nearest suggestions on the right.

![Yer seç](docs/img/app/yer-sec.png)

**Gerekçe kartı**: reason, hard rules and "Puan nereden geldi?" on the left, money panel on the right.

![Gerekçe kartı](docs/img/app/gerekce-karti.png)

**Money panel, "5 yıl" / "3 yıl" button.** One pair of buttons above the boxes ("Tüm kutuları doldur"). A click writes a
value into **every** box at once, worked out by the program: starting from the ready price list and the cell's own demand,
all boxes move by the same share (prices and demand up, costs down) until the payback is exactly 5 years ("cazip sayılan")
or 3 years; values are rounded to the safe side. The button whose values are in the boxes stays dark; it turns light again
as soon as one box is changed by hand. Clicking the other button recomputes from the same start, so 5 → 3 → 5 gives the same
boxes. The sentences under each box still judge that box alone, the others unchanged, so a box can show "over the limit" while
the set as a whole reaches the target. **Geri dönüşü hesapla** then gives the payback for the numbers in the boxes.

![Money panel with 5 yıl / 3 yıl buttons](docs/img/app/para-3-5-yil.png)

**Güven ve onay**: checks, first place to build, and the approval step.

![Güven ve onay](docs/img/app/guven-ve-onay.png)

Older design images: [docs/design](docs/design/README.md).

## What it does
ŞarjKarar scores a 6.4 × 5.2 km work window of an Ankara district (pilot: Çankaya) on 7 criteria
(traffic, population, shops, main-road access, electricity, competition, land) with weights from
experts' AHP answers and the analyst's own Az / Orta / Çok choices, removes cells that cannot host a
station (water, parks, steep slope, military areas, field-check failures), and recommends k sites with a
greedy coverage–score selection. Every recommendation comes with a reason card (score parts, why another
cell was not chosen, what would have to change, TKGM parcel link), a payback calculation, robustness
tests and an exportable decision record (GeoJSON / CSV / GPKG / PDF).

**Roles:** Analist (the flow above), Karar verici (answers the approval), Saha (field app, PWA with an offline
queue), Yönetici (admin). There is no investor role: the analyst works on the investor's behalf.

![Çankaya suitability map](docs/img/cankaya_uygunluk.png)

**Money calculation:** payback = investment / yearly net. Investment = device + installation (₺/kW × kW) + grid
connection; yearly net = sales − energy cost − upkeep share − rent. Empty boxes use the ready price list of the
charger type (Orta); visits per day are estimated from EPDK statistics, the cell's traffic / population /
competition and the district's socio-economic score (`finance_live` in the config).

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

Flow: log in (pseudonym + role, two separate KVKK boxes) → **İlçe** → **Veri** → **Yer seç** → **Gerekçe kartı**
(with the money panel) → **Güven ve onay**. Exports: GeoJSON / CSV / GPKG / PDF.

Optional services: `docker compose --profile worker up worker` (separate job worker, set `JOBS_INLINE=0`),
`docker compose --profile etl run --rm etl python -m pipeline.fetch_epdk --dry-run`.

Without Docker: PostgreSQL + PostGIS on localhost, `pip install -e "api[dev]"`, `make seed-local`,
`cd api && uvicorn sarjkarar.main:app`, `cd web && npm ci && npm run dev`.

## Single-file demo

`demo/sarjkarar-demo.html` is the whole app in one file. It opens by double-click on any computer (no server, no Docker), works offline (only the map base needs internet), and lets you use every screen and flow: login by role, Yer seç, plan, money panel with the 5 / 3 year fill, trust tests, submit / return / approve, field requests and checks. Answers for Çankaya's two windows are recorded from the real server; the money panel is computed live in the browser; writes are emulated in memory. Limits and how to regenerate it: [demo/README.md](demo/README.md).

## Fetching data from the sources
`make data` runs every fetch script with `--dry-run` (prints the plan, no network). A real run is
`python -m pipeline.fetch_epdk --date YYYY-MM-DD`. **EPDK allows about one call per day** (429 ERR-227):
the raw answer is cached in `data/raw/epdk/`. Scripts: `fetch_epdk`, `fetch_osm` (Geofabrik dump, not
Overpass), `fetch_worldpop`, `fetch_ocm` (full export; the seed has only 200 records), `fetch_seffaf`,
`build_slope` (Copernicus GLO-30). The layers on screen come from real runs of these (dates and record counts in
[DATA_LICENSES.md](DATA_LICENSES.md)); `make data` only prints the plan.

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
make e2e         # browser flow on a running stack (Playwright); screenshots of every screen
cd web && npx tsc -b --noEmit && npx vitest run    # types and web unit tests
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
- Traffic, electricity and land are approximations: KGM counts exist only within 400 m of a count point (389 cells of the demo
  window), elsewhere the road class, bus and metro distance stand in; transformer capacity is unknown (shown as "Başkent EDAŞ'a sor").
- Population is WorldPop (a model estimate); neighbourhood totals come from Şeffaf Ankara (year not stated).
- The seed's slope mask is coarse (~140 × 185 m); plans check slope at every pick and lock (ONB-09).
- OCM in the seed is cut at 200 records; backtests are indicative until `fetch_ocm` is run.
- Expert answers are 3 synthetic sample experts (`is_synthetic=true`) until real answers are collected.
- The money panel's prices are example price lists (sources in the config and in [docs/research](docs/research/)); a box left empty
  uses them, and the result is an estimate, not a saved decision, until **Kaydet** is pressed.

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
