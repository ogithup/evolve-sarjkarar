import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api } from '../api/client';
import { Card, ErrorBox } from '../components/ui';
import { usePanel } from '../lib/panels';
import { OperatorChecks, Setup } from '../components/Recommend';
import { GroupedParts } from '../components/Importance';
import { whySentence } from '../lib/groups';
import { LiveMoney, PaybackLegend } from '../components/LiveMoney';
import { formOf, inputsOf, paybackClass, paybackText, type Scenario } from '../lib/livemoney';
import { useDebounced } from '../lib/useDebounced';
import { DEFAULT_LIMITS, cornerOf, markOf, pinName, warnSentence, withMoney, worstOf, type Limits, type Warn } from '../lib/warnings';
import { t } from '../i18n';
import { boxAround } from '../lib/geo';
import { usePlanGrid, useCriteria, useScoresFor, useYerSecPlan } from '../lib/hooks';
import MapView, { SCORE_RAMP } from '../map/MapView';
import { useApp } from '../store/app';

const wide = () => typeof innerWidth === 'number' && innerWidth > 900;

/** #76: the reason card of one Yer seç suggestion. Everything on it comes from
 *  GET /yer-sec/{plan}/suggestions/{rank}/checks; the map is drawn on the plan's own window.
 *  Draft v3 (24 Dec): the map fills the page as on Yer seç; the card floats left, the money panel right. */
export default function Gerekce() {
  const s = useApp();
  const { color } = useCriteria();
  const [leftOff, flipLeft] = usePanel('gerekce.left');
  const [rightOff, flipRight] = usePanel('gerekce.right');
  const [wideScreen] = useState(wide);
  const pad = useMemo(() => (wideScreen ? { top: 70, bottom: 60, left: leftOff ? 20 : 450, right: rightOff ? 20 : 400 } : { top: 20, bottom: 20, left: 20, right: 20 }), [wideScreen, leftOff, rightOff]);
  const { plan, error, isLoading } = useYerSecPlan();
  const { grid } = usePlanGrid(plan);
  const sc = useScoresFor(grid, plan?.weights);
  const picks: any[] = plan?.picks || [];
  const rank = Math.min(Math.max(1, s.selSeq + 1), Math.max(1, picks.length));
  const q = useQuery({ queryKey: ['checks', plan?.id, rank], enabled: !!plan && picks.length > 0,
    queryFn: () => api(`/yer-sec/${plan.id}/suggestions/${rank}/checks`) });
  // live money panel (24 Dec proposal): every suggestion priced 300 ms after the last keystroke; an older answer is dropped
  // the inputs stay per plan in the store: Güven ve onay reads them and "Onaya gönder" saves them with the plan
  const saved = useApp(st => (plan ? st.money[String(plan.id)] : undefined));
  const form = saved?.form ?? formOf(plan?.review?.money_inputs);
  const scenario = (saved?.scenario ?? null) as Scenario;
  const setMoney = (f: Record<string, string>, sc: Scenario) => plan && s.set({ money: { ...useApp.getState().money, [String(plan.id)]: { form: f, scenario: sc } } });
  const wq = useQuery({ queryKey: ['warnings', plan?.id], enabled: !!plan && picks.length > 0, queryFn: () => api(`/yer-sec/${plan.id}/warnings`) });
  const [pinMode, setPinMode] = useState<'score' | 'payback'>('score');
  const mkey = plan ? JSON.stringify({ plan_id: plan.id, inputs: inputsOf(form) }) : '';
  const msent = useDebounced(mkey, 300);
  const money = useQuery<any>({ queryKey: ['money', msent], enabled: !!msent, retry: false,
    queryFn: ({ signal }) => api('/finance/evaluate-batch', { body: JSON.parse(msent), signal }), placeholderData: (prev: any) => prev });
  const mbusy = !!plan && (msent !== mkey || money.isFetching);
  const mOf = (seq: number) => money.data?.items?.find((x: any) => x.rank === seq);
  const ys = plan?.yer_sec;
  const view = useMemo(() => (ys ? boxAround(ys.lonlat, Math.max(1.2, ys.radius_m / 1000 * 1.35)) : undefined), [ys?.lonlat?.join(','), ys?.radius_m]);
  if (isLoading) return <p>{t('app.loading')}</p>;
  if (!plan) return <div className="padded"><Card title={t('nav.gerekce')}><ErrorBox error={error} /><p>{t('gk.needPlan')}</p><a className="btn primary" href="#yersec">{t('nav.yersec')} →</a></Card></div>;
  const c = q.data;
  const copy = async () => { if (c) { await navigator.clipboard.writeText(`${c.lonlat[1].toFixed(6)}, ${c.lonlat[0].toFixed(6)}`); s.say(t('why.copied')); } };
  const why = c?.why_cell_not_first;
  const lim: Limits = wq.data?.limits ?? DEFAULT_LIMITS;
  // in Geri dönüş mode the pin colour already shows money, so money rules stay out of the mark (no double count)
  const warnsOf = (seq: number, money = pinMode === 'score'): Warn[] => {
    const base: Warn[] = wq.data?.items?.find((x: any) => x.rank === seq)?.warnings ?? [];
    return money ? withMoney(base, mOf(seq)?.result, lim) : base;
  };
  const markFor = (p: any) => { const ws = warnsOf(p.seq); const m = markOf(ws);
    return m && { ...m, corner: cornerOf(p.lonlat, picks.filter(q => q !== p).map(q => q.lonlat)), name: pinName(p.seq, ws) }; };
  // the user's own kare is a suggestion only when it is suitable: it then carries a green tick
  const okFor = (p: any) => (p.cell === ys.cell ? t('gk.okPick', { c: ys.cell_id }) : undefined);
  return (
    <div className="vscreen ys gk">
      <h1 className="sr-only">{t('nav.gerekce')}</h1>
      {grid && <MapView bbox={view} grid={grid} values={sc} height="100%" pad={pad} buildingsOn={false} layers={['stations']}
        goTo={picks[rank - 1] ? { lonlat: picks[rank - 1].lonlat, zoom: 15.5, key: `${plan.id}:${rank}` } : undefined}
        selected={ys.cell} circles={[{ lonlat: ys.lonlat, km: ys.radius_m / 1000 }]} onPin={n => s.set({ selSeq: n })}
        rings={picks.map(p => ({ lonlat: p.lonlat, km: 0.15 }))} spot={picks.map(p => ({ lonlat: p.lonlat, km: 0.15 }))}
        lines={picks.map(p => [ys.lonlat, p.lonlat] as [[number, number], [number, number]])}
        pins={picks.map(p => pinMode === 'payback'
          ? { lonlat: p.lonlat, kind: paybackClass(mOf(p.seq)?.result?.payback_years) as any, label: String(p.seq), sub: paybackText(mOf(p.seq)?.result), big: p.seq === rank, warn: markFor(p), ok: okFor(p) }
          : { lonlat: p.lonlat, kind: p.seq === rank ? 'this' as const : 'sug' as const, label: String(p.seq), warn: markFor(p), ok: okFor(p) })} />}
      <div className={'fp ys-legend' + (leftOff ? ' noleft' : '')}><b>Puan 0–100</b><span className="ramp">{SCORE_RAMP.map(x => <i key={x} style={{ background: x }} />)}</span>
        {pinMode === 'score' && <span className="sw"><i className="dot" style={{ background: '#E89B0C' }} />bu kart</span>}
        <span className="sw"><i className="wi r" aria-hidden="true">!</i>{t('warn.legend.r')}</span>
        <span className="sw"><i className="wi o" aria-hidden="true">!</i>{t('warn.legend.o')}</span>
        {pinMode === 'payback' ? <><b>{t('lm.legend')}</b><PaybackLegend /><span className="hint">{t('warn.moneyOff')}</span></>
          : <span className="sw"><i className="dot" style={{ background: '#1F3A8A' }} />diğer öneriler</span>}</div>

      {leftOff && <button className="fp fp-show" onClick={flipLeft}>{t('nav.gerekce')} »</button>}
      {!leftOff && <aside className="fp fp-left gk-card" aria-label={t('nav.gerekce')}>
        <div className="fp-head"><h2>{t('gk.title', { r: rank })}{c?.is_pick && <span className="pill pickb">{t('ys.pick')}</span>}</h2>
          <button className="link" onClick={flipLeft}>{t('veri.hidePanel')}</button></div>
        <span className="hint">{t('gk.of', { r: rank, n: picks.length, c: ys.cell_id })}</span>
        <div className="seg sw5" role="radiogroup" aria-label="Öneri">{picks.map(p => <button key={p.seq} role="radio" aria-checked={p.seq === rank}
          onClick={() => s.set({ selSeq: p.seq - 1 })} title={pinName(p.seq, warnsOf(p.seq, true))}>{p.seq}
          {(lv => lv && <i className={'wdot ' + lv} aria-hidden="true" />)(worstOf(warnsOf(p.seq, true)))}</button>)}</div>
        <ErrorBox error={q.error} />
        {c && <>
          <div className="headrow"><div><h3 className="mah">{c.mahalle || c.cell_id}</h3>
            <span className="hint">{t('gk.sub', { c: c.cell_id, d: c.dist_to_cell_m })}</span></div><div className="r"><span className="score big">{c.score}</span>
              {mOf(rank)?.result?.payback_years != null && <><br /><span className="hint">{t('gk.paybackLine', { y: paybackText(mOf(rank).result) })}</span></>}</div></div>
          <div className="row wrap"><a className="btn blue" href={c.tkgm_url} target="_blank" rel="noopener noreferrer">{t('why.tkgmOpen')}</a>
            <button className="btn" onClick={copy}>{t('why.copy')}</button></div>
          {(ws => <div className="gkwarn">{ws.length ? <ul className="wlist" style={{ paddingLeft: 0, listStyle: 'none' }}>{ws.map((w, n) =>
            <li key={n} className={'wli ' + w.level}><i className={'wi ' + w.level} aria-hidden="true">!</i><span>{warnSentence(w, lim)}</span></li>)}</ul>
            : <p className="hint"><i className="wi ok" aria-hidden="true">✓</i>{t('warn.ok')}</p>}</div>)(warnsOf(rank, false))}
          <Setup s={c.setup} />
          <span className="cap">{t('gk.hard')}</span>
          <p className="rules">{[[c.hard_rules.slope_ok, t('gk.slope')], [c.hard_rules.not_excluded, t('gk.excluded')],
            [c.hard_rules.spacing_ok, t('gk.spacingRule', { m: c.hard_rules.spacing_min_m })]].map(([ok, txt]) =>
            <span key={String(txt)} className={ok ? 'ok' : 'bad'}>{ok ? '✓' : '✗'} {txt as string} </span>)}</p>
          <div className="headrow"><span className="cap">{t('gk.parts')}</span><span className="hint">{t('gk.partsSub')}</span></div>
          <GroupedParts parts={c.contributions} color={color} />
          <div className="headrow"><span className="cap">{t('gk.op')}</span><span className="hint">{t('gk.opSub')}</span></div>
          <OperatorChecks rows={c.operator_checks} />
          {c.compare && <details><summary>{t('gk.compare', { r: c.compare.rank })} <span className="hint">{t('gk.compareSub')}</span></summary>
            <table className="tbl"><thead><tr><th></th><th>Öneri {rank}</th><th>Öneri {c.compare.rank}</th><th>fark</th></tr></thead><tbody>
              {Object.keys(c.contributions).map(k => <tr key={k}><td>{t('crit.' + k)}</td><td>{c.contributions[k]}</td><td>{c.compare.contributions[k]}</td>
                <td className={c.compare.diff[k] > 0 ? 'ok' : c.compare.diff[k] < 0 ? 'bad' : ''}>{c.compare.diff[k] > 0 ? '+' : ''}{c.compare.diff[k]}</td></tr>)}
              <tr><td><b>Toplam</b></td><td><b>{c.score}</b></td><td><b>{c.compare.score}</b></td><td></td></tr></tbody></table></details>}
          {why && !c.is_pick && <div className="why1"><span className="cap">{t('gk.why', { c: why.cell_id })}</span>
            <p className={why.mask_reason ? 'warn' : ''}>{whySentence(why, why.cell_score < lim.min_score, lim.min_score)}</p></div>}
          <p className="hint">{c.checks_note}</p>
        </>}
      </aside>}

      {rightOff && <button className="fp fp-show fp-show-right" onClick={flipRight}>« {t('panel.money')}</button>}
      {!rightOff && <aside className="fp ys-right gk-money" aria-label={t('panel.money')}>
        <button className="link panel-hide" onClick={flipRight}>{t('panel.hideRight')}</button>
        <LiveMoney data={money.data} error={money.error} busy={mbusy} rank={rank} form={form} scenario={scenario}
          onForm={(f, sc) => setMoney(f, sc)} pinMode={pinMode} onPinMode={setPinMode}
          warns={withMoney([], mOf(rank)?.result, lim).map(w => ({ level: w.level, text: warnSentence(w, lim) }))} />
        <div className="foot col">
          <a className="btn green full" href="#guven">{t('gk.toGuven')}</a>
          {s.role !== 'karar' && <div className="row"><a className="btn grow" href="#yersec">{t('gk.toYs')}</a></div>}
        </div>
      </aside>}
    </div>
  );
}
