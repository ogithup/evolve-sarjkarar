import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api } from '../api/client';
import { Card, ErrorBox } from '../components/ui';
import { Linked, PlaceLinks } from '../components/Places';
import { metres, type Place } from '../lib/places';
import { usePanel } from '../lib/panels';
import { OperatorChecks, Setup } from '../components/Recommend';
import { GroupedParts } from '../components/Importance';
import { whySentence } from '../lib/groups';
import { ctxOfPoints, moneyNote, warnFull, whyDiff, partLine, type Facts } from '../lib/facts';
import { CRITERIA } from '../lib/criteria';
import { LiveMoney } from '../components/LiveMoney';
import { SavedStrip } from '../components/PlansDrawer';
import { formOf, inputsOf, paybackText } from '../lib/livemoney';
import { useDebounced } from '../lib/useDebounced';
import { DEFAULT_LIMITS, cornerOf, markOf, pinName, withMoney, worstOf, type Limits, type Warn } from '../lib/warnings';
import { t } from '../i18n';
import { boxAround } from '../lib/geo';
import { usePlanGrid, useCriteria, useScoresFor, useYerSecPlan } from '../lib/hooks';
import MapView, { SCORE_RAMP } from '../map/MapView';
import { useApp } from '../store/app';

const wide = () => typeof innerWidth === 'number' && innerWidth > 900;
/** "Sert kurallar" as sentences (24 Dec): one per rule, the spacing one names the nearest suggestion. */
function hardSentences(c: any): { ok: boolean; head: string; body: string }[] {
  const hr = c.hard_rules, sp = c.places?.spacing, m = hr.spacing_min_m;
  const split = (s: string) => { const i = s.indexOf('. '); return { head: s.slice(0, i + 1), body: s.slice(i + 2) }; };
  return [
    { ok: hr.slope_ok, ...split(t(hr.slope_ok ? 'ys.ck.slope' : 'ys.ck.slopeBad')) },
    { ok: hr.not_excluded, ...split(t(hr.not_excluded ? 'gk.hr.zoneOk' : 'gk.hr.zoneBad')) },
    { ok: hr.spacing_ok, ...split(sp ? t(hr.spacing_ok ? 'gk.hr.spacingOk' : 'gk.hr.spacingBad', { r: sp.rank, d: nfm(sp.dist_m), m })
      : t('gk.hr.spacingAlone', { m })) },
  ];
}
const nfm = (v: number) => Math.round(v).toLocaleString('tr-TR');

const when = (d?: string) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)} ${d.slice(11, 16)}` : '');

/** "Hangisi kurulmalı?" (24 Dec): from the money values saved for each suggestion (GET /plans/{id}/money). */
function ChoiceBox(p: { choice: any; items: any[] | undefined; saved: Record<string, any> | undefined; picks: any[]; onPick: (seq: number) => void }) {
  const c = p.choice;
  if (!c) return null;
  const res = (seq: number) => (p.saved?.[String(seq)] ? p.items?.find(x => x.rank === seq)?.result : null);
  const yr = (seq: number) => paybackText(res(seq), ' yıl');
  const say = c.rank == null ? t('gk.ch.none')
    : t('gk.ch.best', { r: c.rank, y: yr(c.rank) }) + (c.runner_up ? ' ' + t(c.tie ? 'gk.ch.tie' : 'gk.ch.second', { r: c.runner_up.rank, y: yr(c.runner_up.rank) }) : '');
  return <section className={'choice' + (c.final ? ' final' : '')} aria-live="polite">
    <span className="cap">{t('gk.ch.title')}</span>
    <p><b>{say}</b></p>
    {c.missing.length > 0 && <p className="warn small">{t(c.rank == null ? 'gk.ch.missingAll' : 'gk.ch.missing', { list: c.missing.join(', ') })}</p>}
    <table className="tbl"><tbody>{p.picks.map(q => <tr key={q.seq} className={q.seq === c.rank ? 'best' : ''} onClick={() => p.onPick(q.seq)}>
      <td>Öneri {q.seq}</td><td className="hint">{q.neighbourhood || ''}</td>
      <td className="r">{p.saved?.[String(q.seq)] ? yr(q.seq) : <span className="hint">{t('gk.ch.notSaved')}</span>}</td></tr>)}</tbody></table>
    <p className="hint">{t('gk.ch.rule', { y: String(c.rule?.tie_years ?? 0.5).replace('.', ',') })}</p>
  </section>;
}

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
  // live money panel (24 Dec): every suggestion has its own values. What is typed stays as a draft in the store until
  // "Kaydet" (PUT /plans/{id}/money); every suggestion is priced 300 ms after the last keystroke with its own values.
  const qc = useQueryClient();
  const pm = useQuery<any>({ queryKey: ['planMoney', plan?.id], enabled: !!plan && picks.length > 0, queryFn: () => api(`/plans/${plan.id}/money`) });
  const savedOf = (seq: number) => pm.data?.saved?.[String(seq)];
  const drafts = useApp(st => (plan ? st.money[String(plan.id)] : undefined));
  const formFor = (seq: number): Record<string, string> => drafts?.forms?.[String(seq)] ?? formOf(savedOf(seq)?.inputs);
  const form = formFor(rank);
  const dirty = !!drafts?.forms?.[String(rank)];
  const setDraft = (seqs: number[], f: Record<string, string> | null) => {
    if (!plan) return;
    const all = useApp.getState().money, cur = all[String(plan.id)] ?? {};
    const forms = { ...(cur.forms ?? {}) }, scen = { ...(cur.scen ?? {}) };
    for (const q of seqs) { if (f) { forms[String(q)] = f; scen[String(q)] = 'elle'; } else { delete forms[String(q)]; delete scen[String(q)]; } }
    s.set({ money: { ...all, [String(plan.id)]: { forms, scen } } });
  };
  const setMoney = (f: Record<string, string>) => setDraft([rank], f);
  const saveMoney = useMutation({ mutationFn: () => api(`/plans/${plan.id}/money`, { method: 'PUT', body: { seq: rank, inputs: inputsOf(form), scenario: 'elle' } }),
    onSuccess: d => { qc.setQueryData(['planMoney', plan.id], d); setDraft([rank], null); qc.invalidateQueries({ queryKey: ['plans'] }); s.say(t('gk.moneySaved', { r: rank })); } });
  const copyAll = () => { setDraft(picks.map(p => p.seq).filter(q => q !== rank), form); s.say(t('gk.moneyCopied')); };
  const wq = useQuery({ queryKey: ['warnings', plan?.id], enabled: !!plan && picks.length > 0, queryFn: () => api(`/yer-sec/${plan.id}/warnings`) });
  const [place, setPlace] = useState<{ from: [number, number]; to: [number, number]; label: string; dist: string; key: string } | null>(null);
  const showPlace = (q: Place, k: string) => setPlace({ from: q.from, to: q.lonlat, label: q.label, dist: metres(q.dist_m), key: k + ':' + Date.now() });
  // money answer of one suggestion: only after "Geri dönüşü hesapla" (POST /finance/evaluate-batch for that suggestion);
  // a suggestion with saved values shows its saved answer (GET /plans/{id}/money) without pressing anything
  const [calcs, setCalcs] = useState<Record<string, { key: string; item: any; data: any }>>({});
  const calc = useMutation({
    mutationFn: (v: { pid: number; rank: number; key: string; inputs: Record<string, number> }) =>
      api('/finance/evaluate-batch', { body: { plan_id: v.pid, inputs: {}, ranks: [v.rank], per_rank: { [v.rank]: v.inputs } } }),
    onSuccess: (d, v) => setCalcs(c => ({ ...c, [`${v.pid}:${v.rank}`]: { key: v.key, item: d.items.find((x: any) => x.rank === v.rank), data: d } })) });
  const curKey = JSON.stringify(inputsOf(form));
  // "how much is enough" for every box of this suggestion: worked out on its own cell and charger type, 350 ms after the last keystroke
  const thKey = useDebounced(curKey, 350);
  const thq = useQuery<any>({ queryKey: ['thresholds', plan?.id, rank, thKey], enabled: !!plan && picks.length > 0, placeholderData: keepPreviousData,
    queryFn: () => api('/finance/thresholds', { body: { plan_id: plan.id, rank, inputs: JSON.parse(thKey) } }) });
  const shownOf = (seq: number): { key: string; item: any; data: any } | null => {
    const c = plan && calcs[`${plan.id}:${seq}`];
    if (c) return c;
    const sv = savedOf(seq), item = pm.data?.items?.find((x: any) => x.rank === seq);
    return sv && item ? { key: JSON.stringify(inputsOf(formOf(sv.inputs))), item, data: pm.data } : null;
  };
  const mOf = (seq: number) => shownOf(seq)?.item;
  const shown = shownOf(rank);
  const ys = plan?.yer_sec;
  const view = useMemo(() => (ys ? boxAround(ys.lonlat, Math.max(1.2, ys.radius_m / 1000 * 1.35)) : undefined), [ys?.lonlat?.join(','), ys?.radius_m]);
  if (isLoading) return <p>{t('app.loading')}</p>;
  if (!plan) return <div className="padded"><Card title={t('nav.gerekce')}><ErrorBox error={error} /><p>{t('gk.needPlan')}</p><a className="btn primary" href="#yersec">{t('nav.yersec')} →</a></Card></div>;
  const c = q.data;
  const copy = async () => { if (c) { await navigator.clipboard.writeText(`${c.lonlat[1].toFixed(6)}, ${c.lonlat[0].toFixed(6)}`); s.say(t('why.copied')); } };
  const why = c?.why_cell_not_first;
  const lim: Limits = wq.data?.limits ?? DEFAULT_LIMITS;
  const warnsOf = (seq: number, money = true): Warn[] => {
    const base: Warn[] = wq.data?.items?.find((x: any) => x.rank === seq)?.warnings ?? [];
    return money ? withMoney(base, mOf(seq)?.result, lim) : base;
  };
  const markFor = (p: any) => { const ws = warnsOf(p.seq); const m = markOf(ws);
    return m && { ...m, corner: cornerOf(p.lonlat, picks.filter(q => q !== p).map(q => q.lonlat)), name: pinName(p.seq, ws) }; };
  // the user's own kare is a suggestion only when it is suitable: it then carries a green tick
  const okFor = (p: any) => (p.cell === ys.cell ? t('gk.okPick', { c: ys.cell_id }) : undefined);
  return (
    <div className="vscreen ys gk">
      <SavedStrip plan={plan} />
      <h1 className="sr-only">{t('nav.gerekce')}</h1>
      {grid && <MapView bbox={view} grid={grid} values={sc} height="100%" pad={pad} buildingsOn={false} layers={['stations']}
        goTo={picks[rank - 1] ? { lonlat: picks[rank - 1].lonlat, zoom: 15.5, key: `${plan.id}:${rank}` } : undefined}
        selected={ys.cell} circles={[{ lonlat: ys.lonlat, km: ys.radius_m / 1000 }]} onPin={n => { setPlace(null); s.set({ selSeq: n }); }}
        place={place && c?.rank === rank ? place : null}
        rings={picks.map(p => ({ lonlat: p.lonlat, km: 0.15 }))} spot={picks.map(p => ({ lonlat: p.lonlat, km: 0.15 }))}
        lines={picks.map(p => [ys.lonlat, p.lonlat] as [[number, number], [number, number]])}
        pins={picks.map(p => ({ lonlat: p.lonlat, kind: p.seq === rank ? 'this' as const : 'sug' as const, label: String(p.seq), warn: markFor(p), ok: okFor(p) }))} />}
      <div className={'fp ys-legend' + (leftOff ? ' noleft' : '')}><b>Puan 0–100</b><span className="ramp">{SCORE_RAMP.map(x => <i key={x} style={{ background: x }} />)}</span>
        <span className="sw"><i className="dot" style={{ background: '#E89B0C' }} />bu kart</span>
        <span className="sw"><i className="wtri r" aria-hidden="true">!</i>{t('warn.legend.r')}</span>
        <span className="sw"><i className="wtri o" aria-hidden="true">!</i>{t('warn.legend.o')}</span>
        <span className="sw"><i className="wtri u" aria-hidden="true">?</i>{t('warn.legend.u')}</span>
        <span className="sw"><i className="dot" style={{ background: '#1F3A8A' }} />diğer öneriler</span></div>

      {leftOff && <button className="fp fp-show" onClick={flipLeft}>{t('nav.gerekce')} »</button>}
      {!leftOff && <aside className="fp fp-left gk-card" aria-label={t('nav.gerekce')}>
        <div className="fp-head"><h2>{t('gk.title', { r: rank })}{c?.is_pick && <span className="pill pickb">{t('ys.pick')}</span>}</h2>
          <button className="link" onClick={flipLeft}>{t('veri.hidePanel')}</button></div>
        <span className="hint">{t('gk.of', { r: rank, n: picks.length, c: ys.cell_id })}</span>
        <div className="seg sw5" role="radiogroup" aria-label="Öneri">{picks.map(p => <button key={p.seq} role="radio" aria-checked={p.seq === rank}
          onClick={() => { setPlace(null); s.set({ selSeq: p.seq - 1 }); }} title={pinName(p.seq, warnsOf(p.seq, true)) + (savedOf(p.seq) ? ' · ' + t('gk.moneyIsSaved') : '')}>{p.seq}
          {savedOf(p.seq) && <i className="saved" aria-hidden="true">₺</i>}
          {(lv => lv && <i className={'wdot ' + lv} aria-hidden="true" />)(worstOf(warnsOf(p.seq, true)))}</button>)}</div>
        <ErrorBox error={q.error} />
        {c && <PlaceLinks places={c.places} show={showPlace}>
          {place && <p className="hint placebar">{t('pl.shown', { l: place.label, d: place.dist })} <button className="link small" onClick={() => setPlace(null)}>{t('pl.hide')}</button></p>}
          <div className="headrow"><div><h3 className="mah">{c.mahalle || c.cell_id}</h3>
            <span className="hint">{t('gk.sub', { c: c.cell_id, d: c.dist_to_cell_m })}</span></div><div className="r"><span className="score big">{c.score}</span>
              {mOf(rank)?.result?.payback_years != null && <><br /><span className="hint">{t('gk.paybackLine', { y: paybackText(mOf(rank).result) })}</span></>}</div></div>
          <div className="row wrap"><a className="btn blue" href={c.tkgm_url} target="_blank" rel="noopener noreferrer">{t('why.tkgmOpen')}</a>
            <button className="btn" onClick={copy}>{t('why.copy')}</button></div>
          {(ws => <div className="gkwarn">{ws.length ? <ul className="wlist" style={{ paddingLeft: 0, listStyle: 'none' }}>{ws.map((w, n) =>
            <li key={n} className={'wli ' + w.level}><i className={'wi ' + w.level} aria-hidden="true">{w.level === 'u' ? '?' : '!'}</i><span><span className="sr-only">{t('warn.legend.' + w.level)}: </span><Linked text={warnFull(w, lim, c.facts, ctxOfPoints(c.contributions, c.facts?.crit))} /></span></li>)}</ul>
            : <p className="hint"><i className="wi ok" aria-hidden="true">✓</i>{t('warn.ok')}</p>}</div>)(warnsOf(rank, false))}
          <Setup s={c.setup} facts={c.facts} />
          <span className="cap">{t('gk.hard')}</span>
          <ul className="cklist">{hardSentences(c).map((x, n) => <li key={n} className={x.ok ? 'ok' : 'bad'}><i aria-hidden="true">{x.ok ? '✓' : '✕'}</i>
            <span><b>{x.head}</b> <Linked text={x.body} /></span></li>)}</ul>
          <div className="headrow"><span className="cap">{t('gk.parts')}</span><span className="hint">{t('gk.partsSub')}</span></div>
          <GroupedParts parts={c.contributions} color={color} lines={Object.fromEntries(CRITERIA.map(k => [k, partLine(k, c.facts as Facts)]))} />
          <div className="headrow"><span className="cap">{t('gk.op')}</span><span className="hint">{t('gk.opSub')}</span></div>
          <OperatorChecks rows={c.operator_checks} facts={c.facts} lim={lim} />
          {why && !c.is_pick && <div className="why1"><span className="cap">{t('gk.why', { c: why.cell_id })}</span>
            <p className={why.mask_reason ? 'warn' : ''}>{whySentence(why, why.cell_score < lim.min_score, lim.min_score)}{!why.mask_reason && !why.is_suggestion && <> <Linked text={whyDiff(why.main_diff ?? [], c.chosen_facts, c.best_facts, { mine: why.cell_id, rank: why.best_rank })} /></>}</p></div>}
          <p className="hint">{c.checks_note}</p>
        </PlaceLinks>}
      </aside>}

      {rightOff && <button className="fp fp-show fp-show-right" onClick={flipRight}>« {t('panel.money')}</button>}
      {!rightOff && <aside className="fp ys-right gk-money" aria-label={t('panel.money')}>
        <button className="link panel-hide" onClick={flipRight}>{t('panel.hideRight')}</button>
        <ChoiceBox choice={pm.data?.choice} items={pm.data?.items} saved={pm.data?.saved} picks={picks} onPick={q => s.set({ selSeq: q - 1 })} />
        <LiveMoney rank={rank} form={form} onForm={setMoney} base={pm.data} shown={shown} th={thq.data?.rank === rank ? thq.data : null} stale={!!shown && shown.key !== curKey}
          busy={calc.isPending} error={calc.error} onCalc={() => calc.mutate({ pid: plan.id, rank, key: curKey, inputs: inputsOf(form) })}
          demandNote={(it => (it?.demand && c && c.rank === rank ? moneyNote(it.demand, !Object.keys(inputsOf(form)).includes('sessions_per_day'), c.facts, lim) : undefined))(pm.data?.items?.find((x: any) => x.rank === rank))} />

        <div className="foot col">
        <div className="moneysave">
            <p className={'hint' + (dirty ? ' warnline' : '')}>{dirty ? t('gk.moneyDirty', { r: rank }) : savedOf(rank) ? t('gk.moneySavedAt', { r: rank, at: when(savedOf(rank).at) }) : t('gk.moneyNone', { r: rank })}</p>
            {s.role === 'analist' && <div className="row wrap">
              <button className="btn primary grow" disabled={!dirty || saveMoney.isPending} onClick={() => saveMoney.mutate()}>{t('gk.moneySave', { r: rank })}</button>
              {picks.length > 1 && <button className="btn" onClick={copyAll}>{t('gk.moneyCopy')}</button>}
              {dirty && <button className="link small" onClick={() => setDraft([rank], null)}>{t('gk.moneyUndo')}</button>}</div>}
            <ErrorBox error={saveMoney.error} />
          </div>
          <a className="btn green full" href="#guven">{t('gk.toGuven')}</a>
          {s.role !== 'karar' && <div className="row"><a className="btn grow" href="#yersec">{t('gk.toYs')}</a></div>}
        </div>
      </aside>}
    </div>
  );
}
