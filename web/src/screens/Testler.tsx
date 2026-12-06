import { useMutation, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api } from '../api/client';
import { Bar, Card, ErrorBox, Legend, Progress } from '../components/ui';
import { t } from '../i18n';
import { useCancel, useGrid, useJob } from '../lib/hooks';
import { noisePasses, noiseSites } from '../lib/robust';
import { f32 } from '../lib/score';
import MapView from '../map/MapView';
import { useApp } from '../store/app';

const CR = ['trafik', 'nufus', 'market', 'anayol', 'elektrik', 'rakip', 'arsa'];
const f2 = (v: number) => v.toFixed(2).replace('.', ',');

function Curve(p: { pts: { alpha: number; mean: number; coverage: number }[]; alpha: number; onPick: (a: number) => void }) {
  if (p.pts.length < 2) return <p className="hint">{t('app.loading')}</p>;
  const pts = p.pts.slice().sort((a, b) => a.alpha - b.alpha);
  const xs = pts.map(q => q.mean), ys = pts.map(q => q.coverage);
  const x0 = Math.min(...xs) - 1, x1 = Math.max(...xs) + 1, y0 = Math.min(...ys) - 0.015, y1 = Math.max(...ys) + 0.015;
  const X = (v: number) => 52 + 288 * (v - x0) / ((x1 - x0) || 1), Y = (v: number) => 204 - 180 * (v - y0) / ((y1 - y0) || 1);
  const on = (q: { alpha: number }) => Math.abs(q.alpha - p.alpha) < 0.051;
  const pc0 = (v: number) => '%' + Math.round(v * 100);
  return <svg viewBox="0 0 360 250" className="curve" role="group" aria-label={t('test.curve')}>
    <path d="M52 16V204H346" fill="none" stroke="#14213D" strokeWidth="1.5" />
    <text x="52" y="222" fontSize="11">{x0.toFixed(1).replace('.', ',')}</text><text x="346" y="222" fontSize="11" textAnchor="end">{x1.toFixed(1).replace('.', ',')}</text>
    <text x="199" y="240" fontSize="11.5" textAnchor="middle">ortalama puan</text>
    <text x="46" y="207" fontSize="11" textAnchor="end">{pc0(y0)}</text><text x="46" y="24" fontSize="11" textAnchor="end">{pc0(y1)}</text>
    <text x="14" y="112" fontSize="11.5" textAnchor="middle" transform="rotate(-90 14 112)">kapsanan talep</text>
    <polyline fill="none" stroke="#2456C8" strokeWidth="2.5" points={pts.map(q => `${X(q.mean)},${Y(q.coverage)}`).join(' ')} />
    {pts.slice().sort((a, b) => Number(on(a)) - Number(on(b))).map(q => <circle key={q.alpha} cx={X(q.mean)} cy={Y(q.coverage)} r={on(q) ? 7.5 : 5} fill={on(q) ? '#C2570C' : '#2456C8'} stroke="#fff" strokeWidth="2"
      tabIndex={0} role="button" style={{ cursor: 'pointer' }} aria-label={`α ${q.alpha.toFixed(1).replace('.', ',')}: ortalama puan ${q.mean.toFixed(1).replace('.', ',')}, kapsama ${pc0(q.coverage)}`}
      onClick={() => p.onPick(q.alpha)} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), p.onPick(q.alpha))}>
      <title>{`α ${q.alpha.toFixed(1).replace('.', ',')}: puan ${q.mean.toFixed(1).replace('.', ',')}, kapsama ${pc0(q.coverage)}`}</title></circle>)}
  </svg>;
}

const TEST_RAMP = ['#FBEBDD', '#F6D3B0', '#F0B27A', '#E48A38', '#C8651B', '#8F4410'];   // dark orange = always chosen
const TABS = ['mc', 'noise', 'oat', 'dist', 'cell'] as const;

export default function Testler() {
  const s = useApp();
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api('/plans') });
  const plan = plans.data?.find((p: any) => p.id === s.planId) || plans.data?.[0];
  const [job, setJob] = useState<string | null>(null);
  const run = useMutation({ mutationFn: () => api(`/plans/${plan.id}/tests`, { method: 'POST' }), onSuccess: r => setJob(r.job_id) });
  const jq = useJob(job || plan?.mc_job);
  const cancel = useCancel();
  const { grid } = useGrid();
  const R = jq.data?.result;
  const [tab, setTab] = useState<typeof TABS[number]>('mc');
  const noiseMap = useMemo(() => (R?.noise_stability_b64 ? f32(R.noise_stability_b64) : null), [R?.noise_stability_b64]);
  const stab = useMemo(() => (R?.mc?.stability_b64 ? f32(R.mc.stability_b64) : null), [R?.mc?.stability_b64]);
  if (!plan) return <Card title={t('test.title')}><p>{t('test.needPlan')}</p></Card>;
  const T = R?.tests;
  const NS = noiseSites(T?.noise?.kept, T?.noise?.n ?? 0);
  return (
    <div className="grid2">
      <Card title={`${t('test.title')} · ${plan.code}`}>
        <button className="btn primary" disabled={run.isPending || (jq.data && jq.data.status === 'running')} onClick={() => run.mutate()}>{t('test.run')}</button>
        <ErrorBox error={run.error} />
        {jq.data && jq.data.status !== 'done' && <Progress value={jq.data.progress} onCancel={() => cancel.mutate(String(jq.data.id))} />}
        {jq.data?.status === 'failed' && <p className="bad">{jq.data.error?.split('\n')[0]}</p>}
        {T && <>
          <p className="res">{t('test.sim', { v: f2(T.noise.sim_mean) })} <span className={noisePasses(T.noise.sim_mean) ? 'ok' : 'bad'}>{t(noisePasses(T.noise.sim_mean) ? 'test.simPass' : 'test.simFail')}</span></p>
          {T.sens && <p className="res">{t('test.sens', { c: t('crit.' + CR[T.sens.k]), d: T.sens.d })}</p>}
          {T.backup && <p className="res">{t('test.backup', { seq: T.backup.seq + 1, drop: (T.backup.drop * 100).toFixed(1).replace('.', ',') })}</p>}
        </>}
        <div className="opts" role="radiogroup" aria-label={t('test.title')}>
          {TABS.map(k => <label key={k} className={'check radio' + (tab === k ? ' on' : '')}><input type="radio" name="testtab" checked={tab === k} onChange={() => setTab(k)} /> {t('test.tab.' + k)}</label>)}
        </div>
        {tab === 'mc' && <>{R?.mc ? <><p className="hint">{t('test.mcHint')}</p><table className="tbl"><tbody>{R.mc.sites.map((x: any) => <tr key={x.seq}><td>{x.seq}</td><td>{t('test.rate')} %{Math.round(x.rate * 100)}</td>
          <td><span className={'st ' + x.label}>{t('test.' + x.label)}</span></td></tr>)}</tbody></table></> : <p className="hint">{t('test.waiting')}</p>}</>}
        {tab === 'noise' && (T ? <>
          <p className="hint">{t('test.noiseHint')}</p>
          <p>{t('test.jaccard', { v: f2(T.noise.jaccard_mean) })}</p>
          {NS.length > 0 && <>
            <p className="hint">{t('test.sitesCount', { g: NS.filter(x => x.label === 'good').length, m: NS.filter(x => x.label === 'mid').length, l: NS.filter(x => x.label === 'low').length })}</p>
            <table className="tbl"><tbody>{NS.map(x => <tr key={x.seq}><td>{x.seq}</td><td style={{ width: '45%' }}><Bar value={x.rate} max={1} label={t('test.sitesBar', { seq: x.seq })} /></td>
              <td>{x.kept} / {x.n}</td><td><span className={'st ' + x.label}>{t('test.' + x.label)}</span></td></tr>)}</tbody></table>
            <p className="hint">{t('test.sitesHint')}</p>
          </>}</> : <p className="hint">{t('test.waiting')}</p>)}
        {tab === 'oat' && (T ? <><table className="tbl"><thead><tr><th></th><th>−%20</th><th>+%20</th></tr></thead><tbody>
          {T.oat.map((v: number[], k: number) => <tr key={k}><td>{t('crit.' + CR[k])}</td><td>{f2(v[0])}</td><td>{f2(v[1])}</td></tr>)}</tbody></table><p className="hint">{t('test.oneIsSame')}</p></> : <p className="hint">{t('test.waiting')}</p>)}
        {tab === 'dist' && (T ? <table className="tbl"><tbody>{T.dist.map((d: number[]) => <tr key={d[0]}><td>{String(d[0]).replace('.', ',')} km kuralıyla benzerlik</td><td><b>{f2(d[1])}</b></td></tr>)}</tbody></table> : <p className="hint">{t('test.waiting')}</p>)}
        {tab === 'cell' && (T ? <table className="tbl"><tbody>{T.cell.map((d: number[]) => <tr key={d[0]}><td>{d[0]} m kareyle benzerlik</td><td><b>{f2(d[1])}</b></td></tr>)}</tbody></table> : <p className="hint">{t('test.waiting')}</p>)}
        {T && <><h3>{t('test.curve')}</h3><Curve pts={T.curve} alpha={s.alpha} onPick={a => { s.set({ alpha: a }); s.say(t('test.alphaSet', { a: String(a).replace('.', ',') })); }} /></>}
        {R?.morris && <><h3>{t('test.morris')}</h3><table className="tbl"><tbody>{R.morris.mu_star.map((v: number, k: number) => <tr key={k}><td>{t('crit.' + CR[k])}</td><td>{v.toFixed(4)}</td></tr>)}</tbody></table></>}
        {R?.offset && <p>{t('test.offset', { v: f2(R.offset.similarity) })}</p>}
      </Card>
      <div>
        {grid && <MapView bbox={grid.bbox} grid={grid} values={tab === 'noise' ? noiseMap : tab === 'mc' ? stab : null} valueMax={1} ramp={TEST_RAMP} showMask={false} numbers={false} pins={plan.picks.map((p: any) => ({ lonlat: p.lonlat, kind: 'pick', label: String(p.seq) }))} height={620} />}
        <Legend ramp={t('test.legend')} rampColors={TEST_RAMP} rampHint={t('test.legendHint')} />
      </div>
    </div>
  );
}
