import { useEffect, useState } from 'react';
import { t } from '../i18n';
import { ADV_FIELDS, MAIN_FIELDS, PB_CLASSES, PB_NONE, fieldLabel, fillSet, fillText, fromListSentence, inAdvanced, inputsOf, isFilled, missingFields, n2, paybackClass, paybackSentence, paybackText, thSentence, thState, thSummary, tl, type ThData } from '../lib/livemoney';
import { ErrorBox } from './ui';

const UNIT: Record<string, string> = {
  capex_per_kw_tl: '₺/kW', grid_connection_tl: '₺', tariff_tl_per_kwh: '₺/kWh', energy_cost_tl_per_kwh: '₺/kWh', sessions_per_day: 'araç/gün',
  kwh_per_session: 'kWh', opex_share_of_capex: '0–1', rent_tl_per_m2_year: '₺/m²/yıl', site_area_m2: 'm²', discount_rate: '0–1',
};
const colorOf = (y: number | null | undefined) => (paybackClass(y) === PB_NONE.key ? PB_NONE.color : PB_CLASSES.find(c => c.key === paybackClass(y))!.color);
const label = (k: string) => (k === 'sessions_per_day' || k === 'kwh_per_session' ? t('lm.l.' + k) : t('money.' + k));

/** The money panel of Gerekçe kartı. The fields start empty and nothing is calculated while typing: the answer
 *  comes when "Geri dönüşü hesapla" is pressed (or Enter in a field). `shown` is the last answer of this suggestion
 *  (the one just calculated, or the saved one); `stale` = a value changed since. */
export function LiveMoney(p: { rank: number; form: Record<string, string>; onForm: (f: Record<string, string>) => void;
  base: any; th?: ThData | null;                                                    // GET /plans/{id}/money: the automatic guesses of every suggestion
  shown: { item: any; data: any } | null; stale: boolean; busy: boolean; error: unknown; onCalc: () => void;
  demandNote?: string }) {   // where the automatic daily number of cars comes from (lib/facts moneyNote)
  const it = p.base?.items?.find((x: any) => x.rank === p.rank);
  const r = p.shown?.item?.result;
  const say = paybackSentence(r);
  const drv = p.shown?.item?.top_driver;
  const listed = fromListSentence(p.shown?.item);
  const d = p.shown?.data ?? p.base;
  const [adv, setAdv] = useState(false);
  const needAdv = say?.kind === 'missing' && inAdvanced(missingFields(r?.missing));
  useEffect(() => { if (needAdv && !p.stale) setAdv(true); }, [needAdv, p.stale, p.shown]);
  const set = (k: string, v: string) => p.onForm({ ...p.form, [k]: v });
  const empty = (k: string) => !p.form[k]?.trim();
  const typed = inputsOf(p.form);
  const lim = p.th?.limits ?? { good: 5, great: 3 };
  // the sentence under a box: how much is enough, coloured by what is typed in it (nothing typed = plain)
  const enough = (k: string) => {
    const x = p.th?.thresholds?.[k], text = thSentence(k, x, lim.good, lim.great);
    return text && <span className={'hint mth ' + thState(x, typed[k], lim.good, lim.great)}>{text}</span>;
  };
  // one pair of buttons above the boxes: "5 yıl" / "3 yıl" writes the program's values into every box at once;
  // the one whose values are in the boxes stays dark
  const sets = { [lim.good]: fillSet(p.th, lim.good), [lim.great]: fillSet(p.th, lim.great) };
  const fillAll = (yr: number) => {
    const v = sets[yr];
    if (!v) return;
    const next = { ...p.form };
    for (const [k, x] of Object.entries(v)) next[k] = fillText(x);
    p.onForm(next);
    if (!adv && Object.keys(v).some(k => (ADV_FIELDS as readonly string[]).includes(k))) setAdv(true);
  };
  const on = [lim.good, lim.great].find(yr => isFilled(sets[yr], p.form));
  const fillBar = p.th?.fill && <div className="mfillbar" role="group" aria-label={t('lm.fill.group')}>
    <span className="mfilllead">{t('lm.fill.lead')}</span>
    {[lim.good, lim.great].map(yr => <button key={yr} type="button" className={'mfillb' + (on === yr ? ' on' : '')} aria-pressed={on === yr} disabled={!sets[yr]}
      title={t(sets[yr] ? 'lm.fill.aria' : 'lm.fill.no', { y: yr })} onClick={() => fillAll(yr)}>{t('lm.fill.btn', { y: yr })}</button>)}
    {on != null && <span className="hint mfilldone">{t('lm.fill.done', { y: on })}</span>}
  </div>;
  const field = (k: string) => <label key={k} className="mfield">{label(k)}
    <input inputMode="decimal" placeholder={UNIT[k]} value={p.form[k] ?? ''} onChange={e => set(k, e.target.value)} /></label>;
  const sum = thSummary(p.th, Object.keys(typed).length > 0);
  return <form className="money live" aria-busy={p.busy} onSubmit={e => { e.preventDefault(); p.onCalc(); }}>
    <h2>{t('lm.title', { r: p.rank, t: it?.type ?? '', kw: it?.kw ?? '' })}</h2>
    <p className="hint">{t('lm.sub')}</p>
    {sum && <div className="mth-sum" aria-live="polite"><p>{sum}</p>
      <p className="hint">{t('lm.th.note')}</p></div>}
    {fillBar}
    <div className="mgrid">{MAIN_FIELDS.map(k => <span key={k} className="mcell">{field(k)}{enough(k)}
      {k === 'sessions_per_day' && empty(k) && it?.demand && <span className="hint mauto">{t('lm.autoSessions', { v: n2(it.demand.sessions_per_day) })}</span>}</span>)}</div>
    {p.demandNote && <p className="hint calc demandnote">{p.demandNote}</p>}

    <details className="madv" open={adv} onToggle={e => setAdv((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>{t('lm.adv')}</summary>
      <div className="mgrid">{ADV_FIELDS.map(k => <span key={k} className="mcell">{field(k)}{enough(k)}
        {k === 'rent_tl_per_m2_year' && empty(k) && d?.rent && <span className="hint mauto">{t('lm.autoRent', { d: d.district, v: n2(d.rent.tl_per_m2_year) })}</span>}</span>)}</div>
    </details>
    <ErrorBox error={p.error} />

    <button type="submit" className="btn primary full" disabled={p.busy}>{t('lm.calc')}</button>
    {say && <div className={'payback res ' + say.kind + (p.stale ? ' stale' : '')} style={{ borderLeft: `6px solid ${say.kind === 'missing' ? PB_NONE.color : colorOf(r?.payback_years)}` }} aria-live="polite">
      <b style={{ color: say.kind === 'missing' ? undefined : colorOf(r?.payback_years) }}>{say.text}</b>
      {p.stale && <span className="warn small">{t('lm.stale')}</span>}</div>}
    {say && listed && <p className="hint">{listed}</p>}
    {!say && <p className="hint">{t('lm.press')}</p>}

    {r && <details className="assume"><summary>{t('lm.details')}</summary>
      <table className="tbl"><tbody>
        <tr><td>{t('money.capex_tl')}</td><td className="r">{tl(r.capex_tl)}</td></tr>
        <tr><td>{t('money.net_year_tl')}</td><td className="r">{tl(r.net_year_tl)}</td></tr>
        <tr><td>{t('lm.npv', { y: r.years })}</td><td className={'r' + (r.npv_tl != null && r.npv_tl < 0 ? ' bad' : '')}>{tl(r.npv_tl)}</td></tr>
        {r.payback_years != null && <tr><td>{t('gk.payback')}</td><td className="r">{paybackText(r, ' yıl')}</td></tr>}
        {drv && <tr><td>{t('lm.driver')}</td><td className="r"><b>{fieldLabel(drv.input)}</b></td></tr>}
      </tbody></table>
      {drv && <p className="hint">{t('lm.driverSay', { n: fieldLabel(drv.input), lo: paybackText({ payback_years: drv.high, net_year_tl: 0 }), hi: paybackText({ payback_years: drv.low, net_year_tl: 0 }) })}</p>}
      {it?.demand && <p className="hint calc">{(p.shown?.item?.auto_sessions ?? true)
        ? t('lm.demand', { s: it.demand.sockets, b: n2(it.demand.base), k: n2(it.demand.k_cell), e: n2(it.demand.k_ses), v: n2(it.demand.sessions_per_day) })
        : t('lm.demandManual')}
        {d?.ses?.score != null && <><br />{t('lm.ses', { d: d.district, v: n2(d.ses.score), m: n2(d.ses.ankara_mean) })}</>}</p>}
      {r.rent_year_tl != null && <p className="hint calc">{t('lm.rentYear', { v: tl(r.rent_year_tl) })}</p>}
      {d?.assumptions && <>
        <p className="hint">{t('lm.formula')}</p>
        <ul className="hint">
          <li>{t('lm.a.base', { dc: n2(d.assumptions.base_per_socket.DC), ac: n2(d.assumptions.base_per_socket.AC), src: d.assumptions.source })}</li>
          <li>{t('lm.a.sockets', { dc: d.assumptions.sockets.DC, ac: d.assumptions.sockets.AC })}</li>
          <li>{t('lm.a.kcell', { tr: n2(d.assumptions.weights.trafik), nu: n2(d.assumptions.weights.nufus), ra: n2(d.assumptions.weights.rakip), lo: n2(d.assumptions.k_cell[0]), hi: n2(d.assumptions.k_cell[1]) })}</li>
          <li>{t('lm.a.kses', { lo: n2(d.assumptions.k_ses[0]), hi: n2(d.assumptions.k_ses[1]) })}</li>
        </ul></>}
    </details>}
  </form>;
}
