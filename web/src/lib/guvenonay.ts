/** "Güven ve onay" (draft 24 Dec 2026): eight checks for the chosen suggestion, one sentence and one state each.
 *  Every check reads data the app already has: the reason card checks, the POST /trust job, the money values saved
 *  for each suggestion, TÜİK SES and field checks (the Varsayımlar check was taken out on 24 Dec). Also: which
 *  suggestion to build first and the three-sentence note to the decision maker. Pure, unit tested. */
import { t } from '../i18n';
import { opSentence } from './sentences';
import { DEFAULT_LIMITS, warnSentence, worstOf, type Limits, type Warn } from './warnings';

export type State = 'ok' | 'warn' | 'unknown' | 'fail';
export type Check = { key: string; state: State; text: string; act?: 'money' | 'field' | 'ask' | 'run'; hl?: string };
export const KEYS = ['rules', 'robust', 'rival', 'grid', 'money', 'demand', 'backtest', 'field'] as const;
const TESTS = ['weights_40', 'data_error', 'cell_size', 'scenario'];

export type In = {
  ck?: any;                                     // GET /yer-sec/{pid}/suggestions/{rank}/checks
  rob?: any;                                    // robustness site of this rank (by_test)
  keep?: number;                                // a test "keeps" the site at this rate or more (reliability.mid)
  bt?: any;                                     // trust job backtest
  money?: { payback_years: number | null; net_year_tl: number | null } | null;
  lim?: Limits;
  ses?: { district: string; score: number } | null; sesMean?: number | null;
  field?: { site_ok: boolean | null; checked_at: string | null }[]; fieldAsked?: boolean;
};

const nf = (v: number, d = 0) => v.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
const day = (d?: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '');

export function buildChecks(p: In): Check[] {
  const lim = p.lim ?? DEFAULT_LIMITS;
  const out: Check[] = [];
  const ck = p.ck;

  // 1 Kurallar: the hard rules; one failing closes Onayla
  if (!ck) out.push({ key: 'rules', state: 'unknown', text: t('app.loading') });
  else {
    const hr = ck.hard_rules, m = hr.spacing_min_m;
    const bad = [!hr.slope_ok && t('go.rules.slope'), !hr.not_excluded && t('go.rules.excluded'), !hr.spacing_ok && t('go.rules.spacing', { m })].filter(Boolean);
    out.push(bad.length ? { key: 'rules', state: 'fail', text: t('go.rules.bad', { list: bad.join(', ') }) } : { key: 'rules', state: 'ok', text: t('go.rules.ok', { m }) });
  }

  // 2 Sağlamlık: every test keeps it = ✓; one drops it = ! (or ✗ when config says robust_drop: fail)
  if (!p.rob) out.push({ key: 'robust', state: 'unknown', text: t('go.robust.none'), act: 'run' });
  else {
    const keep = p.keep ?? 0.6;
    const rows = TESTS.filter(k => p.rob.by_test?.[k] != null).map(k => ({ k, v: p.rob.by_test[k] as number }));
    const list = rows.map(r => t('go.robust.item', { t: t('gv.test.' + r.k), p: Math.round(r.v * 100) })).join(', ');
    const drops = rows.some(r => r.v < keep);
    out.push({ key: 'robust', state: drops ? (lim.robust_drop === 'fail' ? 'fail' : 'warn') : 'ok', text: t(drops ? 'go.robust.warn' : 'go.robust.ok', { list }), hl: 'trust' });
  }

  // 3 Rakip ve bekleme (operator rows)
  if (ck) {
    const row = (k: string) => ck.operator_checks.find((r: any) => r.key === k);
    const rv = row('rival'), wt = row('wait');
    const ok = rv?.state !== 'warn' && wt?.state === 'ok';
    out.push({ key: 'rival', state: ok ? 'ok' : 'warn', text: [rv && opSentence(rv), wt && opSentence(wt), t('go.rival.park')].filter(Boolean).join(' '), hl: 'rivals' });
    // 4 Elektrik: capacity only from Başkent EDAŞ, so "veri yok" until then; farther than trafo_search_m = dikkat
    const g = row('grid');
    if (!g || g.value_m == null) out.push({ key: 'grid', state: 'unknown', text: t('go.grid.none'), act: 'ask', hl: 'trafo' });
    else if (g.value_m > lim.trafo_search_m) out.push({ key: 'grid', state: 'warn', text: t('go.grid.far', { d: nf(g.value_m), m: nf(lim.trafo_search_m) }), act: 'ask', hl: 'trafo' });
    else out.push({ key: 'grid', state: 'unknown', text: t('go.grid.q', { d: nf(g.value_m) }), act: 'ask', hl: 'trafo' });
  } else {
    out.push({ key: 'rival', state: 'unknown', text: t('app.loading') }, { key: 'grid', state: 'unknown', text: t('app.loading') });
  }

  // 5 Para: same limits as the pin marks (payback_warn_y / payback_bad_y)
  const r = p.money;
  const a = lim.payback_warn_y ?? 9;
  if (!r || (r.payback_years == null && r.net_year_tl == null)) out.push({ key: 'money', state: 'unknown', text: t('go.money.none'), act: 'money' });
  else if (r.payback_years == null) out.push({ key: 'money', state: 'warn', text: t('go.money.never'), act: 'money' });
  else {
    const y = r.payback_years > 50 ? '50+' : nf(r.payback_years, 1);
    out.push({ key: 'money', state: r.payback_years > a ? 'warn' : 'ok', text: t(r.payback_years > a ? 'go.money.warn' : 'go.money.ok', { y, a }) });
  }

  // 6 Talep: district SES against the Ankara district mean (no neighbourhood data)
  if (!p.ses || p.sesMean == null) out.push({ key: 'demand', state: 'unknown', text: t('go.demand.none') });
  else {
    const ok = p.ses.score >= p.sesMean;
    out.push({ key: 'demand', state: ok ? 'ok' : 'warn', text: t(ok ? 'go.demand.ok' : 'go.demand.warn', { d: p.ses.district, v: nf(p.ses.score, 1), a: nf(p.sesMean, 1) }) });
  }

  // 7 Geçmiş testi (district-wide)
  const bt = p.bt;
  if (!bt) out.push({ key: 'backtest', state: 'unknown', text: t('go.bt.notRun'), act: 'run' });
  else if (!bt.later) out.push({ key: 'backtest', state: 'unknown', text: t('go.bt.none') + ' ' + t('go.bt.scope'), hl: 'backtest' });
  else out.push({ key: 'backtest', state: bt.better_than_random ? 'ok' : 'warn', hl: 'backtest',
    text: t(bt.better_than_random ? 'go.bt.ok' : 'go.bt.warn', { n: bt.later, h: bt.hits, r: nf(bt.random_mean, 2) }) + ' ' + t('go.bt.scope') });

  // 8 Saha
  const f = (p.field || []).at(-1);
  if (f) out.push({ key: 'field', state: f.site_ok === false ? 'fail' : 'ok', text: t(f.site_ok === false ? 'go.field.bad' : 'go.field.ok', { at: day(f.checked_at) }) });
  else out.push({ key: 'field', state: 'unknown', text: t(p.fieldAsked ? 'go.field.asked' : 'go.field.none'), act: p.fieldAsked ? undefined : 'field' });
  return out;
}

export function countOf(cs: Check[]): Record<State, number> {
  const c: Record<State, number> = { ok: 0, warn: 0, unknown: 0, fail: 0 };
  for (const x of cs) c[x.state]++;
  return c;
}

/** "8 kontrolden 3'ü geçti, 3'ü dikkat istiyor, 3'ünde veri yok." */
export function decisionSentence(cs: Check[]): string {
  const c = countOf(cs);
  return t('go.sentence', { n: cs.length, ok: c.ok, w: c.warn, q: c.unknown, x: c.fail ? t('go.sentenceX', { f: c.fail }) : '' });
}

/** Approve is closed when a check failed; a reason is required when anything needs attention or has no data. */
export function approveRule(cs: Check[]): { blocked: boolean; needReason: number } {
  const c = countOf(cs);
  return { blocked: c.fail > 0, needReason: c.warn + c.unknown };
}

/** GET /plans/{pid}/money → choice (backend money.choose). */
export type Choice = { rank: number | null; final: boolean; missing: number[]; never: number[]; ranking: number[];
  payback_years: number | null; runner_up: { rank: number; payback_years: number } | null; tie: boolean };
type Pick = { seq: number; score: number };
type Rob = { rank: number; rate: number; label: string };

/** Which suggestion to build first (Güven ve onay, 24 Dec). The money ranking of the saved values comes first; a
 *  suggestion the robustness tests call "tartışmalı" moves behind the others, and so does one with a "ciddi" mark.
 *  Without any saved money the order is the score. */
export function firstSite(p: { picks: Pick[]; choice?: Choice | null; rob?: Rob[] | null; worst?: (seq: number) => 'r' | 'o' | null }):
  { rank: number; basis: 'money' | 'score'; final: boolean; moved: number[] } | null {
  if (!p.picks.length) return null;
  const money = p.choice?.ranking?.length ? p.choice.ranking : null;
  const bySc = [...p.picks].sort((a, b) => b.score - a.score).map(x => x.seq);
  const order = money ? [...money, ...bySc.filter(q => !money.includes(q))] : bySc;
  const weak = (q: number) => p.rob?.find(x => x.rank === q)?.label === 'tartismali' || p.worst?.(q) === 'r';
  const good = order.filter(q => !weak(q));
  const rank = (good[0] ?? order[0]);
  return { rank, basis: money ? 'money' : 'score', final: !!money && !!p.choice?.final, moved: order.slice(0, order.indexOf(rank)) };
}

const yr = (v: number) => (v > 50 ? '50+' : nf(v, 1));

/** The note to the decision maker: three sentences, where to build and why, from the real results. */
export function decisionNote(p: { seq: number; mahalle: string; cellId: string; type: string; kw: number | string; score: number;
  basis: 'money' | 'score'; choice?: Choice | null; payback?: number | null; n: number;
  rob?: { rate: number } | null; warns: Warn[]; lim?: Limits }): string {
  const one = t('go.note1', { m: p.mahalle || t('go.noteNoMah'), r: p.seq, c: p.cellId, type: p.type, kw: p.kw });
  let two: string;
  if (p.basis === 'money' && p.payback != null) {
    const ru = p.choice?.runner_up && p.choice.rank === p.seq ? p.choice.runner_up : null;
    two = t(ru ? 'go.note2money' : 'go.note2moneyOne', { y: yr(p.payback), n: p.n, r2: ru?.rank ?? '', y2: ru ? yr(ru.payback_years) : '' })
      + (p.choice?.final ? '' : ' ' + t('go.note2part', { k: p.choice?.missing.length ?? 0 }));
  } else two = t('go.note2score', { s: Math.round(p.score) });
  const w = p.warns.filter(x => x.level === worstOf(p.warns));
  const unk = p.warns.some(x => x.level === 'u');
  const caution = w.length ? t('go.note3warn', { w: warnSentence(w[0], p.lim ?? DEFAULT_LIMITS).replace(/\.$/, '') })
    : unk ? t('go.note3unk') : t('go.note3ok');
  const three = (p.rob ? t('go.note3rob', { p: Math.round(p.rob.rate * 100) }) : t('go.note3noRob')) + ' ' + caution;
  return [one, two, three].join(' ');
}
