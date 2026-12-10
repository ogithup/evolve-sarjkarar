import { prepareLayerGridData, formatGridStatsLabel } from "../lib/layers";
import { useMutation, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api } from '../api/client';
import { Card, ErrorBox, Legend } from '../components/ui';
import { pc, t } from '../i18n';
import { effective, useGrid } from '../lib/hooks';
import { scoreOf } from '../lib/score';
import MapView from '../map/MapView';
import { useApp } from '../store/app';

export default function Senaryo() {
  const s = useApp();
  const { grid } = useGrid();
  const pre = useQuery({ queryKey: ['presets', s.weights.join(',')], queryFn: () => api('/scenarios/presets?w=' + s.weights.join(',')) });
  const [a, setA] = useState('trafik');
  const [b, setB] = useState('nufus');
  const cmp = useMutation({ mutationFn: () => api('/scenarios/compare', { body: { grid_id: grid!.id, a: pre.data[a].weights, b: pre.data[b].weights, k: s.k, d_min: s.dmin, alpha: s.alpha } }) });
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api('/plans') });
  const share = useMutation({ mutationFn: (id: number) => api(`/plans/${id}/share`, { method: 'POST' }) });
  const r = cmp.data;
  const opts = Object.entries(pre.data || {});
  // score map of each scenario, computed in the browser from its weights (as the demo draws both plans' own maps)
  const maps = useMemo(() => {
    if (!grid || !pre.data) return null;
    const mk = (k: string) => { const sc = scoreOf(grid.crit, effective(pre.data[k].weights, grid.available), grid.el); let mx = 1; for (const v of sc) if (v > mx) mx = v; return { sc, mx }; };
    return { a: mk(a), b: mk(b) };
  }, [grid, pre.data, a, b]);
  const near = (p: [number, number], L: [number, number][]) => L.some(q => Math.hypot((p[0] - q[0]) * 85.3, (p[1] - q[1]) * 111.3) <= 0.3);
  const pinsFor = (mine: any[] | undefined, other: any[] | undefined) => (mine || []).map((p: any, q: number) => ({ lonlat: p.lonlat as [number, number],
    kind: (near(p.lonlat, (other || []).map((o: any) => o.lonlat)) ? 'pick' : 'cur') as 'pick' | 'cur', label: String(q + 1) }));
  const bold = (x: number, y: number, hi: boolean) => (hi ? x - y > 0.004 : y - x > 0.004) ? 'best' : '';
  return (
    <div className="grid2">
      <Card title={t('sen.title')}>
        <div className="row">
          <label>{t('sen.a')} <select value={a} onChange={e => setA(e.target.value)}>{opts.map(([k, v]: any) => <option key={k} value={k}>{v.name}</option>)}</select></label>
          <label>{t('sen.b')} <select value={b} onChange={e => setB(e.target.value)}>{opts.map(([k, v]: any) => <option key={k} value={k}>{v.name}</option>)}</select></label>
          <button className="btn primary" disabled={!grid || !pre.data} onClick={() => cmp.mutate()}>{t('sen.run')}</button>
        </div>
        <ErrorBox error={cmp.error} />
        {r && <>
          <p>{t('sen.common', { c: r.common, d: r.different })} · benzerlik {r.similarity.toFixed(2).replace('.', ',')}</p>
          <table className="tbl"><thead><tr><th>{t('sen.indicator')}</th><th>{t('sen.before')}</th><th>{t('sen.a')}</th><th>{t('sen.b')}</th></tr></thead><tbody>
            <tr><td>{t('plan.coverage')}</td><td>{t('sen.none')}</td><td className={bold(r.a.coverage, r.b.coverage, true)}>{pc(r.a.coverage)}</td><td className={bold(r.b.coverage, r.a.coverage, true)}>{pc(r.b.coverage)}</td></tr>
            <tr><td>{t('sen.access')} <span className="tag">≈ yaklaşık</span></td><td>{pc(r.a.access_before.pop_share)}</td>
              <td className={bold(r.a.access_after.pop_share, r.b.access_after.pop_share, true)}>{pc(r.a.access_after.pop_share)}</td><td className={bold(r.b.access_after.pop_share, r.a.access_after.pop_share, true)}>{pc(r.b.access_after.pop_share)}</td></tr>
            <tr><td>{t('sen.gini')}</td><td>{r.a.access_before.gini.toFixed(2).replace('.', ',')}</td>
              <td className={bold(r.a.access_after.gini, r.b.access_after.gini, false)}>{r.a.access_after.gini.toFixed(2).replace('.', ',')}</td><td className={bold(r.b.access_after.gini, r.a.access_after.gini, false)}>{r.b.access_after.gini.toFixed(2).replace('.', ',')}</td></tr>
            <tr><td>TOPSIS</td><td>{t('sen.none')}</td><td>{t('sen.topsis', { n: r.a.topsis_same_top5 })}</td><td>{t('sen.topsis', { n: r.b.topsis_same_top5 })}</td></tr>
          </tbody></table>
        </>}
        <h3>{t('sen.share')}</h3>
        {plans.data?.[0] && <button className="btn" onClick={() => share.mutate(plans.data[0].id)}>{plans.data[0].code}: {t('onay.share')}</button>}
        {share.data && <p><code>{location.origin}/#share/{share.data.token}</code></p>}
      </Card>
      <div><div className="dual">
        {grid && maps && ['a', 'b'].map(side => <div key={side}><h3>{t('sen.' + side)}: {pre.data?.[side === 'a' ? a : b]?.name}</h3>
          <MapView bbox={grid.bbox} grid={grid} values={(maps as any)[side].sc} valueMax={(maps as any)[side].mx} height={420} layers={['stations']} panel={false}
            pins={pinsFor(r?.[side]?.picks, r?.[side === 'a' ? 'b' : 'a']?.picks)} /></div>)}
        </div>
        <Legend
          gridStatsLabel={formatGridStatsLabel({ validCount: 0, min: null, max: null }, "puan (0-1)")} gridHectareLabel="1 kare = 100 m × 100 m = 1 ha" score masks />
      </div>
    </div>
  );
}
