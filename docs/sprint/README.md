# Sprint 1: 7–18 December 2026

Goal: the Planned Structure and the Netcad feedback (ONB-01 … ONB-22) work end to end in the UI.
Checkpoints: **Fri 11 Dec** (map and data), **Fri 18 Dec** (recommendation flow, release candidate).

**No new role.** The analyst works on behalf of the investor: area on screen 1, investment inputs and nearby suggestions on screen 5,
charger setup and money figures on screen 6. The decision maker sees screen 6 and approves. ONB-16 is therefore met only in part.

## Branches and file ownership
Change only your own paths. For anything else, open an issue.

| Branch | Owner | Paths |
|---|---|---|
| `oguz/s1-yapi` | Oğuz (structure) | `api/sarjkarar/{core,schemas,templates}/`, `routers/{plans,decision,auth,advise}.py`, `services/{planning,grids,exporting}.py`, `models.py main.py auth.py jobs.py db.py settings.py`, `api/migrations/`, `api/tests/{unit,parity,api}/`, `config/defaults.yaml`, `docker-compose.yml`, `Makefile`, `.github/`, `.env.example`, `api/Dockerfile`, `api/pyproject.toml`, `tools/` |
| `halil/s1-veri` | Halilhan (data) | `pipeline/`, `api/sarjkarar/data/`, `routers/{areas,field,stations}.py`, `services/{layers,window,frames,admin}.py`, `api/tests/data/`, `config/licences.yaml`, `config/districts/`, `DATA_LICENSES.md` |
| `ezgi/s1-ui` | Ezgi (UI) | all of `web/` |

## Rules
1. Database schema and models are Oğuz's only. Migration 0002 (day 1) covers the fields known for this sprint.
2. Request and response shapes live in `docs/sprint/CONTRACTS.md` (day 1, with stub endpoints), so the UI does not wait for data.
3. Every morning: `git fetch && git merge origin/main`. Merge days: 7, 9, 11, 16, 18 Dec. Order: structure, data, UI.
4. No merge while CI is red. Before committing: `ruff check` (API, pipeline), `tsc` and `vitest` (web).
5. A value that has no real source is shown as "veri aranıyor" and is not scored. Nothing is made up.

## Tasks by day
| Day | Oğuz | Halilhan | Ezgi |
|---|---|---|---|
| Mon 7 | Skeleton PR: migration 0002, stub endpoints, CONTRACTS.md, source mounts in Docker | Check the seed file for everyone; real EPDK fetch (1 call a day) | Attribution box, header wrap, AHP clipping; criterion colours; full-screen map shell |
| Tue 8 | Criterion metadata endpoint; AC rivals (`rival_ac_share`), parity kept | Load EPDK AC/DC sockets; full OCM | Base map picker, grouped layer panel (survey goes out) |
| Wed 9 | `finance.py` + tests; charger rule v2 | 30 m slope | Layer colours, legends with units, 1 ha note, area measure |
| Thu 10 | PDF export (returns HTML today); backtest investigation | OSM tag filter + load; parking / parcel / building polygons | DC/AC cluster ring, filter, "stations on top" |
| Fri 11 | Merge, end-to-end run, week 1 demo | Excluded-cell vs station contradictions; data tests | Station card v2, back / next buttons |
| Mon 14 | `/advise`: area and radius (ONB-18) | Field results: price, observation; ignore endpoint | Area drawing on screen 1; investment inputs on screen 5 |
| Tue 15 | Snap to site (ONB-17), better place outside, hard rules | Socio-demographic data, or why not | Screen 5: radius, suggestion list, pins and polygons |
| Wed 16 | MILP + comparison; Pareto endpoint | Land / rent source and load | Screen 6: charger setup, money panel, TKGM button |
| Thu 17 | Assumption status, delete expert, survey endpoint, Hypothesis tests. **Feature freeze** | Şeffaf Ankara fetch; licences; backtest on full data | Experts and survey, assumptions table, Pareto chart |
| Fri 18 | Final merge, README, tag `v0.1-rc` | Final snapshot; clean install test | Accessibility and mobile pass |

Team tasks: visit at least 2 stations (12–13 Dec), EV owner survey (from 8 Dec), at least one more expert.

Cut order if behind: Pareto chart, MILP, socio-demographic data, survey chart.

## Known defects to close
1. PDF export returns HTML (no Chromium in the API image).
2. Backtest: 4 hits for the model against 4.5–6.2 for random picks. Investigate and report as it is.
3. Attribution box covers small maps; header wraps at 1440 px; AHP form clips its right column.
4. No source mounts in Docker; two web test files cannot find the fixtures inside the container.
5. Test experts stay in the list; there is no delete.
6. `fetch_osm`, `fetch_seffaf`, `build_slope` stop before loading; `fetch_epdk`, `fetch_ocm`, `fetch_worldpop` were never run against the real source.
