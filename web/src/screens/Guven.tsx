import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { api, downloadExport } from '../api/client';
import { FieldAsk } from '../components/FieldRequests';
import { SavedStrip, useStar } from '../components/PlansDrawer';
import { Card, ErrorBox, Progress } from '../components/ui';
import { Linked, PlaceLinks } from '../components/Places';
import { metres, type Place } from '../lib/places';
import { sesOf, useSes } from '../components/Socio';
import { t } from '../i18n';
import { at, openRequest, type FieldRequest } from '../lib/field';
import { boxAround } from '../lib/geo';
import { approveRule, buildChecks, countOf, decisionNote, decisionSentence, firstSentences, firstSite, moneyChanged, percentOf, type Check, type First } from '../lib/guvenonay';
import { cellName, effective, useCancel, useGrid, useJob, usePlanGrid, useScoresFor } from '../lib/hooks';
import { paybackText } from '../lib/livemoney';
import { usePanel } from '../lib/panels';
import { pickPlan } from '../lib/plans';
import { useDebounced } from '../lib/useDebounced';
import { DEFAULT_LIMITS, cornerOf, markOf, pinName, withMoney, withTrust, worstOf, type Limits, type Warn } from '../lib/warnings';
import MapView from '../map/MapView';
import { useApp } from '../store/app';

const LABEL_KIND: Record<string, 'good' | 'mid' | 'low'> = { guvenilir: 'good', orta: 'mid', tartismali: 'low' };
const f2 = (v: number) => v.toFixed(2).replace('.', ',');
const MARK: Record<string, string> = { ok: '✓', warn: '!', unknown: '?', fail: '✗' };
const wide = () => typeof innerWidth === 'number' && innerWidth > 900;
const when = (d?: string) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)} ${d.slice(11, 16)}` : '');

/** The Yönetici role sees only the district-wide backtest, as before (#74: Yönetici unchanged). */
function BacktestOnly() {
  const s = useApp();
  const { grid } = useGrid();
  const [src, setSrc] = useState('ocm2023');
  const run = useMutation({ mutationFn: () => api('/backtest', { body: { grid_id: grid!.id, source: src, weights: effective(s.weights, grid!.available), d_min: s.dmin, alpha: s.alpha } }) });
  const r = run.data;
  return <div className="grid2"><Card title={t('gv.s3')}>
    <p className="hint">{t('gv.btOnly')}</p>
    <label htmlFor="bs">{t('bt.source')}</label>
    <select id="bs" value={src} onChange={e => setSrc(e.target.value)}>{['ocm2023', 'ocm2025', 'epdk'].map(k => <option key={k} value={k}>{t('bt.' + k)}</option>)}</select>
    <button className="btn primary" disabled={!grid} onClick={() => run.mutate()}>{t('bt.run')}</button>
    <ErrorBox error={run.error} />
    {r && <><p className="big">{t('bt.hits', { n: r.n_later, h: r.hits, r: f2(r.random_mean) })}</p><p className="hint">{r.note}</p></>}
  </Card>
  <div>{grid && <MapView bbox={grid.bbox} height={620}
    pins={[...(r?.later_lonlat || []).map((p: any) => ({ lonlat: p, kind: 'later' as const })), ...(r?.picks_lonlat || []).map((p: any, q: number) => ({ lonlat: p, kind: 'pick' as const, label: String(q + 1) }))]} />}</div></div>;
}

/** Draft 24 Dec 2026: Güven and Onay are one screen. The map fills the page and goes to the chosen suggestion; the left
 *  panel holds eight checks (one sentence each) and the place to build first, the right one the suggestions and the
 *  decision box. The decision maker opens the plan the analyst sent last, with the analyst's note on top. */
export default function Guven() {
  const s = useApp();
  if (s.role === 'yonetici') return <BacktestOnly />;
  return <GuvenOnay />;
}

function GuvenOnay() {
  const s = useApp();
  const qc = useQueryClient();
  const analyst = s.role === 'analist', karar = s.role === 'karar';
  const [leftOff, flipLeft] = usePanel('guven.left');
  const [rightOff, flipRight] = usePanel('guven.right');
  const [wideScreen] = useState(wide);
  const pad = useMemo(() => (wideScreen ? { top: 110, bottom: 60, left: leftOff ? 20 : 470, right: rightOff ? 20 : 400 } : { top: 20, bottom: 20, left: 20, right: 20 }), [wideScreen, leftOff, rightOff]);

  // the plan: analyst = a saved plan opened from Planlarım, else the one from Yer seç; decision maker = the plan
  // opened from the bell or from Planlar, else the one sent last (#121: plans are switched from those lists)
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api('/plans') });
  const pick: any = pickPlan(plans.data || [], { role: s.role, planId: s.planId, viewPlanId: s.viewPlanId, karPlanId: s.karPlanId });
  const pq = useQuery({ queryKey: ['plan', pick?.id], queryFn: () => api('/plans/' + pick.id), enabled: !!pick });
  const plan = pq.data ?? null;
  const { grid } = usePlanGrid(plan);
  const sc = useScoresFor(grid, plan?.weights);
  const picks: any[] = plan?.picks || [];
  const rank = Math.min(Math.max(1, s.selSeq + 1), Math.max(1, picks.length));
  const me = picks[rank - 1];

  const ck = useQuery({ queryKey: ['checks', plan?.id, rank], enabled: !!plan && picks.length > 0, queryFn: () => api(`/yer-sec/${plan.id}/suggestions/${rank}/checks`) });
  const wq = useQuery({ queryKey: ['warnings', plan?.id], enabled: !!plan && picks.length > 0, queryFn: () => api(`/yer-sec/${plan.id}/warnings`) });
  const ses = useSes();
  // the tests: this browser's last run, else the analyst's last run kept on the plan
  const jobId = plan ? (s.trustJob && s.trustJob.planId === plan.id ? s.trustJob.id : plan.trust_job?.id) : null;
  const jq = useJob(jobId);
  const cancel = useCancel();
  const start = useMutation({ mutationFn: () => api('/trust', { body: { plan_id: plan.id } }),
    onSuccess: r => { s.set({ trustJob: { planId: plan.id, id: r.job_id } }); qc.invalidateQueries({ queryKey: ['plan', plan.id] }); } });
  // money: the values saved for each suggestion on Gerekçe kartı (24 Dec), and which one to build from them
  const money = useQuery<any>({ queryKey: ['planMoney', plan?.id], enabled: !!plan && picks.length > 0, retry: false,
    queryFn: () => api(`/plans/${plan.id}/money`) });
  const savedSeq = (seq: number) => !!money.data?.saved?.[String(seq)];
  const replay = useQuery({ queryKey: ['replay', plan?.id, plan?.current_snapshot], enabled: !!plan, staleTime: Infinity, retry: false,
    queryFn: () => api(`/plans/${plan.id}/replay`, { method: 'POST' }) });

  const [lay, setLay] = useState<Record<string, boolean>>({ trust: true, rivals: true, trafo: false, backtest: false });
  const [hl, setHl] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);   // null = the ready text written from the results
  useEffect(() => { setNote(null); }, [pick?.id]);
  const [zoomKey, setZoomKey] = useState(0);
  const [place, setPlace] = useState<{ from: [number, number]; to: [number, number]; label: string; dist: string; key: string } | null>(null);
  const showPlace = (q: Place, k: string) => setPlace({ from: q.from, to: q.lonlat, label: q.label, dist: metres(q.dist_m), key: k + ':' + Date.now() });
  const choose = (seq: number) => { s.set({ selSeq: seq - 1 }); setPlace(null); setZoomKey(k => k + 1); };
  const [reason, setReason] = useState('');
  // decision maker (#121): ★ and a note only they read; opening the plan takes its "Yeni" mark away
  const star = useStar();
  const [mine, setMine] = useState<string | null>(null);   // null = the note as it is stored
  const [mineOff, setMineOff] = useState(false);
  const mineSent = useDebounced(mine, 700);
  const saveMine = useMutation({ mutationFn: (v: { id: number; note: string }) => api(`/plans/${v.id}/my-note`, { method: 'PUT', body: { note: v.note } }),
    onSuccess: (r: any, v) => { qc.setQueryData(['plan', v.id], (old: any) => (old ? { ...old, my_note: r.my_note } : old)); qc.invalidateQueries({ queryKey: ['plans'] }); } });
  useEffect(() => { setMine(null); }, [plan?.id]);
  useEffect(() => { if (karar && plan && mineSent != null && mineSent === mine && mineSent.trim() !== (plan.my_note ?? '')) saveMine.mutate({ id: plan.id, note: mineSent }); }, [mineSent]);
  useEffect(() => {
    if (karar && plan && plan.seen === false) api(`/plans/${plan.id}/seen`, { method: 'POST' }).then(() => qc.invalidateQueries({ queryKey: ['plans'] })).catch(() => {});
  }, [plan?.id, plan?.seen]);
  const [exNote, setExNote] = useState('');
  const [exErr, setExErr] = useState<unknown>(null);
  const after = (msg: string) => (r: any) => { qc.setQueryData(['plan', r.id], { ...plan, ...r }); qc.invalidateQueries({ queryKey: ['plans'] }); s.say(msg); };
  const submit = useMutation({ mutationFn: (text: string) => api(`/plans/${plan.id}/submit`, { body: { note: text } }), onSuccess: after(t('go.submitted')) });
  const approve = useMutation({ mutationFn: () => api(`/plans/${plan.id}/approve`, { body: { reason } }), onSuccess: after(t('go.approved')) });
  const back = useMutation({ mutationFn: () => api(`/plans/${plan.id}/return`, { body: { reason } }), onSuccess: after(t('go.returnedOk')) });

  const ys = plan?.yer_sec;
  const view = useMemo(() => (ys ? boxAround(ys.lonlat, Math.max(1.2, ys.radius_m / 1000 * 1.35)) : undefined), [ys?.lonlat?.join(','), ys?.radius_m]);
  const doneR = jq.data?.status === 'done' ? jq.data.result : null;
  // when the tests finish, the map goes to the place to build first
  const [shownFirst, setShownFirst] = useState<string | null>(null);
  const firstNow = plan && doneR ? firstSite({ picks, choice: money.data?.choice, first: doneR.first }) : null;
  useEffect(() => {
    const k = firstNow && `${plan?.id}:${jobId}:${firstNow.rank}`;
    if (k && k !== shownFirst) { setShownFirst(k); choose(firstNow!.rank); }
  }, [firstNow?.rank, jobId]);
  if (plans.isLoading || pq.isLoading) return <p>{t('app.loading')}</p>;
  if (!plan) return <div className="padded"><Card title={t('go.title')}><ErrorBox error={plans.error || pq.error} /><p>{karar ? t('go.noWaiting') : t('gk.needPlan')}</p>
    {analyst && <a className="btn primary" href="#yersec">{t('nav.yersec')} →</a>}</Card></div>;

  const R = jq.data?.status === 'done' ? jq.data.result : null;
  const running = jq.data && ['queued', 'running'].includes(jq.data.status);
  const lim: Limits = wq.data?.limits ?? DEFAULT_LIMITS;
  const robOf = (seq: number) => R?.robustness?.sites?.find((x: any) => x.rank === seq);
  const mOf = (seq: number) => (savedSeq(seq) ? money.data?.items?.find((x: any) => x.rank === seq)?.result : null);
  const warnsOf = (seq: number): Warn[] => withTrust(withMoney(wq.data?.items?.find((x: any) => x.rank === seq)?.warnings ?? [], mOf(seq), lim),
    robOf(seq)?.label, robOf(seq)?.rate);
  const sesFeats: any[] = ses.data?.features || [];
  const sesMean = sesFeats.length ? sesFeats.reduce((a, f) => a + f.properties.score, 0) / sesFeats.length : null;
  const field = (plan.field || []).filter((f: any) => f.seq === rank);
  const mItem = money.data?.items?.find((x: any) => x.rank === rank);
  const checks: Check[] = buildChecks({ ck: ck.data, demand: savedSeq(rank) && mItem?.demand ? { sessions_per_day: mItem.demand.sessions_per_day, auto: mItem.auto_sessions !== false } : undefined, rob: robOf(rank), keep: R?.robustness?.thresholds?.mid ?? 0.6, bt: R?.backtest, lim,
    money: mOf(rank), ses: sesOf(ses.data, plan.district_name), sesMean,
    field, fieldAsked: (plan.field_request || []).includes(rank), fieldAskedAt: at(openRequest<FieldRequest>(plan.field_requests || [], rank)?.requested_at) });
  // the place to build first: the suggestion that came out first most often in the tests (before them: money, then score)
  const choice = money.data?.choice ?? null;
  const F: First | null = R?.first ?? null;
  const first = firstSite({ picks, choice, first: F });
  const pct = (seq: number) => percentOf(F, seq);
  const changed = !!F?.runs && !!money.data && moneyChanged(F.money_at, money.data.saved);
  const fp = first ? picks.find(q => q.seq === first.rank) : null;
  const typeOf = (q: any) => q?.charger?.current ?? q?.charger;
  const kwOf = (q: any) => q?.kw ?? q?.charger?.kw;
  const ready = fp && grid ? decisionNote({ seq: fp.seq, mahalle: fp.neighbourhood, cellId: cellName(fp.cell, grid.nx), type: typeOf(fp), kw: kwOf(fp),
    score: fp.score, basis: first!.basis, choice, payback: mOf(fp.seq)?.payback_years ?? null, n: picks.length,
    win: first!.tested ? pct(fp.seq) : null, warns: warnsOf(fp.seq), lim, facts: ck.data?.rank === fp.seq ? ck.data.facts : null }) : '';
  const noteText = note ?? ready;
  const cnt = countOf(checks);
  const rule = approveRule(checks);
  const rv = plan.review || { state: 'taslak' };
  const exportAs = async (f: string) => {
    setExNote(''); setExErr(null);
    try { const how = await downloadExport(`/plans/${plan.id}/export?format=${f}`, plan.code, f); if (how !== 'file') setExNote(t('onay.pdf.' + how)); } catch (x) { setExErr(x); }
  };

  const rob = robOf(rank);
  const badges = F?.runs ? picks.map(p => ({ lonlat: p.lonlat, n: String(p.seq), rate: `%${pct(p.seq)}`, kind: LABEL_KIND[robOf(p.seq)?.label ?? 'orta'] })) : [];
  const pins = badges.length ? [] : picks.map(p => {
    const ws = warnsOf(p.seq), m = markOf(ws);
    return { lonlat: p.lonlat, kind: p.seq === rank ? 'this' as const : 'sug' as const, label: String(p.seq), big: p.seq === rank,
      warn: m && { ...m, corner: cornerOf(p.lonlat, picks.filter(q => q !== p).map(q => q.lonlat)), name: pinName(p.seq, ws) },
      ok: p.cell === ys.cell ? t('gk.okPick', { c: ys.cell_id }) : undefined };
  });
  const BT = R?.backtest;
  const btPins = lay.backtest && BT ? [...(BT.later_lonlat || []).map((q: any) => ({ lonlat: q, kind: 'later' as const })),
    ...(BT.picks_lonlat || []).map((q: any) => ({ lonlat: q, kind: 'ghost' as const }))] : [];
  const layers = [...(lay.rivals ? ['stations'] : []), ...(lay.trafo ? ['substations'] : [])];
  const radius = ys.radius_m >= 1000 ? `${ys.radius_m / 1000} km` : `${ys.radius_m} m`;
  const tags = [{ lonlat: [ys.lonlat[0], ys.lonlat[1] + ys.radius_m / 1000 / 111.2] as [number, number], text: radius }];
  const show = (c: Check) => { if (!c.hl) return; setHl(c.key); setLay(l => ({ ...l, [c.hl!]: true })); };
  const steps = ['taslak', 'gonderildi', 'karar'] as const;
  const stepCls = (k: string) => {
    const at = rv.state === 'taslak' ? 0 : rv.state === 'gonderildi' ? 1 : 2;
    const n = steps.indexOf(k as any);
    return n < at ? 'done' : n === at ? (rv.state === 'geri_gonderildi' ? 'back' : 'on') : '';
  };

  return (
    <div className="vscreen ys go">
      <h1 className="sr-only">{t('go.title')}</h1>
      {grid && <MapView bbox={view} grid={grid} values={sc} height="100%" pad={pad} buildingsOn={false} layers={layers}
        goTo={me ? { lonlat: me.lonlat, zoom: 16, key: `${plan.id}:${rank}:${zoomKey}` } : undefined} place={place}
        selected={ys.cell} circles={[{ lonlat: ys.lonlat, km: ys.radius_m / 1000 }]} rings={picks.map(p => ({ lonlat: p.lonlat, km: 0.15 }))}
        spot={lay.backtest ? [] : picks.map(p => ({ lonlat: p.lonlat, km: 0.15 }))}
        lines={picks.map(p => [ys.lonlat, p.lonlat] as [[number, number], [number, number]])}
        badges={badges} tags={tags} pins={[...btPins, ...pins]} onPin={n => { const k = n - btPins.length; if (k >= 0 && pins[k]) choose(k + 1); }} />}

      <SavedStrip plan={plan} />
      {me && <div className="gofocus" role="status">{t('go.focusCard', { m: me.neighbourhood || `Öneri ${rank}`, s: Math.round(me.score), type: me.charger?.current ?? me.charger, kw: me.kw ?? me.charger?.kw ?? '' })}
        {rob && <> · {t('go.sturdy.' + rob.label)}</>}
        {(lv => lv && <> · <i className={'wi ' + lv} aria-hidden="true">!</i>{t(lv === 'r' ? 'warn.legend.r' : 'warn.legend.o')}</>)(worstOf(warnsOf(rank)))}</div>}

      {leftOff && <button className="fp fp-show" onClick={flipLeft}>{t('go.title')} »</button>}
      {!leftOff && <aside className="fp fp-left go-left" aria-label={t('go.title')}>
        <div className="fp-head"><h2>{t('go.title')}</h2>
          {karar && <button className={'btn sm star' + (plan.saved ? ' on' : '')} aria-pressed={!!plan.saved} disabled={star.isPending}
            onClick={() => star.mutate({ id: plan.id, code: plan.code, saved: !!plan.saved })}>{t(plan.saved ? 'pl.starOn' : 'pl.star')}</button>}
          <button className="link" onClick={flipLeft}>{t('veri.hidePanel')}</button></div>
        <span className="hint">{plan.code} · {plan.district_name} · {t('app.planCell', { c: ys.cell_id })}{plan.created_at && <> · <b>{when(plan.created_at)}</b></>}</span>
        <ErrorBox error={star.error} />
        <div className="gosteps" aria-label={t('go.status.' + rv.state)}>{steps.map(k => <span key={k} className={stepCls(k)}>{t(k === 'taslak' ? 'go.step1' : k === 'gonderildi' ? 'go.step2' : 'go.step3')}</span>)}</div>
        {rv.state === 'geri_gonderildi' && rv.reason && <p className="gostrip" role="alert">{t('go.returned', { r: rv.reason })}</p>}
        {plan.stale && <p className="warn" role="alert">{t('go.stale')}</p>}
        {plan.data_changed && !plan.stale && <p className="warn">{t('go.dataChanged')}</p>}

        <p className="say" aria-live="polite"><b>{decisionSentence(checks)}</b></p>
        <div className="gobar" role="img" aria-label={decisionSentence(checks)}>{(['ok', 'warn', 'unknown', 'fail'] as const).map(k => cnt[k] ? <i key={k} className={k} style={{ flex: cnt[k] }} /> : null)}</div>

        {analyst && <button className="btn green full" disabled={!!running || start.isPending} onClick={() => start.mutate()}>{t('go.runAll')}</button>}
        <ErrorBox error={start.error} />
        {running && <Progress value={jq.data.progress ?? 0} onCancel={analyst ? () => cancel.mutate(String(jobId)) : undefined} />}
        {jq.data?.status === 'failed' && <p className="bad">{String(jq.data.error || '').split('\n')[0]}</p>}
        <p className="hint">{plan.trust_job ? t('go.ranAt', { at: when(plan.trust_job.at), who: t('roles.' + plan.trust_job.role) }) : karar ? t('go.notRunKarar') : t('go.notRun')}</p>
        {first && fp && <section className={'gofirst' + (R ? ' on' : '')} aria-label={t('go.first')} aria-live="polite">
          <span className="cap">{t('go.first')}</span>
          <button className="gofirst-name" onClick={() => choose(fp.seq)}><span className="badge">{fp.seq}</span>
            <b>{t('go.firstSay', { r: fp.seq, m: fp.neighbourhood || '' })}</b>
            <span className="hint"><b className={typeOf(fp) === 'DC' ? 'dc' : 'ac'}>{typeOf(fp)} {kwOf(fp)} kW</b>
              {mOf(fp.seq) && <> · {paybackText(mOf(fp.seq), ' yıl')}</>}</span></button>
          {first.tested && <b className="gofirst-pct">%{pct(fp.seq)}</b>}
          {(first.tested ? firstSentences({ first: F, rank: fp.seq, changed }) : [t('go.firstRun')]).map(x => <p key={x} className="hint">{x}</p>)}
        </section>}

        <h3>{t('go.checks', { r: rank })}</h3>
        <ErrorBox error={ck.error} />
        {place && <p className="hint placebar">{t('pl.shown', { l: place.label, d: place.dist })} <button className="link small" onClick={() => setPlace(null)}>{t('pl.hide')}</button></p>}
        <PlaceLinks places={wq.data?.items?.find((x: any) => x.rank === rank)?.places} show={showPlace}>
        <ol className="gochecks">{checks.map(c => <li key={c.key} className={c.state + (hl === c.key ? ' on' : '')}>
          <span className="st" aria-label={t('go.st.' + c.state)}>{MARK[c.state]}</span>
          <span><b>{t('go.c.' + c.key)}</b><Linked text={c.text} /></span>
          {c.hl ? <button className="link" onClick={() => show(c)} aria-label={t('go.showMap') + ': ' + t('go.c.' + c.key)}>◉</button> : <span />}
          {c.act && <span className="act">
            {c.act === 'money' && <a href="#gerekce">{t('go.money.open')}</a>}
            {c.act === 'ask' && <span className="hint">{t('go.grid.ask')}</span>}
            {c.act === 'run' && analyst && !R && <span className="hint">{t('go.runAll')} ↑</span>}
          </span>}
        </li>)}</ol>
        </PlaceLinks>
        <FieldAsk plan={plan} rank={rank} analyst={analyst} />

        <div className="foot"><a className="btn" href="#gerekce">{t('go.toGk')}</a></div>
      </aside>}

      <div className={'fp ys-legend' + (leftOff ? ' noleft' : '')}>{(['guvenilir', 'orta', 'tartismali'] as const).map(k => <span key={k} className="sw"><i className={'dot ' + LABEL_KIND[k]} />{t('go.sturdy.' + k)}</span>)}
        <span className="sw"><i className="wtri r" aria-hidden="true">!</i>{t('warn.legend.r')}</span>
        <span className="sw"><i className="wtri o" aria-hidden="true">!</i>{t('warn.legend.o')}</span>
        <span className="sw"><i className="wtri u" aria-hidden="true">?</i>{t('warn.legend.u')}</span>
        <span className="sw"><i className="box" />{t('ys.legend.cell')}</span></div>

      {rightOff && <button className="fp fp-show fp-show-right" onClick={flipRight}>« {t('go.list', { n: picks.length })}</button>}
      {!rightOff && <aside className="fp ys-right" aria-label={t('go.list', { n: picks.length })}>
        <div className="fp-head"><h2>{t('go.list', { n: picks.length })}</h2><button className="link" onClick={flipRight}>{t('panel.hideRight')}</button></div>
        <p className="hint plshown">{plan.code} · {plan.district_name} · {t('go.status.' + rv.state)} · {t(karar ? 'pl.switchKarar' : 'pl.switch')}</p>
        <ol className="sugs">{(first?.tested ? first.order.map(r => picks.find(p => p.seq === r)).filter(Boolean) : picks).map((p: any) => { const x = robOf(p.seq); const lv = worstOf(warnsOf(p.seq)); const pc = first?.tested ? pct(p.seq) : null; return <li key={p.seq}>
          <button className={'sug' + (p.seq === rank ? ' on' : '')} aria-current={p.seq === rank} onClick={() => choose(p.seq)} aria-label={pinName(p.seq, warnsOf(p.seq))}>
            <span className="badge">{p.seq}</span>
            <span className="body"><b>{p.neighbourhood || `Öneri ${p.seq}`}</b>{p.cell === ys.cell && <span className="pill pickb">{t('ys.pick')}</span>}
              {first?.rank === p.seq && <span className="pill firstb">{t('go.first')}</span>}<br />
              <span className="hint">{x ? <>{t('go.sturdy.' + x.label)} · </> : null}<b className={(p.charger?.current ?? p.charger) === 'DC' ? 'dc' : 'ac'}>{p.charger?.current ?? p.charger} {p.kw ?? p.charger?.kw} kW</b> · {t('go.fit', { s: Math.round(p.score) })}</span></span>
            <span className="winpct">{lv && <i className={'wi ' + lv} aria-hidden="true">!</i>}{pc != null && <b>%{pc}</b>}</span></button></li>; })}</ol>

        <section className="gobox" aria-label={t('go.reason')}>
          <h3>{t('go.status.' + rv.state)}</h3>
          {karar && rv.at && rv.state !== 'taslak' && <p className="hint">{t('go.lastSent', { c: plan.code, at: when(rv.at) })}</p>}
          {rv.note && <div className="gonote-read"><span className="cap">{t('go.analystNoteHead')}</span><p>{rv.note}</p></div>}
          {analyst && <>
            <div className="headrow"><label className="cap" htmlFor="gonote">{t('go.note')}</label>
              {note != null && <button className="link small" onClick={() => setNote(null)}>{t('go.noteReset')}</button>}</div>
            <textarea id="gonote" rows={6} value={noteText} onChange={e => setNote(e.target.value)} />
            <p className="hint">{t('go.noteHint')}</p>
            <button className="btn primary full" disabled={submit.isPending || rv.state === 'gonderildi' || rv.state === 'onaylandi'} onClick={() => submit.mutate(noteText)}>
              {rv.state === 'geri_gonderildi' ? t('go.resubmit') : t('go.submit')}</button>
            <ErrorBox error={submit.error} />
          </>}
          {karar && <>
            {rv.state !== 'gonderildi' && rv.state !== 'onaylandi' && <p className="hint">{t('go.notSubmitted')}</p>}
            {rule.blocked && <p className="bad">{t('go.failBlocks')}</p>}
            <label className="cap" htmlFor="goreason">{t('go.reason')}</label>
            {rule.needReason > 0 && <p className="hint">{t('go.reasonNeed', { n: rule.needReason })}</p>}
            <textarea id="goreason" value={reason} placeholder={t('go.reasonPh')} onChange={e => setReason(e.target.value)} />
            <div className="row">
              <button className="btn primary grow" disabled={rule.blocked || !reason.trim() || rv.state !== 'gonderildi' || approve.isPending} onClick={() => approve.mutate()}>{t('go.approve')}</button>
              <button className="btn grow" disabled={!reason.trim() || rv.state !== 'gonderildi' || back.isPending} onClick={() => back.mutate()}>{t('go.return')}</button></div>
            <ErrorBox error={approve.error || back.error} />
          </>}
          {plan.approvals?.map((a: any, q: number) => <p key={q} className="ok">{t('onay.approved', { role: t('roles.' + a.role) })}: {a.reason} · {when(a.approved_at)}</p>)}
          <div className="row wrap">
            <button className="btn blue" onClick={() => exportAs('pdf')}>{t('go.report')}</button>
            {analyst && <details className="more"><summary className="btn">{t('go.more')}</summary>
              <div className="row wrap">{(['geojson', 'csv', 'gpkg'] as const).map(f => <button key={f} className="btn" onClick={() => exportAs(f)}>{f.toUpperCase()}</button>)}</div></details>}
          </div>
          {exNote && <p className="hint" role="status">{exNote}</p>}
          <ErrorBox error={exErr} />
          {replay.data && <p className={replay.data.identical ? 'hint' : 'bad'}>{t(replay.data.identical ? 'go.replay' : 'go.replayBad')}</p>}
        </section>
      </aside>}

      {karar && (mineOff ? <button className="fp go-mine off" onClick={() => setMineOff(false)}>{t('pl.mine')}{plan.my_note ? ' ●' : ''}</button>
        : <section className="fp go-mine" aria-label={t('pl.mine')}>
          <div className="headrow"><label htmlFor="gomine"><b>{t('pl.mine')}</b> <span className="hint">{t('pl.mineOnly')}</span></label>
            <button className="link small" onClick={() => setMineOff(true)}>{t('pl.mineHide')}</button></div>
          <textarea id="gomine" rows={2} maxLength={2000} value={mine ?? plan.my_note ?? ''} placeholder={t('pl.minePh')} onChange={e => setMine(e.target.value)} />
          <p className="hint">{t(saveMine.isPending ? 'pl.mineSaving' : 'pl.mineAuto')}</p>
          <ErrorBox error={saveMine.error} />
        </section>)}
    </div>
  );
}
