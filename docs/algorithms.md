# Algorithms (as in demo v10; constants in `config/defaults.yaml`)

**AHP.** 21 pairs on the Saaty scale (1, 3, 5, 7, 9 and reciprocals) → 7 × 7 matrix A.
Weights: row geometric mean, normalised (`ahp_method: eigen` = principal eigenvector).
λ_max = mean_i (A w)_i / w_i, CI = (λ_max − 7) / 6, CR = CI / 1.32; consistent if CR < 0.10.
Group: element-wise geometric mean of the experts' matrices, then AHP. Agreement: Kendall W.

**Criteria.** For each cell centre: traffic (KGM counts, road class), population (WorldPop),
shops (POI kernel), main road exp(−d / s) (`distance_fn: fuzzy` = linear μ(d) with a, b),
electricity (substation distance), competition min(1, d_DC / 1.5 km) (ONB-08 mixes AC with
`rival_ac_share`), land (land-use proxy). Each is min–max normalised over the cells inside the district.
Missing layer (ONFR-07): the criterion's weight is 0, the others are renormalised, `warnings[]`.

**Score.** s_i = el_i · round(100 · Σ_k w_k x_ki); el = inside district and no mask
(1 water, 2 green, 3 slope > 15 %, 4 field check failed, 5 military/airport/cemetery,
6 within 1 km of a public DC if `mask_near_dc_km`).

**Selection (greedy, k sites).** Demand d_i = 0.5 pop + 0.3 shops + 0.2 traffic (normalised).
At each step pick the eligible cell, at least d_min from earlier picks, that maximises
α · gain_i / gain_max + (1 − α) · s_i / 100, where gain is uncovered demand within 0.6 km; ties →
smallest index. Locks first (refused on slope cells, ONB-09), bans excluded. Coverage = covered
demand share. Years: picks spread over 3 years by order.

**Robustness.** Monte Carlo 1,000 runs, w'_k = w_k exp(0.4 z), z ~ N(0,1) from mulberry32(42)
+ Box–Muller (`mc_mode: dirichlet` = Dirichlet(β w)); confidence = pick frequency with a 0.5 km
kernel. 7 tests: α curve, backup loss, one-at-a-time ±20 %, most sensitive criterion, d_min 0.8/1.2,
cell size 50/100/250 m, data noise (±10 %, 200 runs; similarity within 0.3 km and Jaccard).
Planned Structure additions: Morris screening (SALib), half-cell grid offset, minimal L1 weight
change for a cell to beat the weakest pick (`scipy.optimize.linprog`, HiGHS).

**Other.** Access within 0.8 km and Gini over neighbourhoods; TOPSIS; backtest with OCM
`DateCreated` / EPDK record order vs 300 random plans (mulberry32(99)); learn weights from A/B choices
(logistic fit pulled to equal weights); charger type rule (ONB-19).
