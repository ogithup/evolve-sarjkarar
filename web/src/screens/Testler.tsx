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

function Curve(p: { pts: { alpha: number; mean: number; coverage: number }[] }) {
  if (p.pts.length < 2) return null;
  const xs = p.pts.map(q => q.coverage), ys = p.pts.map(q => q.mean);
  const x0 = Math.min(...xs), x1 = Math.max(...xs) || 1, y0 = Math.min(...ys), y1 = Math.max(...ys) || 1;
  const X = (v: number) => 30 + 250 * (v - x0) / ((x1 - x0) || 1), Y = (v: number) => 130 - 110 * (v - y0) / ((y1 - y0) || 1);
  return <svg viewBox="0 0 300 150" className="curve" role="img" aria-label={t('test.curve')}>
    <polyline fill="none" stroke="#27907B" strokeWidth="2" points={p.pts.map(q => `${X(q.coverage)},${Y(q.mean)}`).join(' ')} />
    {p.pts.map(q => <circle key={q.alpha} cx={X(q.coverage)} cy={Y(q.mean)} r="3.5" fill="#0A4A48"><title>α {q.alpha}</title></circle>)}
    <text x="150" y="148" fontSize="9" textAnchor="middle">kapsama →</text><text x="4" y="12" fontSize="9">puan ↑</text></svg>;
}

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
        {R?.mc && <><h3>{t('test.mc')}</h3><table className="tbl"><tbody>{R.mc.sites.map((x: any) => <tr key={x.seq}><td>{x.seq}</td><td>{t('test.rate')} %{Math.round(x.rate * 100)}</td>
          <td><span className={'st ' + x.label}>{t('test.' + x.label)}</span></td></tr>)}</tbody></table></>}
        {T && <>
          <h3>{t('test.noise')}</h3>
          <p>{t('test.sim', { v: f2(T.noise.sim_mean) })} <span className={noisePasses(T.noise.sim_mean) ? 'ok' : 'bad'}>{t(noisePasses(T.noise.sim_mean) ? 'test.simPass' : 'test.simFail')}</span> · {t('test.jaccard', { v: f2(T.noise.jaccard_mean) })}</p>
          {NS.length > 0 && <>
            <h4>{t('test.sites')}</h4>
            <p className="hint">{t('test.sitesCount', { g: NS.filter(x => x.label === 'good').length, m: NS.filter(x => x.label === 'mid').length, l: NS.filter(x => x.label === 'low').length })}</p>
            <table className="tbl"><tbody>{NS.map(x => <tr key={x.seq}><td>{x.seq}</td><td style={{ width: '45%' }}><Bar value={x.rate} max={1} label={t('test.sitesBar', { seq: x.seq })} /></td>
              <td>{x.kept} / {x.n}</td><td><span className={'st ' + x.label}>{t('test.' + x.label)}</span></td></tr>)}</tbody></table>
            <p className="hint">{t('test.sitesHint')}</p>
          </>}
          <h3>{t('test.oat')}</h3><table className="tbl"><thead><tr><th></th><th>−%20</th><th>+%20</th></tr></thead><tbody>
            {T.oat.map((v: number[], k: number) => <tr key={k}><td>{t('crit.' + CR[k])}</td><td>{f2(v[0])}</td><td>{f2(v[1])}</td></tr>)}</tbody></table>
          {T.sens && <p>{t('test.sens', { c: t('crit.' + CR[T.sens.k]), d: T.sens.d })}</p>}
          <p>{t('test.dist')}: {T.dist.map((d: number[]) => `${f2(d[0])} km → ${f2(d[1])}`).join(' · ')}</p>
          <p>{t('test.cell')}: {T.cell.map((d: number[]) => `${d[0]} m → ${f2(d[1])}`).join(' · ')}</p>
          {T.backup && <p>{t('test.backup', { seq: T.backup.seq + 1, drop: (T.backup.drop * 100).toFixed(1).replace('.', ',') })}</p>}
          <h3>{t('test.curve')}</h3><Curve pts={T.curve} />
        </>}
        {R?.morris && <><h3>{t('test.morris')}</h3><table className="tbl"><tbody>{R.morris.mu_star.map((v: number, k: number) => <tr key={k}><td>{t('crit.' + CR[k])}</td><td>{v.toFixed(4)}</td></tr>)}</tbody></table></>}
        {R?.offset && <p>{t('test.offset', { v: f2(R.offset.similarity) })}</p>}
      </Card>
      <div>
        {grid && <MapView bbox={grid.bbox} grid={grid} values={stab} valueMax={1} pins={plan.picks.map((p: any) => ({ lonlat: p.lonlat, kind: 'pick', label: String(p.seq) }))} height={620} />}
        <Legend score />
      </div>
    </div>
  );
}
