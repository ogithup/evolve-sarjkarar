# Backtest investigation (known defect 2)

**Question.** The README said: "4 hits for the model against 4.5–6.2 for random picks. Investigate and report as it is."

**Short answer.** That number is one window (Çankaya, window 0), and it is the worst case: the window is so dense that
random picks hit by chance. Over all 51 usable window × source runs the model finds **193 later stations against 117
expected for random picks (1.65 ×)** and beats the random mean in **37 of 51** runs. The score separates "near a later
station" from "not near" with a mean AUC of **0.68** (above 0.5 in 49 of 51 runs). The backtest is not broken; it is a
weak, noisy test in dense windows. One criterion works against it: `rakip`.

Reproduce: `docker exec sarjkarar-api-1 python /tmp/backtest_probe.py [W0|rakipsiz]` after
`docker cp tools/backtest_probe.py sarjkarar-api-1:/tmp/`. Full table: `docs/sprint/backtest_probe_output.txt`.
Setup: default weights W0, k = 5, hit radius 0.5 km, d_min 1 km, α 0.6, 300 random trials, sources `epdk`
(record number ≤ 8 500) and `ocm2023`, three work windows per district, only runs with ≥ 5 later stations.

## What the numbers say

| Check | Result |
|---|---|
| Model hits / random expected, all runs | 193 / 117.3 |
| Runs where model > random mean | 37 of 51 |
| Çankaya window 0 (the reported case) | model 4, random 4.5 (epdk) and 6.2 (ocm2023): 35–48 later stations, 52–64 % of eligible cells lie within 0.5 km of one, so almost any pick scores |
| Çankaya window 2 | model 16 vs random 7.4 (epdk), 12 vs 9.4 (ocm2023) |
| Mean AUC of the total score | 0.679 |
| Mean AUC per criterion | trafik 0.66 · nufus 0.59 · market 0.67 · anayol 0.69 · elektrik 0.59 · **rakip 0.43** · arsa 0.55 |
| Later stations vs old DC | median distance to the nearest old DC 1.76 km; a random eligible cell 2.03 km |

## Findings

1. **The test is weakest where the question is most interesting.** With k = 5 and a 0.5 km radius, five disks cover about
   4 km² of a 33 km² window. If 40 later stations sit in 55 % of the eligible area, random picks already hit 4–6 of them.
   Hits out of k picks saturates in dense windows. A lift figure (hits ÷ random mean) with a bootstrap interval would
   be fairer than a bare hit count. Not changed here: it needs a UI decision (Ezgi) and a wording decision (team).
2. **`rakip` is anti-predictive (AUC 0.43, above 0.5 in 5 of 51 runs).** The criterion rewards distance from existing
   public DC stations. Real operators clustered near existing ones (later stations are *closer* to old DC than a random
   cell is). This is a modelling choice inherited from the demo (parity), so the default weight and formula are unchanged.
   Setting its weight to 0 and renormalising gives 188 hits instead of 193: no gain in this test, because the greedy
   plan is driven by demand coverage, so this is a note for the report, not a fix.
3. **`nufus` (0.59) and `arsa` (0.55) are weak or mixed** in dense city windows; `trafik`, `market`, `anayol` carry the signal.
4. **Data caveat that cannot be fixed in code.** `epdk` "old" means record number ≤ 8 500, an estimate of end-2023
   (EPDK publishes no dates). `ocm2023` uses the date a record was added to Open Charge Map. Both are proxies for
   "built before / after". The window must show this note (it does: `res.note`).
5. **Weights.** The API run uses the group AHP weights, this probe uses W0; the hit counts differ by 0–1 per window.

## Recommendation for the report

Quote the pooled figure with its definition (193 of 117 expected, 51 runs, k = 5, 0.5 km), name Çankaya window 0 as a
dense case, and state that `rakip` points the wrong way for a backtest of existing operators' choices. Do not claim the
backtest "validates" the model: it shows the score is better than random on average and says nothing about profitability.
