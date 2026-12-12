import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import { t } from '../i18n';
import { distanceM, type LL } from '../lib/geo';
import { MONEY_FIELDS, MONEY_OUT, moneyBody, moneyText } from '../lib/money';
import { useApp } from '../store/app';
import { ErrorBox } from './ui';

/** ONB-19, 09, 20 on the reason card: what to install and why, the hard rules, parcel link and coordinates. */
export function Recommend(p: { e: any; picks: any[]; dmin: number }) {
  const say = useApp(s => s.say);
  const c = p.e.charger;
  const at = p.e.lonlat as LL;
  const others = p.picks.filter(q => q.cell !== p.e.cell).map(q => distanceM(at, q.lonlat) / 1000);
  const rules: [string, boolean][] = [
    [t('why.rule.slope'), !!p.e.slope_ok],
    [t('why.rule.mask'), !p.e.mask],
    [t('why.rule.dmin', { d: String(p.dmin).replace('.', ',') }), !others.length || Math.min(...others) >= p.dmin - 0.05],
  ];
  const copy = async () => { await navigator.clipboard.writeText(`${at[1].toFixed(6)}, ${at[0].toFixed(6)}`); say(t('why.copied')); };
  return <>
    <div className="install"><h4>{t('why.install')}</h4>
      <p className="big"><b>{c.current} {c.kw} kW</b></p>
      {c.inputs && <ul className="checks">
        <li className={c.checks.road_ok ? 'ok' : 'bad'}>{c.checks.road_ok ? '✓' : '✗'} {t('why.roadOk', { m: Math.round(c.inputs.road_km * 1000), max: Math.round(c.rule.road_km_max * 1000) })}</li>
        <li className={c.checks.traffic_ok ? 'ok' : 'bad'}>{c.checks.traffic_ok ? '✓' : '✗'} {t('why.trafficOk', { v: c.inputs.traffic.toFixed(2).replace('.', ','), min: String(c.rule.traffic_min).replace('.', ',') })}</li>
      </ul>}
    </div>
    <h4>{t('why.rules')}</h4>
    <ul className="checks">{rules.map(([name, ok]) => <li key={name} className={ok ? 'ok' : 'bad'}>{ok ? '✓' : '✗'} {name}</li>)}</ul>
    <div className="row wrap"><a className="btn primary" href={p.e.tkgm_url} target="_blank" rel="noopener">{t('why.tkgmOpen')}</a>
      <button className="btn" onClick={copy}>{t('why.copy')}</button></div>
  </>;
}

/** ONB-07: the money panel. Nothing is filled in for the user. */
export function Money(p: { kw: number }) {
  const [form, setForm] = useState<Record<string, string>>({});
  const run = useMutation({ mutationFn: () => api('/finance/evaluate', { body: moneyBody(p.kw, form) }) });
  return <details className="money">
    <summary>{t('money.title')} · {p.kw} kW</summary>
    <p className="hint">{t('money.hint')}</p>
    <div className="moneyform">{MONEY_FIELDS.map(f => <label key={f}>{t('money.' + f)}
      <input inputMode="decimal" value={form[f] ?? ''} onChange={e => setForm({ ...form, [f]: e.target.value })} /></label>)}</div>
    <button className="btn primary" disabled={run.isPending} onClick={() => run.mutate()}>{t('money.run')}</button>
    <ErrorBox error={run.error} />
    {run.data && <table className="tbl" aria-live="polite"><tbody>{MONEY_OUT.map(k => <tr key={k}><td>{t('money.' + k)}</td>
      <td className={run.data[k] == null ? 'nodata' : ''}>{moneyText(k, run.data[k])}</td></tr>)}</tbody></table>}
    {run.data?.note && <p className="warn">{run.data.note}</p>}
  </details>;
}
