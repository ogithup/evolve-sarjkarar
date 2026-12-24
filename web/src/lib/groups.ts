/** "Neye önem veriyorsun?" in three groups (draft 24 Dec 2026): Müşteri / Kurulum / Kazanç, a balanced start (all Orta)
 *  and one sentence on what changed against that start. Pure helpers, unit tested. The weights themselves stay
 *  levels.ts: Az 1, Orta 2, Çok 3, divided by their sum. */
import { t } from '../i18n';
import { CRITERIA } from './criteria';
import { levelWeights } from './levels';
import type { Level } from '../store/app';

export type Levels = Record<string, Level>;
export const GROUPS: { key: 'mus' | 'kur' | 'kaz'; crit: string[]; color: string }[] = [
  { key: 'mus', crit: ['nufus', 'trafik', 'market'], color: '#7C3AED' },
  { key: 'kur', crit: ['elektrik', 'anayol'], color: '#C99A06' },
  { key: 'kaz', crit: ['rakip', 'arsa'], color: '#8A5A2B' },
];
export const groupOf = (k: string) => GROUPS.find(g => g.crit.includes(k))!;

const all = (lv: Level): Levels => Object.fromEntries(CRITERIA.map(k => [k, lv]));
export const BALANCED: Levels = all('orta');
const leaning = (g: string): Levels => Object.fromEntries(CRITERIA.map(k => [k, groupOf(k).key === g ? 'cok' : 'az']));
export const PRESETS: Record<'dengeli' | 'mus' | 'kur' | 'kaz', Levels> = { dengeli: BALANCED, mus: leaning('mus'), kur: leaning('kur'), kaz: leaning('kaz') };
export type Preset = keyof typeof PRESETS | 'ozel';

export function presetOf(lv: Levels): Preset {
  const hit = (Object.keys(PRESETS) as (keyof typeof PRESETS)[]).find(p => CRITERIA.every(k => (lv[k] ?? 'orta') === PRESETS[p][k]));
  return hit ?? 'ozel';
}

/** Share of a group in weights given in criterion order. */
export const groupShare = (w: number[], g: { crit: string[] }) => g.crit.reduce((a, k) => a + w[CRITERIA.indexOf(k as any)], 0);

const names = (ks: string[]) => ks.map(k => t('crit.' + k)).join(', ');
const listWords = (xs: string[]) => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' ve ' + xs[xs.length - 1]);

/** The line under a moved slider: "Öne geçti: artık grubundaki Trafik, Market / AVM ölçütlerinden daha ağır basıyor. Kalabalık mahalleler öne çıkar." */
export function critChange(k: string, lv: Levels): string | null {
  const me = lv[k] ?? 'orta';
  if (me === 'orta') return null;
  const effect = t(`imp.eff.${k}.${me}`);
  if (me === 'az') return `${t('imp.down')} ${effect}`;
  const mates = groupOf(k).crit.filter(c => c !== k && (lv[c] ?? 'orta') !== 'cok');
  return `${mates.length ? t('imp.up', { c: names(mates) }) : t('imp.upAll')} ${effect}`;
}

/** Strength word for how much heavier the heaviest criterion is than the lightest. */
export function ratioWord(r: number): string {
  return r >= 2.5 ? t('imp.ratio.much') : r >= 1.5 ? t('imp.ratio.more') : t('imp.ratio.bit');
}

/** The box above the groups: what changed against the balanced start, in words. `changed` = suggestions not in the
 *  balanced start's list (undefined when unknown). */
export function summary(lv: Levels, changed?: { k: number; n: number }): string {
  if (presetOf(lv) === 'dengeli') return t('imp.sum.even');
  const w = levelWeights(lv), w0 = levelWeights(BALANCED);
  const up = GROUPS.filter(g => groupShare(w, g) - groupShare(w0, g) >= 0.05).map(g => t('imp.g.' + g.key));
  const down = GROUPS.filter(g => groupShare(w, g) - groupShare(w0, g) <= -0.05).map(g => t('imp.g.' + g.key));
  const out: string[] = [];
  if (up.length) out.push(t('imp.sum.up', { g: listWords(up) }) + (down.length ? t('imp.sum.andDown', { g: listWords(down) }) : '.'));
  else if (down.length) out.push(t('imp.sum.down', { g: listWords(down) }));
  else out.push(t('imp.sum.inside'));
  // heaviest vs lightest, only when each is a single criterion (with ties the sentence would pick one at random)
  const hi = Math.max(...w), lo = Math.min(...w);
  const his = CRITERIA.filter((_, q) => w[q] === hi), los = CRITERIA.filter((_, q) => w[q] === lo);
  if (hi > lo && his.length === 1 && los.length === 1) out.push(t('imp.sum.ratio', { a: t('crit.' + his[0]), b: t('crit.' + los[0]), w: ratioWord(hi / lo) }));
  if (changed) out.push(changed.k ? t('imp.sum.changed', { k: changed.k }) : t('imp.sum.same'));
  return out.join(' ');
}

/** "Seçtiğin kare neden 1. değil?" in one sentence: the elimination reason, or the criteria that cost it most. */
export function whySentence(why: { mask_reason?: string | null; is_suggestion?: boolean; main_diff?: [string, number][] } | null | undefined,
  belowMin: boolean, minScore = 40): string {
  if (!why) return '';
  if (why.is_suggestion) return t('gk.whyFirst');
  if (why.mask_reason) return t('gk.why1.masked', { why: why.mask_reason });
  const lost = (why.main_diff ?? []).filter(([, v]) => v < 0).slice(0, 2).map(([k]) => t('crit.' + k));
  if (!lost.length) return t(belowMin ? 'gk.why1.lowNone' : 'gk.why1.farNone');
  return t(belowMin ? 'gk.why1.low' : 'gk.why1.far', { c: listWords(lost), m: minScore });
}
