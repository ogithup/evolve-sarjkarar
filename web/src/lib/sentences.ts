/** Plain sentences of the Yer seç and Gerekçe kartı screens (draft v3, 24 Dec): one sentence per check,
 *  per slider position and per operator row. Pure functions, so they can be unit tested; the words are in tr.json. */
import { t } from '../i18n';
import { CRITERIA } from './criteria';
import type { Level } from '../store/app';

const nfm = (v: number) => Math.round(v).toLocaleString('tr-TR');
const f2 = (v: number) => v.toFixed(2).replace('.', ',');
export const kmText = (m: number) => (m >= 1000 ? `${String(m / 1000).replace('.', ',')} km` : `${m} m`);

/** "<Seviye>: <kriterin öne çıkardığı kareler> <etki>." */
export function levelSentence(crit: string, lv: Level): { lead: string; text: string } {
  return { lead: t('ys.lv.' + lv) + ':', text: `${t('ys.lvs.' + crit)} ${t('ys.lve.' + lv)}.` };
}

/** Sentences under "Nerede arayalım?". `found` = suggestions besides the pick (undefined while none asked). */
export function radiusSentences(radius: number, count: number, minScore: number, spacing: number, found?: number): string[] {
  const out = [t('ys.rad.max', { r: kmText(radius), n: count }), t('ys.rad.always', { s: spacing, m: minScore })];
  if (found != null && found < count) {
    out.push(radius < 2000 ? t('ys.rad.few', { r: kmText(radius), k: found, next: kmText(radius === 500 ? 1000 : 2000) })
      : t('ys.rad.fewMax', { r: kmText(radius), k: found }));
  }
  return out;
}

export type Check = { ok: boolean | null; text: string };
export type CardModel = { state: 'ok' | 'low' | 'out'; badge: string; summary: string; checks: Check[]; todo: string };

/** The kare card: state, one-sentence summary, one sentence per check and "Ne yapabilirsin?".
 *  `mask` 0 none, 3 slope, other = eliminated area (mask.N), `el` = inside the suitable area. */
export function cellCard(p: { mask: number; el: boolean; score: number; minScore: number; spacing: number; inList: boolean;
  weakest?: string; nearest?: { rank: number; dist: number } | null; setup?: string | null }): CardModel {
  const land = p.mask === 1 || p.mask === 2 || p.mask === 5;
  const banned = p.mask === 4 || p.mask === 6;
  const slopeBad = p.mask === 3;
  const out = !p.el || p.mask !== 0;
  const checks: Check[] = [
    land ? { ok: false, text: t('ys.ck.landBad', { why: t('mask.' + p.mask) }) }
      : !p.el && p.mask === 0 ? { ok: false, text: t('ys.ck.landOut') } : { ok: true, text: t('ys.ck.land') },
    slopeBad ? { ok: false, text: t('ys.ck.slopeBad') } : { ok: true, text: t('ys.ck.slope') },
    banned ? { ok: false, text: t('ys.ck.banBad', { why: t('mask.' + p.mask) }) } : { ok: true, text: t('ys.ck.ban') },
  ];
  const near = p.nearest ? t('ys.todo.near', { r: p.nearest.rank, d: nfm(p.nearest.dist) }) : t('ys.todo.noNear');
  if (out) {
    const why = slopeBad ? t('ys.why.slope') : land || banned ? t('ys.why.mask', { why: t('mask.' + p.mask) }) : t('ys.why.out');
    checks.push({ ok: null, text: t('ys.ck.noScore') });
    return { state: 'out', badge: t('ys.state.out'), summary: t('ys.sum.out', { why }), checks, todo: t('ys.todo.out') };
  }
  if (p.score >= p.minScore) {
    checks.push({ ok: true, text: t('ys.ck.score', { s: p.score, m: p.minScore, d: p.spacing }) });
    const sum = t(p.inList ? 'ys.sum.okPick' : 'ys.sum.ok', { s: p.score, m: p.minScore }) + (p.setup ? ' ' + p.setup : '');
    return { state: 'ok', badge: t(p.inList ? 'ys.state.okPick' : 'ys.state.ok'), summary: sum, checks, todo: t('ys.todo.ok') };
  }
  checks.push({ ok: false, text: t('ys.ck.scoreLow', { s: p.score, m: p.minScore, g: p.minScore - p.score }) });
  const sum = t('ys.sum.low', { s: p.score, m: p.minScore }) + (p.weakest ? ' ' + t('ys.sum.weakest', { w: t('ys.low.' + p.weakest) }) : '');
  return { state: 'low', badge: t('ys.state.low'), summary: sum, checks, todo: near + ' ' + t('ys.todo.low') };
}

/** The criterion that takes the most points away from cell i: 100·w·(1 − value). */
export function weakest(crit: Float32Array, w: number[], i: number, n: number): string | undefined {
  let best = -1, k0 = -1;
  w.forEach((x, k) => { const lost = x * (1 - crit[k * n + i]); if (x > 0 && lost > best) { best = lost; k0 = k; } });
  return k0 < 0 ? undefined : CRITERIA[k0];
}

export const pointsOf = (crit: Float32Array, w: number[], i: number, n: number) =>
  Math.floor(100 * w.reduce((a, x, k) => a + x * crit[k * n + i], 0) + 0.5);

/** Criterion k gets d more percentage points; the others shrink in proportion, the total stays 100 %. */
export function shifted(w: number[], k: number, d: number): number[] {
  const to = Math.min(1, w[k] + d / 100), rest = 1 - w[k];
  return w.map((x, q) => (q === k ? to : rest > 0 ? x * (1 - to) / rest : 0));
}

export type WhatIfRow = { crit: string; from: number; to: number | null; need: number | null; w: number[] | null };

/** "Ne olsaydı girerdi?" (draft v3 p. 6): for each criterion the smallest raise (1..max points) that lifts the
 *  cell to `minScore` with the live weights; null = even `max` points are not enough. Sorted, smallest first. */
export function whatIf(crit: Float32Array, w: number[], i: number, n: number, minScore: number, available?: boolean[], max = 30): WhatIfRow[] {
  const rows: WhatIfRow[] = CRITERIA.map((c, k) => {
    if (available && !available[k]) return { crit: c, from: w[k], to: null, need: null, w: null };
    for (let d = 1; d <= max; d++) {
      const w2 = shifted(w, k, d);
      if (pointsOf(crit, w2, i, n) >= minScore) return { crit: c, from: w[k], to: w2[k], need: d, w: w2 };
      if (w2[k] >= 1) break;
    }
    return { crit: c, from: w[k], to: null, need: null, w: null };
  });
  return rows.sort((a, b) => (a.need ?? 999) - (b.need ?? 999));
}

/** Önerilen kurulum as sentences (rule v2: DC needs a main road within road_max_m and traffic ≥ traffic_min). */
export function setupSentences(s: { type: string; kw: number; rule: { road_m: number; road_max_m: number; traffic: number; traffic_min: number };
  checks: { road_ok: boolean; traffic_ok: boolean } }): string[] {
  const r = s.rule;
  return [
    t(s.type === 'DC' ? 'gk.su.dc' : 'gk.su.ac', { t: s.type, kw: s.kw }),
    t(s.checks.road_ok ? 'gk.su.roadOk' : 'gk.su.roadBad', { m: nfm(r.road_m), max: nfm(r.road_max_m) }),
    t(s.checks.traffic_ok ? 'gk.su.trafficOk' : 'gk.su.trafficBad', { v: f2(r.traffic), min: f2(r.traffic_min) }),
  ];
}

/** One sentence for one "Operatör gözüyle kontrol" row of GET /yer-sec/{plan}/suggestions/{rank}/checks. */
export function opSentence(r: { key: string; text: string; value_m: number | null; state: string; note?: string; ask?: string; limit_m?: number; rank?: number }): string {
  const v = r.value_m != null ? nfm(r.value_m) : '';
  const lim = r.limit_m != null ? nfm(r.limit_m) : '';
  switch (r.key) {
    case 'grid':
      return r.value_m == null ? t('gk.op.gridNone') : t('gk.op.grid', { d: v, who: r.ask || 'Başkent EDAŞ' });
    case 'wait': {
      if (r.value_m == null) return t('gk.op.waitNone', { note: r.note || '' });
      const raw = r.text.replace(/^bekleme yeri:\s*/, '');
      const place = raw.charAt(0).toLocaleUpperCase('tr-TR') + raw.slice(1);
      return t(r.state === 'ok' ? 'gk.op.waitOk' : 'gk.op.waitFar', { p: place, d: v, m: lim });
    }
    case 'rival':
      if (r.value_m == null) return t('gk.op.rivalNone');
      return t(r.state === 'ok' ? 'gk.op.rivalOk' : 'gk.op.rivalNear', { d: v, m: lim });
    case 'spacing': {
      if (r.value_m == null) return t('gk.op.spacingNone');
      const rank = r.rank ?? Number((r.text.match(/\d+/) || ['?'])[0]);
      return t(r.state === 'ok' ? 'gk.op.spacingOk' : 'gk.op.spacingNear', { r: rank, d: v, m: lim });
    }
    case 'park':
      return t('gk.op.park');
    default:
      return r.value_m != null ? `${r.text}: ${v} m.` : `${r.text}.`;
  }
}

/** "Neden burası?" (24 Dec): the two criteria that bring cell i the most points with the current weights, and the one
 *  that costs it the most, told against the importance the user gave them. Recomputed on every slider move. */
export function whyHere(crit: Float32Array, w: number[], i: number, n: number, levels?: Record<string, Level> | null,
  available?: boolean[]): { why: string; weak: string | null; top: string[]; weakKey: string | null; support: string | null; pts: Record<string, number> } {
  const rows = CRITERIA.map((k, q) => ({ k, gain: 100 * w[q] * crit[q * n + i], lost: 100 * w[q] * (1 - crit[q * n + i]), on: w[q] > 0 && available?.[q] !== false }))
    .filter(r => r.on);
  const top = [...rows].sort((a, b) => b.gain - a.gain).slice(0, 2);
  const name = (k: string) => t('ys.wh.' + k);
  const cap = (s: string) => s.charAt(0).toLocaleUpperCase('tr-TR') + s.slice(1);
  if (!top.length) return { why: '', weak: null, top: [], weakKey: null, support: null, pts: {} };
  const lv = (k: string) => levels?.[k];
  const pts = (v: number) => Math.round(v);
  let why = t(top.length > 1 ? 'ys.wh.top2' : 'ys.wh.top1', { a: cap(name(top[0].k)), b: top[1] ? name(top[1].k) : '', pa: pts(top[0].gain), pb: top[1] ? pts(top[1].gain) : 0 });
  const mine = top.filter(r => lv(r.k) === 'cok');
  if (mine.length === top.length) why += ' ' + t('ys.wh.yoursAll');
  else if (mine.length) why += ' ' + t('ys.wh.yoursOne', { a: name(mine[0].k) });
  else if (top.every(r => lv(r.k) === 'az')) why += ' ' + t('ys.wh.despite');
  // the weak side is what the data says (lowest value here); the sentence then tells how much the user's weight lets it cost
  const wk = [...rows].map(r => ({ ...r, v: crit[CRITERIA.indexOf(r.k) * n + i] })).sort((a, b) => a.v - b.v)[0];
  let weak: string | null = null;
  if (wk && wk.v < 0.5 && wk.lost >= 1) {
    const l = lv(wk.k);
    weak = t('ys.wh.weak', { c: name(wk.k), p: pts(wk.lost) }) + ' ' + t(l === 'az' ? 'ys.wh.weakAz' : l === 'cok' ? 'ys.wh.weakCok' : 'ys.wh.weakOrta');
  }
  // the cards add the facts of these criteria to the three lines: the two named, the weak one, and the one that holds the score up next
  const support = [...rows].filter(r => !top.includes(r)).sort((a, b) => b.gain - a.gain)[0]?.k ?? null;
  const ptsOf: Record<string, number> = Object.fromEntries(top.map(r => [r.k, pts_(r.gain)]));
  if (weak && wk) ptsOf[wk.k] = pts_(wk.lost);
  return { why, weak, top: top.map(r => r.k), weakKey: weak && wk ? wk.k : null, support, pts: ptsOf };
}
const pts_ = (v: number) => Math.round(v);
