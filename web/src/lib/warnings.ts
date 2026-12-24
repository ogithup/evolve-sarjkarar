/** Warning marks on the suggestion pins (draft 24 Dec 2026). The server sends the transformer, score, rival and
 *  waiting-place warnings (core/warnings.py); money and robustness are added here because both are computed in the
 *  browser or only on demand. Pure helpers, unit tested. */
import { t } from '../i18n';

/** r = ciddi, o = dikkat, u = bilinmiyor (24 Dec: no transformer recorded on the map; not a pin mark). */
export type Level = 'r' | 'o' | 'u';
export type Warn = { level: Level; code: string; value: number | null };
export type Limits = { trafo_search_m: number; trafo_warn_m: number; min_score: number; edge_margin: number; rival_ok_m: number;
  wait_ok_m: number; trafo_far_level?: Level; payback_warn_y?: number; payback_bad_y?: number; robust_drop?: 'warn' | 'fail' };
export const DEFAULT_LIMITS: Limits = { trafo_search_m: 2000, trafo_warn_m: 1000, min_score: 40, edge_margin: 5, rival_ok_m: 500,
  wait_ok_m: 300, payback_warn_y: 9, payback_bad_y: 12, robust_drop: 'warn' };

const ORDER: Record<Level, number> = { r: 0, o: 1, u: 2 };
const sortW = (ws: Warn[]) => [...ws].sort((a, b) => ORDER[a.level] - ORDER[b.level]);

/** Money rules (only when money values were entered): payback over payback_bad_y or never = ciddi, over payback_warn_y = dikkat. */
export function withMoney(ws: Warn[], r: { payback_years: number | null; net_year_tl: number | null } | null | undefined, lim: Limits): Warn[] {
  if (!r) return ws;
  const bad = lim.payback_bad_y ?? 12, warn = lim.payback_warn_y ?? 9;
  const y = r.payback_years;
  if (y == null) return r.net_year_tl != null ? sortW([...ws, { level: 'r', code: 'never', value: null }]) : ws;   // ödemiyor
  if (y > bad) return sortW([...ws, { level: 'r', code: 'payback_long', value: y }]);
  if (y > warn) return sortW([...ws, { level: 'o', code: 'payback_mid', value: y }]);
  return ws;
}

/** Robustness (Güven, only after the tests ran): "tartışmalı" = dikkat. */
export function withTrust(ws: Warn[], label: string | null | undefined, rate?: number): Warn[] {
  return label === 'tartismali' ? sortW([...ws, { level: 'o', code: 'debated', value: rate ?? null }]) : ws;
}

/** 'r', 'o' or null; 'u' (bilinmiyor) never makes a mark. */
export function worstOf(ws: Warn[] | null | undefined): 'r' | 'o' | null {
  if (!ws?.length) return null;
  return ws.some(w => w.level === 'r') ? 'r' : ws.some(w => w.level === 'o') ? 'o' : null;
}

const nfm = (v: number) => Math.round(v).toLocaleString('tr-TR');
const yr = (v: number) => v.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** One sentence per warning (the same wording as the reason card's operator checks). */
export function warnSentence(w: Warn, lim: Limits = DEFAULT_LIMITS): string {
  const v = w.value;
  switch (w.code) {
    case 'grid_far':
      if (w.level === 'u') return v == null ? t('warn.gridUnkNone', { m: nfm(lim.trafo_search_m) }) : t('warn.gridUnk', { d: nfm(v), m: nfm(lim.trafo_search_m) });
      return v == null ? t('warn.gridNone', { m: nfm(lim.trafo_search_m) }) : t('warn.gridFar', { d: nfm(v), m: nfm(lim.trafo_search_m) });
    case 'grid_mid': return t('warn.gridMid', { d: nfm(v ?? 0), m: nfm(lim.trafo_warn_m) });
    case 'edge': return t('warn.edge', { s: Math.round(v ?? 0), m: lim.min_score, e: lim.min_score + lim.edge_margin - 1 });
    case 'rival_near': return t('warn.rival', { d: nfm(v ?? 0), m: nfm(lim.rival_ok_m) });
    case 'wait_far': return v == null ? t('warn.waitNone', { m: nfm(lim.wait_ok_m) }) : t('warn.waitFar', { d: nfm(v), m: nfm(lim.wait_ok_m) });
    case 'payback_long': return t('warn.pbLong', { y: yr(v ?? 0), m: lim.payback_bad_y ?? 12 });
    case 'payback_mid': return t('warn.pbMid', { y: yr(v ?? 0), a: lim.payback_warn_y ?? 9, b: lim.payback_bad_y ?? 12 });
    case 'never': return t('warn.never');
    case 'debated': return t('warn.debated', { r: v == null ? '' : ' (%' + Math.round(v * 100) + ')' });
    default: return w.code;
  }
}

/** Short tip on the map mark: "Trafo 3.021 m · puan sınırda". */
export function warnTip(ws: Warn[]): string {
  return ws.map(w => t('warn.short.' + w.code, { d: w.value == null ? '—' : nfm(w.value), y: w.value == null ? '' : yr(w.value) })).join(' · ');
}

/** Screen-reader name of a pin: "Öneri 1, ciddi uyarı: trafo 3.021 m". */
export function pinName(rank: number, ws: Warn[]): string {
  const lv = worstOf(ws);
  if (!lv) return t('warn.srOk', { r: rank });
  return t(lv === 'r' ? 'warn.srR' : 'warn.srO', { r: rank, tip: warnTip(ws) });
}

export type WarnFilter = 'all' | 'r' | 'o' | 'ok';
export function passes(f: WarnFilter, ws: Warn[] | null | undefined): boolean {
  const lv = worstOf(ws);
  return f === 'all' || (f === 'ok' ? lv == null : lv === f);
}

/** The pin mark MapView draws: a triangle with "!" in the colour of the worst level. Never a number (a round number
 *  on a pin is the suggestion number); the tip starts with "Ciddi" or "Dikkat" and lists what is wrong. */
export function markOf(ws: Warn[] | null | undefined): { level: 'r' | 'o'; text: string; tip: string } | undefined {
  const lv = worstOf(ws);
  const shown = (ws || []).filter(w => w.level !== 'u');
  if (!lv || !shown.length) return undefined;
  return { level: lv, text: '!', tip: t(lv === 'r' ? 'warn.tipR' : 'warn.tipO', { tip: warnTip(shown) }) };
}

/** A warning every suggestion has (same code and level, e.g. no transformer on the map): said once above the list. */
export function commonWarn(lists: (Warn[] | undefined)[]): Warn | null {
  if (lists.length < 2 || lists.some(l => !l)) return null;
  const first = lists[0]!.filter(w => w.level === 'u');
  return first.find(w => lists.every(l => l!.some(x => x.code === w.code && x.level === w.level))) ?? null;
}

/** Which corner the mark takes: away from the nearest other pin (A: top right; B: flipped). */
export function cornerOf(me: [number, number], others: [number, number][]): 'ne' | 'nw' | 'se' | 'sw' {
  let best: [number, number] | null = null, bd = Infinity;
  for (const o of others) {
    const dx = (o[0] - me[0]) * Math.cos(me[1] * Math.PI / 180), dy = o[1] - me[1];
    const d = dx * dx + dy * dy;
    if (d > 0 && d < bd) { bd = d; best = [dx, dy]; }
  }
  if (!best) return 'ne';
  return ((best[1] > 0 ? 's' : 'n') + (best[0] > 0 ? 'w' : 'e')) as 'ne' | 'nw' | 'se' | 'sw';
}
