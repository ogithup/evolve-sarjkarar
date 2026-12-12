# API contracts, sprint 1

Owner: Oğuz (`/api/`). Halil fills the data behind these, Ezgi calls them. A change to a shape here needs a note in the
PR and a heads-up in the team chat. All endpoints need `Authorization: Bearer <token>` unless said otherwise.
Roles: `analist`, `karar`, `uzman`, `saha`, `yonetici` (no investor role).
`status` fields: `ok`, `stub` (shape final, no data yet), `veri aranıyor` (source not loaded yet). Nothing is invented.

## Live now (this branch)

### GET `/criteria/meta`  (any logged-in role)
```json
{"criteria": [{"key": "trafik", "index": 0, "default_weight": 0.28, "name": "Trafik ≈", "unit": "...",
  "direction": "higher_better", "scored": true, "proxy": true, "formula": "...", "source": "...",
  "literature": "...", "status": "varsayim", "shown_not_scored": "..."}],
 "rival_ac_share": 0.0, "note": "..."}
```
Seven entries in the fixed order. `proxy: true` means "≈" in the UI (trafik, elektrik, arsa). `status`: `onayli | varsayim | dogrulanmadi | veri_yok`.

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
The grid does not read it yet (wired in week 2 with the advise endpoint).

### GET `/layers/parking_sites?bbox=lon0,lat0,lon1,lat1`
GeoJSON FeatureCollection of polygons from table `parking_site` (Halil loads it). `properties`: `id, kind, name, area_m2, source`.
`status`: `ok` or `veri aranıyor` while the table is empty.

### GET `/layers/contradictions?bbox=...`  (stub)
Empty FeatureCollection with `status: "stub"` until Halil lands excluded-cell vs station contradictions.

### GET `/assumptions?plan_id=` · PATCH `/assumptions/{id}`
List: `{statuses: [...], items: [{id, key, value, source, status, literature, tr_validated}]}`.
Patch body `{"status": "onayli"|"varsayim"|"dogrulanmadi"|"veri_yok", "literature"?: str}`; `onayli` also sets `tr_validated`.

### DELETE `/experts/{id}`
Soft delete (`expert.deleted_at`). The expert leaves `GET /experts` and the group weights. A `uzman` can delete only their own.

### POST `/survey` (no login) · GET `/survey/summary` (analist, uzman)
Body `{"consent": true, "respondent"?: str, "answers": {...}}` (≤ 40 keys). Without `consent: true` → 422.

### GET `/plans/{pid}/export?format=pdf`
Real PDF (`application/pdf`, WeasyPrint in the API image). If the PDF engine is missing the endpoint still answers with the HTML report.

## Stub (shape final, behaviour lands later)

### POST `/advise`  (analist), live on 14–15 Dec
Body `{"grid_id", "center"?: [lon, lat], "radius_m"?: 100..5000, "polygon"?: [[lon, lat], ...], "kw"?}`; needs `center`+`radius_m` or `polygon`.
Today: `{"status": "stub", "suggestions": [], "note": "..."}`. Planned `suggestions[]`: `{lonlat, score, cell, charger, why[], distance_m}`.

## Database (migration `0002`)
`assumption.status, assumption.literature` · `expert.deleted_at` · `field_check.price_tl_m2, field_check.observation` ·
tables `survey_response`, `station_ignore`, `parking_site`. Only Oğuz changes the schema; ask in the PR.

## Config
`config/defaults.yaml`: `criteria_meta` (texts for `/criteria/meta`), `finance` (inputs, null = unknown), `rival_ac_share`
(0 = demo, 0.3 recommended; AC-only public sites enter the `rakip` question), `charger_rule`.
