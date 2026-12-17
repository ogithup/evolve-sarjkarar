import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import { t } from '../i18n';
import { CRITERIA } from '../lib/criteria';
import { useCriteria } from '../lib/hooks';
import { MONEY_OUT, moneyBody, moneyText } from '../lib/money';
import { badge } from '../lib/v2';
import { Bar, ErrorBox } from './ui';

type Source = { n: number; text: string; url: string };
const f2 = (v: number) => String(v).replace('.', ',');

function Sources(p: { list: Source[]; only?: number[] }) {
  const L = p.only ? p.list.filter(s => p.only!.includes(s.n)) : p.list;
  return <ol className="srcs">{L.map(s => <li key={s.n} value={s.n}>{s.text} · <a href={s.url} target="_blank" rel="noopener noreferrer">{s.url.replace(/^https?:\/\/(www\.)?/, '')}</a></li>)}</ol>;
}

/** "Operatör bakışı (kamuya açık kaynaklardan)": public statements, never an interview (config › operator_view). */
export function OperatorView(p: { ov: { title: string; disclaimer: string; points: { text: string; consequence: string | null; refs: number[] }[]; sources: Source[] } }) {
  const o = p.ov;
  return <section className="opview" aria-label={o.title}>
    <h3>{o.title}</h3>
    <p className="hint">{o.disclaimer}</p>
    <ul>{o.points.map((x, q) => <li key={q}>{x.text}<sup>{x.refs.join(',')}</sup>{x.consequence && <b className="ok"> → {x.consequence}</b>}</li>)}</ul>
    <Sources list={o.sources} />
  </section>;
}

/** Önerilen kurulum with the two tests of rule v2 (#72). */
export function Setup(p: { s: any }) {
  const r = p.s.rule;
  return <div className="install"><span className="cap">{t('gk.setup')}</span>
    <p className={'big ' + (p.s.type === 'DC' ? 'dc' : 'ac')}><b>{p.s.type} {p.s.kw} kW</b></p>
    <span className={p.s.checks.road_ok ? 'ok' : 'bad'}>{p.s.checks.road_ok ? '✓' : '✗'} {t('gk.road', { m: r.road_m, max: r.road_max_m })}</span>{' · '}
    <span className={p.s.checks.traffic_ok ? 'ok' : 'bad'}>{p.s.checks.traffic_ok ? '✓' : '✗'} {t('gk.traffic', { v: f2(r.traffic.toFixed(2)), min: f2(r.traffic_min) })}</span>
  </div>;
}

export function Parts(p: { parts: Record<string, number>; max?: number }) {
  const { color } = useCriteria();
  return <table className="tbl parts"><tbody>{CRITERIA.map(k => <tr key={k}><td>{t('crit.' + k)}</td>
    <td style={{ width: '55%' }}><Bar value={p.parts[k]} max={p.max ?? 30} color={color[k]} label={t('crit.' + k)} /></td><td className="num">{p.parts[k]}</td></tr>)}</tbody></table>;
}

const ICON: Record<string, string> = { grid: '⚡', wait: '☕', rival: '⛽', spacing: '↔', park: 'P' };

export function OperatorChecks(p: { rows: any[] }) {
  return <table className="tbl ops"><tbody>{p.rows.map(r => {
    const b = badge(r);
    const head = r.value_m != null ? `${r.text} ${r.value_m} m` : r.text;
    return <tr key={r.key}><td aria-hidden="true">{ICON[r.key]}</td><td>{head}{r.state === 'ask' && r.note ? ` (${r.note})` : ''}</td>
      <td className="r"><span className={'pill ' + b.cls}>{b.text}</span></td></tr>;
  })}</tbody></table>;
}

/** The money panel (ONB-07): nothing is filled in for the user; notes say where a rough figure comes from. */
export function MoneyPanel(p: { type: string; kw: number; notes?: Record<string, { text: string; refs: number[] }>; sources: Source[] }) {
  const FIELDS: [string, string][] = [['capex_per_kw_tl', '₺/kW'], ['grid_connection_tl', '₺'], ['tariff_tl_per_kwh', '₺/kWh'],
    ['energy_cost_tl_per_kwh', '₺/kWh'], ['sessions_per_day', 'oturum/gün'], ['kwh_per_session', 'kWh'], ['opex_share_of_capex', '0–1'], ['discount_rate', '0–1']];
  const [form, setForm] = useState<Record<string, string>>({});
  const run = useMutation({ mutationFn: () => api('/finance/evaluate', { body: moneyBody(p.kw, form) }) });
  const note = (k: string) => p.notes?.[k] && <p className="hint">ⓘ {p.notes[k].text}<sup>{p.notes[k].refs.join(',')}</sup></p>;
  const refs = Object.values(p.notes || {}).flatMap(n => n.refs);
  return <div className="money">
    <h2>{t('gk.money', { t: p.type, kw: p.kw })}</h2>
    <p className="hint">{t('gk.moneyHint')}</p>
    {FIELDS.map(([f, unit], q) => <div key={f}>
      <label className="mrow">{t('money.' + f)}<input inputMode="decimal" placeholder={unit} value={form[f] ?? ''} onChange={e => setForm({ ...form, [f]: e.target.value })} /></label>
      {q === 1 && note('capex')}{q === 5 && note('usage')}</div>)}
    <button className="btn blue full" disabled={run.isPending} onClick={() => run.mutate()}>{t('money.run')}</button>
    <ErrorBox error={run.error} />
    <div className="payback"><span className="cap">{t('gk.payback')}</span>
      <b>{run.data ? moneyText('payback_years', run.data.payback_years) + (run.data.payback_years != null ? ' yıl' : '') : '—'}</b>
      <span className="hint">{run.data ? '' : t('gk.paybackHint')}</span></div>
    {run.data && <table className="tbl" aria-live="polite"><tbody>{MONEY_OUT.map(k => <tr key={k}><td>{t('money.' + k)}</td>
      <td className={run.data[k] == null ? 'nodata' : ''}>{moneyText(k, run.data[k])}</td></tr>)}</tbody></table>}
    {run.data?.note && <p className="warn">{run.data.note}</p>}
    {refs.length > 0 && <Sources list={p.sources} only={refs} />}
  </div>;
}
