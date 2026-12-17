import { useMutation, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api } from '../api/client';
import { Bar, Card, ErrorBox, Progress } from '../components/ui';
import { pc, t } from '../i18n';
import { boxAround } from '../lib/geo';
import { effective, useCancel, useGrid, useJob, usePlanGrid, useScoresFor, useYerSecPlan } from '../lib/hooks';
import MapView from '../map/MapView';
import { rateOf } from '../lib/v2';
import { useApp } from '../store/app';

const TESTS = ['all', 'weights_40', 'data_error', 'cell_size'] as const;
const LABEL_KIND: Record<string, 'good' | 'mid' | 'low'> = { guvenilir: 'good', orta: 'mid', tartismali: 'low' };
const f2 = (v: number) => v.toFixed(2).replace('.', ',');
const mark = (v: boolean | null) => (v == null ? <span className="q" title="veri yok">?</span> : v ? <span className="ok">✓</span> : <span className="bad">✗</span>);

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

/** #77: one screen for robustness, scenarios, backtest and operator checks; one POST /trust job. */
export default function Guven() {
  const s = useApp();
  if (s.role === 'yonetici') return <BacktestOnly />;
  return <GuvenPlan />;
}

function GuvenPlan() {
  const s = useApp();
  const { plan, error, isLoading } = useYerSecPlan();
  const { grid } = usePlanGrid(plan);
  const sc = useScoresFor(grid, plan?.weights);
  const presets = useQuery({ queryKey: ['presets-levels'], queryFn: () => api('/scenarios/presets') });
  const [a, setA] = useState('trafik');
  const [b, setB] = useState('nufus');
  const [src, setSrc] = useState('ocm2023');
  const [test, setTest] = useState<typeof TESTS[number]>('all');
  const job = s.trustJob && plan && s.trustJob.planId === plan.id ? s.trustJob.id : null;
  const start = useMutation({ mutationFn: () => api('/trust', { body: { plan_id: plan.id, a, b, source: src } }),
    onSuccess: r => s.set({ trustJob: { planId: plan.id, id: r.job_id } }) });
  const jq = useJob(job);
  const cancel = useCancel();
  const ys = plan?.yer_sec;
  const view = useMemo(() => (ys ? boxAround(ys.lonlat, Math.max(1.2, ys.radius_m / 1000 * 1.35)) : undefined), [ys?.lonlat?.join(','), ys?.radius_m]);
  if (isLoading) return <p>{t('app.loading')}</p>;
  if (!plan) return <Card title={t('gv.title')}><ErrorBox error={error} /><p>{t('gk.needPlan')}</p><a className="btn primary" href="#yersec">{t('nav.yersec')} →</a></Card>;
  const picks: any[] = plan.picks;
  const R = jq.data?.status === 'done' ? jq.data.result : null;
  const running = jq.data && ['queued', 'running'].includes(jq.data.status);
  const name = (rank: number) => picks.find(p => p.seq === rank)?.neighbourhood || `Öneri ${rank}`;
  const sites = (R?.robustness?.sites || []).map((x: any) => ({ ...x, ...rateOf(x, test) }));
  const counts = { guvenilir: 0, orta: 0, tartismali: 0 } as Record<string, number>;
  for (const x of sites) counts[x.label]++;
  const kindOf = (rank: number) => { const x = sites.find((y: any) => y.rank === rank); return x ? LABEL_KIND[x.label] : 'sug' as const; };
  const SC = R?.scenarios, BT = R?.backtest, D = SC?.district;
  const best = (i: number, hi: boolean, arr: number[]) => (hi ? arr[i] > arr[1 - i] + 0.004 : arr[i] < arr[1 - i] - 0.004) ? 'best' : '';
  const opts = presets.data || [];
  return (
    <div className="y3">
      <Card className="ys-left" panel="guven.left" name={t('panel.robust')}>
        <div className="headrow"><h2>{t('gv.title')}</h2><span className="hint">{t('gv.sub')}</span></div>
        <button className="btn green full" disabled={!!running || start.isPending} onClick={() => start.mutate()}>{t('gv.runAll')}</button>
        <ErrorBox error={start.error} />
        {running && <Progress value={jq.data.progress ?? 0} onCancel={() => cancel.mutate(String(job))} />}
        {jq.data?.status === 'failed' && <p className="bad">{String(jq.data.error || '').split('\n')[0]}</p>}
        {jq.data?.status === 'cancelled' && <p className="hint">{t('plan.mcStopped')}</p>}
        <div className="summary" aria-live="polite">{R ? <p><b>{t('gv.summary')}</b> {R.summary.join(' ')}</p> : <p className="hint">{t('gv.notRun')}</p>}</div>
        <h3><span className="num">1</span>{t('gv.s1')} <span className="hint">· {t('gv.s1n', { n: picks.length })}</span></h3>
        <div className="chips" role="radiogroup" aria-label={t('gv.s1')}>{TESTS.map(k => <button key={k} role="radio" aria-checked={test === k} className="chipbtn" onClick={() => setTest(k)}>{t('gv.test.' + k)}</button>)}</div>
        <p className="hint">{t('gv.test.hint.' + test)}</p>
        {R && <>
          <div className="tiles">{(['guvenilir', 'orta', 'tartismali'] as const).map(k => <div key={k} className={'tile ' + k}><b>{counts[k]}</b><span>{t('gv.label.' + k)}</span></div>)}</div>
          <table className="tbl rob"><thead><tr><th>{t('gv.oneri')}</th><th><span className="sr-only">{t('gv.barCol')}</span></th><th className="r" colSpan={2}>{t('gv.rateCol')}</th></tr></thead><tbody>
            {sites.map((x: any) => <tr key={x.rank}><td><span className="badge">{x.rank}</span> {name(x.rank)}</td>
              <td style={{ width: '32%' }}><Bar value={x.rate} max={1} color="#C8501B" label={`Öneri ${x.rank}`} /></td>
              <td>%{Math.round(x.rate * 100)}</td><td><span className={'pill ' + LABEL_KIND[x.label]}>{t('gv.label.' + x.label)}</span></td></tr>)}</tbody></table>
        </>}
        <div className="foot"><a className="btn" href="#gerekce">{t('gv.toGk')}</a><a className="btn green" href="#onay">{t('gv.toOnay')}</a></div>
      </Card>

      <div className="ys-map">
        {grid && <MapView bbox={view} grid={grid} values={sc} height={680} layers={['stations']} selected={ys.cell}
          circles={[{ lonlat: ys.lonlat, km: ys.radius_m / 1000 }]} rings={picks.map(p => ({ lonlat: p.lonlat, km: 0.15 }))}
          lines={picks.map(p => [ys.lonlat, p.lonlat] as [[number, number], [number, number]])}
          pins={picks.map(p => ({ lonlat: p.lonlat, kind: kindOf(p.seq), label: String(p.seq) }))} />}
        <div className="legend inline">{(['guvenilir', 'orta', 'tartismali'] as const).map(k => <span key={k} className="sw"><i className={'dot ' + LABEL_KIND[k]} />{t('gv.label.' + k)}</span>)}
          <span className="sw"><i className="box" />{t('ys.legend.cell')}</span></div>
      </div>

      <Card className="ys-right" panel="guven.right" name={t('panel.compare')}>
        <h3><span className="num">2</span>{t('gv.s2')}</h3>
        <div className="row">
          <label className="inline">A <select value={a} onChange={e => setA(e.target.value)}>{opts.map((o: any) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></label>
          <label className="inline">B <select value={b} onChange={e => setB(e.target.value)}>{opts.map((o: any) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></label>
        </div>
        <p className="hint">{t('gv.s2hint', { c: ys.cell_id, r: ys.radius_m >= 1000 ? `${ys.radius_m / 1000} km` : `${ys.radius_m} m` })}</p>
        {SC && <>
          <table className="tbl"><thead><tr><th>{t('gv.oneri')}</th><th>A · {SC.a_label}</th><th>B · {SC.b_label}</th></tr></thead><tbody>
            {SC.sites.map((x: any) => <tr key={x.rank}><td><span className="badge">{x.rank}</span> {name(x.rank)}</td>
              <td>{x.a ? <span className="ok">✓</span> : <span className="bad">{t('gv.dropped')}</span>}</td>
              <td>{x.b ? <span className="ok">✓</span> : <span className="bad">{t('gv.dropped')}</span>}</td></tr>)}</tbody></table>
          <p><b>{t('gv.common', { c: SC.common, d: SC.different })}</b></p>
          <span className="cap">{t('gv.district', { k: D.k })}</span>
          <table className="tbl"><thead><tr><th>{t('gv.ind')}</th><th>A · {SC.a_label}</th><th>B · {SC.b_label}</th></tr></thead><tbody>
            <tr><td>{t('gv.cov')}</td>{[0, 1].map(i => <td key={i} className={best(i, true, D.coverage)}>{pc(D.coverage[i])}</td>)}</tr>
            <tr><td>{t('gv.acc')}</td>{[0, 1].map(i => <td key={i} className={best(i, true, D.access_800m)}>{pc(D.access_800m[i])}</td>)}</tr>
            <tr><td>{t('gv.gini')}</td>{[0, 1].map(i => <td key={i} className={best(i, false, D.gini)}>{f2(D.gini[i])}</td>)}</tr></tbody></table>
        </>}
        <h3><span className="num">3</span>{t('gv.s3')} <span className="hint">· {t('gv.s3sub')}</span></h3>
        <p className="hint">{t('gv.s3hint', { k: BT?.k ?? 5 })}</p>
        <label className="inline">{t('gv.src')} <select value={src} onChange={e => setSrc(e.target.value)}>{['ocm2023', 'ocm2025', 'epdk'].map(k => <option key={k} value={k}>{t('bt.' + k)}</option>)}</select></label>
        {BT && <>
          <div className="tiles"><div className="tile"><b>{BT.later}</b><span>{t('gv.later')}</span></div>
            <div className="tile orta"><b>{BT.hits}</b><span>{t('gv.hits')}</span></div>
            <div className="tile"><b>{f2(BT.random_mean)}</b><span>{t('gv.rand')}</span></div></div>
          {BT.later === 0 ? <p className="warn">{t('gv.noLater')}</p> : BT.better_than_random ? <p className="okbox">{t('gv.better')}</p>
            : <p className="warn"><b>{t('gv.notBetter')}</b> {t('gv.notBetterTail')}</p>}
          <p className="hint">{BT.note}</p>
        </>}
        <h3><span className="num">4</span>{t('gv.s4')} <span className="hint">· {t('gv.s4sub')}</span></h3>
        {R && <table className="tbl ops"><thead><tr><th>{t('gv.oneri')}</th>{['grid', 'wait', 'rival', 'spacing', 'park'].map(k => <th key={k}>{t('gv.col.' + k)}</th>)}</tr></thead><tbody>
          {R.operator.map((o: any) => <tr key={o.rank}><td><span className="badge">{o.rank}</span> {name(o.rank)}</td>
            {['grid', 'wait', 'rival', 'spacing', 'park'].map(k => <td key={k}>{mark(o[k])}</td>)}</tr>)}</tbody></table>}
        <p className="hint">{t('gv.qNote')}</p>
      </Card>
    </div>
  );
}
