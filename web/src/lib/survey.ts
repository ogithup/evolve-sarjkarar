import { CRITERIA } from './criteria';

/** ONB-03: share of each criterion among the survey's ticks, in CRITERIA order, so it can sit beside the
-  experts' AHP weights. The survey never feeds the weights; null while there is no answer at all. */
export function surveyShares(rows: { key: string; count: number }[] | undefined): number[] | null {
  if (!rows) return null;
  const by = new Map(rows.map(r => [r.key, Math.max(0, Number(r.count) || 0)]));
  const total = CRITERIA.reduce((s, k) => s + (by.get(k) ?? 0), 0);
  if (total <= 0) return null;
  return CRITERIA.map(k => (by.get(k) ?? 0) / total);
}
