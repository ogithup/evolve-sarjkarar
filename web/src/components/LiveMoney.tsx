import { t } from '../i18n';
import { LIVE_FIELDS, PB_CLASSES, PB_NONE, SCENARIOS, n2, paybackClass, paybackText, scenarioForm, tl, type Scenario } from '../lib/livemoney';
import { ErrorBox } from './ui';

const UNIT: Record<string, string> = {
  capex_per_kw_tl: '₺/kW', grid_connection_tl: '₺', tariff_tl_per_kwh: '₺/kWh', energy_cost_tl_per_kwh: '₺/kWh', sessions_per_day: 'şarj/gün',
  kwh_per_session: 'kWh', opex_share_of_capex: '0–1', rent_tl_per_m2_year: '₺/m²/yıl', site_area_m2: 'm²', discount_rate: '0–1',
};
const GROUP: Record<string, string> = { capex_per_kw_tl: 'kurulum', tariff_tl_per_kwh: 'satis', sessions_per_day: 'talep', opex_share_of_capex: 'gider' };
const colorOf = (y: number | null | undefined) => (paybackClass(y) === PB_NONE.key ? PB_NONE.color : PB_CLASSES.find(c => c.key === paybackClass(y))!.color);

/** The live money panel of Gerekçe kartı: no "Hesapla"; the answer follows the form (300 ms), for all suggestions. */
export function LiveMoney(p: { data: any; error: unknown; busy: boolean; rank: number; form: Record<string, string>; scenario: Scenario;
  onForm: (f: Record<string, string>, s: Scenario) => void; pinMode: 'score' | 'payback'; onPinMode: (m: 'score' | 'payback') => void;
  warns?: { level: 'r' | 'o' | 'u'; text: string }[] }) {   // warnings from the typed money values: shown here, next to the inputs
  const d = p.data;
  const it = d?.items?.find((x: any) => x.rank === p.rank);
  const r = it?.result;
  const set = (k: string, v: string) => p.onForm({ ...p.form, [k]: v }, 'elle');
  const pick = (sc: typeof SCENARIOS[number]) => p.onForm(scenarioForm(d?.scenarios?.[sc]), sc);
  const auto = (k: string) => (k === 'sessions_per_day' ? (it?.demand ? n2(it.demand.sessions_per_day) : '') : k === 'rent_tl_per_m2_year' && d?.rent ? n2(d.rent.tl_per_m2_year) : '');
  const missing = r ? [...new Set(Object.values(r.missing || {}).flat() as string[])] : [];
  const drv = it?.top_driver;
  const typed = Object.values(p.form).some(v => v.trim() !== '');
  return <div className="money live" aria-busy={p.busy}>
    <div className="headrow"><h2>{t('lm.title', { t: it?.type ?? '', kw: it?.kw ?? '' })}</h2><span className={'livedot' + (p.busy ? ' busy' : '')}>● {t('lm.live')}</span></div>
    {it && <p className="hint">{t('lm.sub', { r: p.rank, d: d.district ?? '' })}</p>}
    <div className="fp-seg" role="radiogroup" aria-label={t('lm.pinMode')}>
      <span className="seglabel">{t('lm.pinMode')}</span>
      {(['score', 'payback'] as const).map(m => <button key={m} role="radio" aria-checked={p.pinMode === m} onClick={() => p.onPinMode(m)}>{t('lm.pin.' + m)}</button>)}
    </div>
    <div className="fp-seg" role="radiogroup" aria-label={t('lm.scenario')}>
      {SCENARIOS.map(sc => <button key={sc} role="radio" aria-checked={p.scenario === sc} onClick={() => pick(sc)}>{t('lm.sc.' + sc)}</button>)}
      <button role="radio" aria-checked={p.scenario === 'elle'} onClick={() => p.onForm(p.form, 'elle')}>{t('lm.sc.elle')}</button>
    </div>
    <p className="hint">{p.scenario && p.scenario !== 'elle' ? t('lm.scHint', { s: t('lm.sc.' + p.scenario) }) : typed ? t('lm.elle') : t('lm.empty')}</p>
    {it?.type === 'AC' && typed && <p className="warn small">{t('lm.acWarn')}</p>}
    {!!p.warns?.length && <div className="lm-warn" aria-live="polite"><span className="cap">{t('lm.warnHead')}</span>
      <ul className="wlist">{p.warns.map((w, n) => <li key={n} className={'wli ' + w.level}><i className={'wi ' + w.level} aria-hidden="true">!</i><span>{w.text}</span></li>)}</ul></div>}

    {LIVE_FIELDS.map(f => <div key={f}>
      {GROUP[f] && <span className="cap">{t('lm.g.' + GROUP[f])}</span>}
      <label className="mrow">{t('money.' + f)}
        {(f === 'sessions_per_day' || f === 'rent_tl_per_m2_year') && !p.form[f]?.trim() && <span className="pill okb">{t('lm.auto')}</span>}
        <input inputMode="decimal" placeholder={auto(f) || UNIT[f]} value={p.form[f] ?? ''} onChange={e => set(f, e.target.value)} /></label>
      {f === 'sessions_per_day' && it && <p className="hint calc">{(it.auto_sessions ?? d.auto_sessions)
        ? t('lm.demand', { s: it.demand.sockets, b: n2(it.demand.base), k: n2(it.demand.k_cell), e: n2(it.demand.k_ses), v: n2(it.demand.sessions_per_day) })
        : t('lm.demandManual')}
        {d.ses?.score != null && <><br />{t('lm.ses', { d: d.district, v: n2(d.ses.score), m: n2(d.ses.ankara_mean) })}</>}</p>}
      {f === 'rent_tl_per_m2_year' && <p className="hint calc">{d?.rent ? t('lm.rent', { d: d.district, n: d.rent.n, v: n2(d.rent.tl_per_m2_year) }) : t('lm.rentNone')}
        {r?.rent_year_tl != null && ' ' + t('lm.rentYear', { v: tl(r.rent_year_tl) })}</p>}
    </div>)}
    <ErrorBox error={p.error} />

    <div className="payback" style={{ borderLeft: `5px solid ${colorOf(r?.payback_years)}` }} aria-live="polite">
      <span className="cap">{t('gk.payback')}</span>
      <b style={{ color: colorOf(r?.payback_years) }}>{paybackText(r, ' yıl')}</b>
      {it && <span className="hint">{t('lm.range', { k: paybackText({ payback_years: it.range.kotu, net_year_tl: 0 }), o: paybackText({ payback_years: it.range.orta, net_year_tl: 0 }), i: paybackText({ payback_years: it.range.iyi, net_year_tl: 0 }) })}</span>}
      {missing.length > 0 && <span className="hint">{t('lm.missing', { m: missing.map(k => t('money.' + k).replace(/ \(.*\)$/, '')).join(', ') })}</span>}
    </div>
    {r && <table className="tbl"><tbody>
      <tr><td>{t('money.capex_tl')}</td><td className="r">{tl(r.capex_tl)}</td></tr>
      <tr><td>{t('money.net_year_tl')}</td><td className="r">{tl(r.net_year_tl)}</td></tr>
      <tr><td>{t('lm.npv', { y: r.years })}</td><td className={'r' + (r.npv_tl != null && r.npv_tl < 0 ? ' bad' : '')}>{tl(r.npv_tl)}</td></tr>
      {drv && <tr><td>{t('lm.driver')}</td><td className="r"><b>{t('money.' + drv.input).replace(/ \(.*\)$/, '')}</b></td></tr>}
    </tbody></table>}
    {drv && <p className="hint">{t('lm.driverSay', { n: t('money.' + drv.input).replace(/ \(.*\)$/, ''), lo: paybackText({ payback_years: drv.high, net_year_tl: 0 }), hi: paybackText({ payback_years: drv.low, net_year_tl: 0 }) })}</p>}

    {d?.assumptions && <details className="assume"><summary>{t('lm.assume')}</summary>
      <p className="hint">{t('lm.formula')}</p>
      <ul className="hint">
        <li>{t('lm.a.base', { dc: n2(d.assumptions.base_per_socket.DC), ac: n2(d.assumptions.base_per_socket.AC), src: d.assumptions.source })}</li>
        <li>{t('lm.a.sockets', { dc: d.assumptions.sockets.DC, ac: d.assumptions.sockets.AC })}</li>
        <li>{t('lm.a.kcell', { tr: n2(d.assumptions.weights.trafik), nu: n2(d.assumptions.weights.nufus), ra: n2(d.assumptions.weights.rakip), lo: n2(d.assumptions.k_cell[0]), hi: n2(d.assumptions.k_cell[1]) })}</li>
        <li>{t('lm.a.kses', { lo: n2(d.assumptions.k_ses[0]), hi: n2(d.assumptions.k_ses[1]) })}</li>
        <li>{t('lm.a.sc')}</li>
      </ul></details>}
  </div>;
}

/** Legend of the payback pins (map strip). */
export function PaybackLegend() {
  return <>{[...PB_CLASSES, PB_NONE].map(c => <span key={c.key} className="sw"><i className="dot" style={{ background: c.color }} />{c.label}</span>)}</>;
}
