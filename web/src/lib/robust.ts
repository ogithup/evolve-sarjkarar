// Reading the robustness results on the test screen. The limits mirror config/defaults.yaml
// (reliability: good 0.85, mid 0.60) and the pass line of the data-noise test (similarity >= 0.70).

export const RELIABILITY = { good: 0.85, mid: 0.6 };
export const NOISE_PASS = 0.7;

export type Rel = 'good' | 'mid' | 'low';

/** Class of a site by the share of runs that kept it (same names as the server's Monte Carlo labels). */
export function relLabel(rate: number): Rel {
  return rate >= RELIABILITY.good ? 'good' : rate >= RELIABILITY.mid ? 'mid' : 'low';
}

export type NoiseSite = { seq: number; kept: number; n: number; rate: number; label: Rel };

/** One row per site of the plan: in how many of the n disturbed plans a site lay within the tolerance of it. */
export function noiseSites(kept: number[] | undefined, n: number): NoiseSite[] {
  if (!kept || !(n > 0)) return [];
  return kept.map((k, q) => ({ seq: q + 1, kept: k, n, rate: k / n, label: relLabel(k / n) }));
}

export function noisePasses(sim: number): boolean {
  return sim >= NOISE_PASS;
}
