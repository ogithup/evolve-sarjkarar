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

## v2 screens: Yer seç · Gerekçe kartı · Güven  (#70–#73, live)

Levels (#70): each criterion is `az | orta | cok` (`Çok`/`çok` accepted). Weight = level number (Az 1, Orta 2, Çok 3)
divided by the sum, so the seven weights add up to 1 (2 × Çok, 3 × Orta, 2 × Az → %21 / %14 / %7). A criterion left
out counts as Orta; an unknown level or criterion → 422. "Varsayılana dön" = `GET /weights/group` (unchanged).

### POST `/yer-sec`  (analist: `plan:plan`)  ·  #71
```jsonc
// request ("levels" wins over "weights"; neither = all Orta)
{ "grid_id": "…", "cell_id": "AY-14", "radius_m": 1000, "count": 5, "levels": { "trafik": "cok", … } }
// answer
{ "status": "ok" | "empty", "reason": null | "…",            // empty: no eligible cell in the radius, list is []
  "weights": { "trafik": 0.214, … }, "weights_list": [7 floats], "levels": { … } | null,
  "cell": { "id": "AY-14", "index": 882, "mahalle": "Ayrancı Mah.", "score": 61, "lonlat": [lon, lat],
            "checks": { "eligible": true, "slope_ok": true, "not_excluded": true }, "mask": 0, "mask_reason": null },
  "radius_m": 1000, "count": 5, "min_spacing_m": 300,
  "suggestions": [ { "rank": 1, "cell_id": "AY-17", "cell": 885, "mahalle": "…", "score": 66, "score_exact": 65.8,
                     "dist_m": 230, "lonlat": [lon, lat], "charger": { "type": "DC", "kw": 120, "why": "main_road_traffic" },
                     "wait_place": { "kind": "market|avm|otopark|akaryakit|dinlenme", "label": "market", "dist_m": 90,
                                     "name": null, "source": "OSM" } | null,
                     "parts": { "trafik": 15, … }, "rules": [...], "polygon": {…} | null, "polygon_note": "…",
                     "confidence": 0.8 } ],
  "notes": [ … ], "operator_view": { "title", "disclaimer", "points": [{ "text", "consequence", "refs" }], "sources": [{ "n", "text", "url" }] } }
```
Thin wrapper over `POST /advise` (circle around the cell centre, `d_min` = `yer_sec.d_min_km` = 0.3 km, α = 1): the
best cells inside the radius, then **sorted by distance to the chosen cell** (`rank` follows that order).
`cell_id` is the cell name or the cell index as text; a cell outside the window → 422. `wait_place` is the nearest
OSM supermarket / mall / car park / fuel / service area (or a `parking_site` polygon) within `yer_sec.wait_search_m`.
`operator_view` texts come from `config/defaults.yaml › operator_view`: public sources, not an interview.

### GET `/cells/search?grid_id=…&q=AY-14 | ayranci`  (`plan:plan`)
`[{ "cell_id", "cell", "mahalle", "lonlat", "eligible" }]`, max 10. A cell name first, then neighbourhoods whose name
contains `q` (Turkish letters folded: `ayranci` finds Ayrancı), each as the cell nearest to its middle.

### "Planı kaydet" = POST `/plans` with `yer_sec`
Body: the usual `grid_id, weights` plus `"yer_sec": { …the /yer-sec request… }`. The plan's picks are the Yer seç
suggestions (`seq` = `rank`); `k` = their number, `d_min` 0.3, α 1. `GET /plans/{id}` then has
`yer_sec: { cell_id, cell, mahalle, lonlat, radius_m, count, levels, weights }` (null for old plans) and
`mc_job: null` (the Güven screen runs `/trust` instead). `POST /plans/{id}/replay` re-runs the same search.

### GET `/yer-sec/{plan_id}/suggestions/{rank}/checks`  (`plan:gerekce`)  ·  #72
```jsonc
{ "plan_id": 36, "rank": 1, "of": 5, "cell_id": "AY-17", "cell": 885, "mahalle": "…", "lonlat": [..], "score": 66,
  "dist_to_cell_m": 230, "chosen_cell_id": "AY-14", "tkgm_url": "https://parselsorgu.tkgm.gov.tr/…",
  "setup": { "type": "DC", "kw": 120, "why": "…", "rule": { "road_m": 40, "road_max_m": 300, "traffic": 0.74, "traffic_min": 0.6 },
             "checks": { "road_ok": true, "traffic_ok": true } },
  "hard_rules": { "slope_ok": true, "not_excluded": true, "spacing_ok": true, "spacing_min_m": 300 },
  "contributions": { "trafik": 15, … },                         // whole numbers, add up to "score"
  "operator_checks": [                                          // always these five keys, in this order
    { "key": "grid", "text": "en yakın trafo", "value_m": 180, "state": "ask", "note": "konum OSM, kapasite bilinmiyor", "ask": "Başkent EDAŞ" },
    { "key": "wait", "text": "bekleme yeri: market", "value_m": 90, "state": "ok", "limit_m": 300 },
    { "key": "rival", "text": "en yakın rakip DC", "value_m": 800, "state": "ok", "limit_m": 500 },
    { "key": "spacing", "text": "Öneri 2'ye", "value_m": 470, "rank": 2, "state": "ok", "limit_m": 300 },
    { "key": "park", "text": "park yerinin işgal riski", "value_m": null, "state": "unknown", "note": "veri aranıyor" } ],
  "why_cell_not_first": { "cell_id": "AY-14", "cell_score": 61, "best_rank": 1, "best_score": 66, "is_suggestion": false,
                          "main_diff": [["trafik", -3], ["market", -2]], "cell_rules": {…}, "mask_reason": null },
  "compare": { "rank": 2, "score": 58, "contributions": {…}, "diff": {…} } | null,   // "Öneri 2 ile karşılaştır"
  "money_notes": { "capex": { "text", "refs" }, "usage": {…} }, "checks_note": "…", "sources": [{ "n", "text", "url" }] }
```
`state`: `ok` | `warn` (over the limit in `config › yer_sec`) | `ask` (we know the place, not the capacity) | `unknown`
("veri aranıyor"). A plan not saved from Yer seç → 422; a rank that is not in the plan → 404. The money panel keeps
using `POST /finance/evaluate`; nothing is filled in.

**Selection rule (#94, replaces the best-score pick of #71):** the picked cell is suggestion 1 (`is_pick: true`) when it
is suitable: eligible and score ≥ `yer_sec.min_score` (40). Then the `count` suitable cells nearest to it, inside
`radius_m`, every suggestion ≥ 300 m from the others (so up to `count` + 1 rows). The answer adds `min_score`,
`cell.suitable`, `cell.reasons: [..]`; the reason card adds `is_pick`. `/trust` re-runs the same rule.

**Live preview (#96):** `count` is 1..15. The screen calls POST `/yer-sec` after every change (300 ms pause, the older
request aborted); it stores nothing. A plan is created only by POST `/plans` ("Planı kaydet").

### POST `/trust` `{ "plan_id": 36, "a"?: "trafik", "b"?: "nufus", "source"?: "ocm2023|ocm2025|epdk" }` → `{ job_id }`  ·  #73
Any `guven:*` role. Poll `GET /jobs/{job_id}`; cancel with `DELETE /jobs/{job_id}`. `result`:
```jsonc
{ "summary": ["Öneri 4 her denemede çıkıyor.", …],              // built only from the numbers below (core/trust.py)
  "robustness": { "tests": ["weights_40", "data_error", "cell_size", "scenario"], "runs": { … },
                  "thresholds": { "good": 0.85, "mid": 0.60 },
                  "sites": [ { "rank": 1, "rate": 0.96, "label": "guvenilir|orta|tartismali", "by_test": { "weights_40": 1.0, … },
                               "by_test_label": { "weights_40": "guvenilir", … }, "name": "Ayrancı (KB)" } ],
                  "counts": { "guvenilir": 2, "orta": 2, "tartismali": 1 } },
  "scenarios": { "a": "trafik", "b": "nufus", "a_label": "Trafik öncelikli", "b_label": "Nüfus öncelikli",
                 "sites": [ { "rank": 2, "a": true, "b": false } ], "a_count": 5, "b_count": 5, "common": 3, "different": 2,
                 "district": { "k": 10, "coverage": [0.40, 0.44], "access_800m": [0.93, 0.96], "access_before": 0.80, "gini": [0.10, 0.05] } },
  "backtest": { "source": "ocm2023", "k": 5, "later": 48, "hits": 4, "random_mean": 6.16, "better_than_random": false,
                "note": "…", "picks_lonlat": [..], "later_lonlat": [..] },
  "operator": [ { "rank": 1, "grid": null, "wait": true, "rival": true, "spacing": true, "park": null } ],   // null = no data
```
`scenario` (#87): `trust.scenario_steps` weight sets from preset A to preset B; `name` = neighbourhood without
"Mah.", a repeated one with its compass direction from the first.
Robustness re-runs the Yer seç pick (same cell, radius, count, 300 m) `trust.weight_runs` times with every weight
× U(0.6, 1.4), `trust.noise_runs` times with criterion values × (1 + 0.10 N(0,1)), and once on each other cell size
(50 / 250 m). A suggestion "comes back" when a new pick is within `trust.keep_km` (150 m; 350 m for another cell
size). `rate` = comebacks / runs over all tests; labels use `reliability.good / mid` (0.85 / 0.60). Scenarios: the
same search with the two presets' levels; `district` = the old `/scenarios/compare` numbers (10-site district plan).
Backtest = the old `/backtest` logic, district-wide. A plan not saved from Yer seç, or a preset without levels → 422.

**First site (Güven ve onay):** the job result adds `first: {basis: "money"|"score", final, runs, order: [rank..],
sites: [{rank, win_rate, percent, mean_score}], close, close_margin, money_missing, money_at}`. In the weights, data and
scenario runs (about 101; not cell size) the suggestions that stayed in the list are ranked: by the saved money values
(`money.choose` rule, values moved ±`trust.money_span`) when every suggestion has them, else by score
(`basis: "score"`, `final: false`). `win_rate` = runs won / runs with a winner; `percent` adds up to 100 (largest
remainder); `order` = percent, then mean score, then smaller number; `order[0]` is the first site. `close` = the top two
percents differ by less than `trust.close_margin`. `money_at` = when each suggestion's values were saved: if they differ
from the plan's saved values now, the screen says the values changed. The robustness rates are unchanged.

### GET `/scenarios/presets`
Without `w` (new): `[{ "key": "trafik", "label": "Trafik öncelikli", "levels": {…}, "weights": [7] }]` for presets with
levels (`trafik`, `nufus`, `esit` = "Dengeli"). With `w=` (old screens): unchanged `{key: {name, weights}}`, plus
`levels` where the preset has them. `/scenarios/compare`, `/backtest`, `/plans/{pid}/tests`, `/advise` are unchanged.

## Database (migration `0002`)
`assumption.status, assumption.literature` · `expert.deleted_at` · `field_check.price_tl_m2, field_check.observation` ·
tables `survey_response`, `station_ignore`, `parking_site`. Only Oğuz changes the schema; ask in the PR.

## Config
`config/defaults.yaml`: `yer_sec` (300 m, radii, waiting / rival limits), `trust` (Güven runs, seed), `operator_view`
(public-source texts and their sources), `scenarios.*.levels`; `criteria_meta` (texts for `/criteria/meta`), `finance` (inputs, null = unknown), `rival_ac_share`
(0 = demo, 0.3 recommended; AC-only public sites enter the `rakip` question), `charger_rule`.

## POST /finance/evaluate-batch (live money panel, proposal 24 Dec 2026)

Prices every suggestion of a saved Yer seç plan with the same typed inputs. Role: as `GET /yer-sec/{pid}/suggestions/{rank}/checks`.

```json
{ "plan_id": 95, "inputs": { "capex_per_kw_tl": 16700, "grid_connection_tl": 600000, "tariff_tl_per_kwh": 12.4,
  "energy_cost_tl_per_kwh": 6.1, "kwh_per_session": 29, "opex_share_of_capex": 0.1, "discount_rate": 0.1, "site_area_m2": 50,
  "sessions_per_day": null, "rent_tl_per_m2_year": null }, "ranks": null }
```

`sessions_per_day` left out = per cell (`sockets × base_per_socket × k_cell × k_ses`); `rent_tl_per_m2_year` left out = median of
the district's rent notices. Answer: `items[]` with `rank, cell, type, kw, demand{sessions_per_day, k_cell, k_ses, sockets, base, used, mode},
result` (same shape as `/finance/evaluate`, plus `rent_year_tl`), `range{kotu, orta, iyi}` (payback with the scenario examples),
`top_driver{input, move, low, high}`; and `district, ses, rent, scenarios, assumptions`. Coefficients: `config/defaults.yaml › finance_live`
(assumptions until station sales data is known).

## Güven ve onay + pin warnings (24 Dec 2026)

- `POST /yer-sec` suggestions carry `trafo_m`, `rival_m`, `wait_m` and `warnings: [{level: "r"|"o", code, value}]`;
  the answer carries `warn_limits` (config `yer_sec`: trafo_search_m, trafo_warn_m, min_score, edge_margin, rival_ok_m,
  wait_ok_m + `yer_sec.warnings`: payback_warn_y, payback_bad_y, robust_drop, demote_serious).
  Codes: `grid_far` (r), `grid_mid`, `edge`, `rival_near`, `wait_far` (o). Money (`payback_long`, `never` r; `payback_mid` o)
  and robustness (`debated` o) are added in the browser (web/src/lib/warnings.ts). Suggestions are never reordered.
- `GET /yer-sec/{pid}/warnings` → `{plan_id, limits, items: [{rank, trafo_m, rival_m, wait_m, warnings}]}`.
- Plan review, kept in `plan_run.params` (no migration): `plan.review = {state: taslak|gonderildi|onaylandi|geri_gonderildi,
  note, reason, at, by, money_inputs, history}`, `plan.trust_job = {id, at, role}` (last POST /trust), `plan.field_request = [seq]`.
- `POST /plans/{pid}/submit {note, money_inputs}` (analyst), `POST /plans/{pid}/return {reason}` (decision maker, reason required),
  `POST /plans/{pid}/field-request {seq}` (analyst; the site goes to the top of `GET /field/tasks`, `requested: true`).
- `POST /plans/{pid}/approve` now refuses (422) when a suggestion breaks a hard rule (slope, excluded area, 300 m).
- `GET /plans/{pid}` adds `field: [{seq, site_ok, ..., checked_at}]`.

## Money per suggestion, "Hangisi kurulmalı?", decision maker (24 Dec 2026)

- POST `/finance/evaluate-batch` takes `per_rank: { "<seq>": {inputs} }`; a suggestion's own values replace `inputs` for it.
  Every item now has `own_inputs`, `auto_sessions`, `score`, `neighbourhood`.
- PUT `/plans/{id}/money` `{ seq, inputs, scenario? }` (`plan:plan`, analyst only): saves ONE suggestion's money values in
  `plan_run.params.money[seq]` (no migration). Empty `inputs` removes them. Answers like GET.
- GET `/plans/{id}/money` (`plan:gerekce`, `guven`): `{ saved, items (batch over the saved values), choice }`.
  `choice = { rank, final, missing, never, ranking, payback_years, npv_tl, runner_up, tie, rule }`: shortest payback wins;
  paybacks closer than `finance_live.choose.tie_years` (0.5) are equal, then higher NPV, then higher score. `final` only when
  every suggestion has saved, complete values. `GET /plans/{id}` carries `money_saved: [seq]`.
- Güven ve onay: 8 checks (Varsayımlar taken out). "İlk kurulacak yer" = `choice.ranking`, with suggestions the tests call
  tartışmalı or with a ciddi mark moved back (web/src/lib/guvenonay.ts `firstSite`); without saved money the score order.
  The note to the decision maker is prefilled with three sentences (`decisionNote`); the analyst can edit it.
- Decision maker: a bell in the header lists plans in `gonderildi` with the analyst's note; Güven ve onay and Gerekçe open the
  plan sent last (`review.at`) unless one was opened from the bell.
- Roles: `uzman` removed from `auth.ROLES` / `PERM` and from the web. Stored expert answers stay and still make the group
  AHP weights (analyst keeps the `onem` permission for that).
