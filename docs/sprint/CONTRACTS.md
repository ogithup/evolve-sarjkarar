# API contracts, sprint 1

Owner: Oğuz (`/api/`). Halil fills the data behind these, Ezgi calls them. A change to a shape here needs a note in the
PR and a heads-up in the team chat. All endpoints need `Authorization: Bearer <token>` unless said otherwise.
Roles: `analist`, `karar`, `uzman`, `saha`, `yonetici` (no investor role).
`status` fields: `ok`, `stub` (shape final, no data yet), `veri aranıyor` (source not loaded yet). Nothing is invented.

## Live now (this branch)

### GET `/criteria/meta`  (any logged-in role)
```json
{"criteria": [{"key": "trafik", "index": 0, "default_weight": 0.28, "name": "Trafik ≈", "unit": "...",
  "direction": "higher_better", "scored": true, "proxy": true,
  "topic": "access", "color": "#E4570F", "description": "...", "state": "aktif", "formula": "...", "source": "...",
  "literature": "...", "status": "varsayim", "shown_not_scored": "..."}],
 "rival_ac_share": 0.0, "note": "..."}
```
Seven entries in the fixed order. `proxy: true` means "≈" in the UI (trafik, elektrik, arsa). `status`: `onayli | varsayim | dogrulanmadi | veri_yok` (was the assumption checked).
`topic`: `people | access | demand | infra | rivals | money`. `color`: fixed hex per criterion. `state`: `aktif | veri aranıyor`.

### POST `/finance/evaluate`  (analist, karar)
Body: `{"kw": 120, "capex_per_kw_tl"?, "grid_connection_tl"?, "land_tl_per_m2"?, "site_area_m2"?, "tariff_tl_per_kwh"?,
"energy_cost_tl_per_kwh"?, "opex_share_of_capex"?, "sessions_per_day"?, "kwh_per_session"?, "years"?, "discount_rate"?}`.
Fields left out fall back to `config/defaults.yaml › finance` (all `null` today). Answer:
`{kw, years, land_included, capex_tl, annual_kwh, revenue_tl, net_year_tl, payback_years, npv_tl, irr, note?, missing, status}`.
Anything that cannot be computed is `null` and `missing` names the inputs: show "veri aranıyor", never zero.
`status`: `tam | kısmi | veri aranıyor`.

### Charger type, rule v2  (inside `GET /grid/{gid}/cell/{cell}` and `GET /plans/{pid}/explain/{cell}` → `charger`)
`{"current": "DC"|"AC", "kw": 120, "why": "main_road_traffic"|"local_stop", "inputs": {"road_km", "traffic"},
"rule": {"road_km_max", "traffic_min", "dc_kw", "ac_kw"}, "checks": {"road_ok", "traffic_ok"}}`.
`current`, `kw`, `why` are unchanged; the other three are new and show which test failed.

### POST `/stations/{id}/ignore`  (analist)  ·  DELETE `/stations/{id}/ignore?plan_id=`
Body `{"plan_id"?: int, "reason"?: str}` → `{station_id, plan_id, ignored, reason}`. Stored in `station_ignore`.
`id` is the EPDK record number (`seq` of the station layer). An ignored station leaves the `rakip` criterion (and the
existing-supply side of the access figures). Without `plan_id` the mark holds for every grid built afterwards; with
`plan_id` only when `POST /grid` is asked for that plan. The client must request the grid again after a change.

### `POST /grid` additions
Request: optional `plan_id`. Answer: `ignored_stations: [seq, ...]`. The list is part of `grid_id`, so a saved plan
replays with the same list even if marks change later. With an empty list the grid and its id are as before.

### GET `/plans/{pid}/ignored`  (analist, karar)
`{plan_id, applied: [seq, ...], items: [{station_id, plan_id, reason, created_at}]}`; `applied` is what the saved grid left out.

### GET `/layers/parking_sites?bbox=lon0,lat0,lon1,lat1`
GeoJSON FeatureCollection of polygons from table `parking_site` (Halil loads it). `properties`: `id, kind, name, area_m2, source`.
`status`: `ok` or `veri aranıyor` while the table is empty.

### GET `/layers/contradictions?bbox=...`  (stub)
Empty FeatureCollection with `status: "stub"` until Halil lands excluded-cell vs station contradictions.

### GET `/assumptions?plan_id=` · PATCH `/assumptions/{id}`
List: `{statuses: [...], items: [{id, key, value, source, status, literature, tr_validated}]}`.
Patch body `{"status": "onayli"|"varsayim"|"dogrulanmadi"|"veri_yok", "literature"?: str}`; `onayli` also sets `tr_validated`.
Each item also has `state` and `evidence` (= `literature`); the list has `states` and `counts` per state.

### PUT `/assumptions/{id}`  (analist, karar)
Body `{"state": "dogrulandi"|"henuz"|"celisiyor", "evidence": str}` (ONB-01: validated in Turkey / not yet /
contradicted; `evidence` is the proof or the next step, required). Stored on the same row: `dogrulandi` = status
`onayli`, `celisiyor` = `dogrulanmadi`, `henuz` = `varsayim` or `veri_yok`. Answer: the item.

### DELETE `/experts/{id}`
Soft delete (`expert.deleted_at`). The expert leaves `GET /experts` and the group weights. A `uzman` can delete only their own.

### POST `/survey` (no login) · GET `/survey/summary` (analist, uzman)
Body `{"consent": true, "respondent"?: str, "answers": {...}}` (≤ 40 keys). Without `consent: true` → 422.
Criterion answers are either `answers.<key>` (true/false or a rating 1..5) or `answers.criteria: [key, ...]`
(ticked criteria); anything else under a criterion key → 422. Other keys are stored and not counted.

### GET `/survey`  (analist, uzman)
`{responses, status, criteria: [{key, name, count, ratings: {"1": n, ..., "5": n}}]}`: `count` = responses that
named the criterion. `status: "veri aranıyor"` while there is no response.

### GET `/experts`  (addition)
Every expert has `profile` and `answered_at` (ISO date of the latest answers, `null` before the first).

### GET `/plans/{pid}/export?format=pdf`
Real PDF (`application/pdf`, WeasyPrint in the API image). If the PDF engine is missing the endpoint still answers with the HTML report.

### POST `/advise`  (analist)
Body: `grid_id` and either `center: [lon, lat]` + `radius_m: 100..5000` or `polygon: [[lon, lat], ...]` (≥ 3).
Optional: `count` 1..20 (default 3) · `site` `rent|buy|have` · `type` `ac|dc|auto` · `budget_min`, `budget_max` (TL) ·
`finance` (the fields of `/finance/evaluate` except `kw`) · `kw` · `weights` (default: group AHP) · `d_min` · `alpha`
(1 = score only, the default).

Answer:
```json
{"status": "ok", "grid_id": "...", "weights": [], "warnings": [],
 "area": {"type": "circle|polygon", "cells": 0, "eligible_cells": 0, "clipped": false},
 "requested": 3, "d_min": 1.0,
 "suggestions": [{"rank": 1, "cell": 0, "name": "Emek Mah. · BC-35", "neighbourhood": "Emek Mah.", "lonlat": [0, 0],
   "score": 65.0, "distance_m": 240, "parts": [7 integers], "charger": {}, "why": ["Trafik ≈: 16 puan"],
   "rules": [{"key": "slope|excluded|spacing", "label": "...", "ok": true}], "money": {}, "confidence": 0.99}],
 "better_outside": null,
 "budget": {"min_tl": 0, "max_tl": 0, "total_capex_tl": null, "within": null, "basis": "kurulum", "status": "veri aranıyor"},
 "notes": [], "note": ""}
```
`charger` is the rule v2 object (`why: "user_choice"` when `type` forced it); `money` is the `/finance/evaluate` answer.
`better_outside` (when a cell outside the area is ≥ 5 points ahead of the best one inside, or nothing is inside):
`{cell, name, neighbourhood, lonlat, score, distance_m, why, gain}`.
Every point (`suggestions[]` and `better_outside`) has `lonlat` (the pin), `rules`, `polygon` and `polygon_note`.
`polygon` is `{id, kind, name, area_m2, source, geometry}` from `parking_site` when one within `advise.snap_near_m`
(150 m) obeys the rules; else `null`, the pin is the cell centre and `polygon_note` says why.
Limits: the search never leaves the 6.4 × 5.2 km work window ("tüm ilçe" = the whole window; `clipped` says when the
area reaches outside). No rent data: with
`site: "rent"` the rent is not in the money figures. `budget` compares set-up cost only.

### POST `/plans/pareto`  (analist)  ·  OFR-07
Body: `grid_id, weights` and optionally `k, d_min, locks, bans, step` (0.05..0.5, default 0.1).
`{grid_id, weights, selection, warnings, points: [{alpha, coverage, mean_score, picks: [cell], efficient}]}` for
α = 0 … 1. `coverage` is a share (0..1) like in `/plans/preview`; `efficient` = no other α is at least as good on
both numbers and better on one.

### `/plans/preview` and `/plans` additions
`selection: "greedy"|"milp"` (config switch) and `solver: {status, gap}` for MILP (`optimal | feasible |
greedy_fallback`). Locks now obey all hard rules: `refused_locks` plus the warnings `lock_on_slope_refused`,
`lock_on_excluded_refused`, `lock_too_close_refused`.

## Database (migration `0002`)
`assumption.status, assumption.literature` · `expert.deleted_at` · `field_check.price_tl_m2, field_check.observation` ·
tables `survey_response`, `station_ignore`, `parking_site`. Only Oğuz changes the schema; ask in the PR.

## Config
`config/defaults.yaml`: `criteria_meta` (texts for `/criteria/meta`), `finance` (inputs, null = unknown), `rival_ac_share`
(0 = demo, 0.3 recommended; AC-only public sites enter the `rakip` question), `charger_rule`.
