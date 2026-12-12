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
smallest index. Locks first, bans excluded. A lock obeys the hard rules (ONB-09): it is refused on a slope or
excluded cell and when it is closer than d_min to an earlier lock (`strict_slope: false` = demo behaviour).
Coverage = covered demand share. Years: picks spread over 3 years by order.

**Selection (MILP, `selection: milp`).** MCLP with PuLP + HiGHS, same objective as the greedy:
maximise α Σ_i x_i s_i / 100 + (1 − α) Σ_j y_j d_j / gain_max, with y_j ≤ Σ x_i over the sites that reach cell j,
Σ x_i ≤ k, and no two sites closer than d_min (cliques of cells inside a disc of diameter d_min, plus
Σ_{near i} x_j + 5 x_i ≤ 5). Locks are fixed. After `milp_time_limit_s` the better of the solver's sites and the
greedy sites is kept, so MILP is never worse than greedy. Robustness tests and what-if stay greedy: they run the
selection thousands of times.

**Comparison, Çankaya work window, k = 10, d_min = 1 km, 100 m cells (#20).** Same input for both
(`api/tests/fixtures/cankaya_w1_100m.json`); reproduce with `PYTHONPATH=api python tools/compare_selection.py`.
Times are from one laptop (Docker, Python 3.13) and will differ on another machine.

| α | method | coverage % | total score | objective | time | solver |
|---|---|---|---|---|---|---|
| 0.0 | greedy | 45.20 | 386.2 | 7.835 | 0.002 s | — |
| 0.0 | MILP | 46.24 | 399.8 | 8.015 | 61 s | optimal |
| 0.6 | greedy | 43.78 | 492.4 | 5.990 | 0.003 s | — |
| 0.6 | MILP | 43.44 | 500.5 | 6.015 | 15 s | optimal |
| 1.0 | greedy | 31.76 | 561.2 | 5.612 | < 0.001 s | — |
| 1.0 | MILP | 31.76 | 561.2 | 5.612 | 5 s | optimal |

At α = 0.6 (the default) MILP's objective is 0.4 % higher: it trades 0.34 points of coverage for 8 more points of
total score. At α = 0 it covers about one point more; with α = 1 both pick the same value. The greedy stays the
default because it answers in milliseconds and keeps parity with the demo.

**Robustness.** Monte Carlo 1,000 runs, w'_k = w_k exp(0.4 z), z ~ N(0,1) from mulberry32(42)
+ Box–Muller (`mc_mode: dirichlet` = Dirichlet(β w)); confidence = pick frequency with a 0.5 km
kernel. 7 tests: α curve, backup loss, one-at-a-time ±20 %, most sensitive criterion, d_min 0.8/1.2,
cell size 50/100/250 m, data noise (±10 %, 200 runs; similarity within 0.3 km and Jaccard).
Planned Structure additions: Morris screening (SALib), half-cell grid offset, minimal L1 weight
change for a cell to beat the weakest pick (`scipy.optimize.linprog`, HiGHS).

**Other.** Access within 0.8 km and Gini over neighbourhoods; TOPSIS; backtest with OCM
`DateCreated` / EPDK record order vs 300 random plans (mulberry32(99)); learn weights from A/B choices
(logistic fit pulled to equal weights); charger type rule (ONB-19).
