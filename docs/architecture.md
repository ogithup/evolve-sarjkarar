# Architecture (v0)

```
 web (React + MapLibre, :5173) ──HTTP/JSON──▶ api (FastAPI, :8000) ──▶ PostgreSQL 18 + PostGIS 3.6
   screens 1–12, i18n/tr.json                 routers/ (auth, areas, decision,     store: EPSG:4326
   slider preview w·X in the browser          plans, field)                        source_run, data_snapshot
   PWA field queue (IndexedDB)                services/ (window, grids, planning,  plan_run, weight_set,
                                              exporting, admin)                    assumption, plan_grid, job
                                              core/  ← pure Python, no I/O
                                                ahp, score, plan, grid, robust,
                                                explain, equity, backtest, learn
   worker (python -m sarjkarar.worker) ── polls the job table (MC 1000 + 7 tests, what-if, refresh)
   pipeline/ (etl profile) ── seed_from_demo, fetch_* scripts → PostGIS
```

| Layer (Planned Structure) | Here |
|---|---|
| 1 Data sources | EPDK, OSM (Geofabrik), WorldPop, OCM, Şeffaf Ankara, Copernicus DEM, KGM, HGM |
| 2 Data / ETL | `pipeline/` → PostGIS tables with `source_run_id`; `data_snapshot` per refresh |
| 3 Decision core | `api/sarjkarar/core/` (AHP, WLC, greedy selection, robustness, explanations) |
| 4 Services | `api/sarjkarar/services/` + routers; job queue on the `job` table (`FOR UPDATE SKIP LOCKED`) |
| 5 Presentation | `web/` (React, MapLibre); PWA field screen |

Frames: data is stored in EPSG:4326; each 6.4 × 5.2 km window is computed in EPSG:5255 (TM33) metres
(`compute_frame: epsg5255`). `demo_local` reproduces the demo's own km plane for parity tests.

Grids are stateless: `grid_id` encodes district, centre, cell size, frame, data snapshot, offset and
masks, so any plan can be rebuilt exactly (replay). An approved plan's grid is also frozen to
`data/plan_grids/<id>.npz` (`plan_grid`).

Roles (demo PERM): analist (screens 1–11), karar (6, 8, 10: approve), uzman (3: AHP form),
saha (12: field checks), yonetici (1, 9 + source refresh, new district). No investor role.
