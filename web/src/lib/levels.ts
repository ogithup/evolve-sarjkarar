/** Az / Orta / Çok importance (#70, #75). Same rule as api/sarjkarar/core/levels.py: Az 1, Orta 2, Çok 3,
 *  divided by their sum. Used for the instant map preview; the server computes the same weights. */
import { CRITERIA } from './criteria';
import type { Level } from '../store/app';

export const LEVELS: Level[] = ['az', 'orta', 'cok'];
const N: Record<Level, number> = { az: 1, orta: 2, cok: 3 };

export function levelWeights(levels: Partial<Record<string, Level>>): number[] {
  const v = CRITERIA.map(k => N[levels[k] ?? 'orta']);
  const s = v.reduce((a, b) => a + b, 0);
  return v.map(x => x / s);
}

/** The nearest level of each weight, for the first click after "Varsayılana dön" (group AHP weights):
 *  clearly above the mean = Çok, clearly below = Az. */
export function levelsFromWeights(w: number[]): Record<string, Level> {
  const mean = 1 / CRITERIA.length;
  return Object.fromEntries(CRITERIA.map((k, q) => [k, w[q] >= mean * 1.25 ? 'cok' : w[q] <= mean * 0.75 ? 'az' : 'orta'])) as Record<string, Level>;
}

export const MAX_COUNT = 15;
/** "Öneri sayısı" (#96): the nearest valid count; an empty or unreadable box keeps the last one. */
export function clampCount(text: string, last: number): number {
  const n = text.trim() === '' ? NaN : Number(text);
  return Number.isFinite(n) ? Math.min(MAX_COUNT, Math.max(1, Math.round(n))) : last;
}

export const pct = (w: number) => '%' + Math.round(w * 100);
