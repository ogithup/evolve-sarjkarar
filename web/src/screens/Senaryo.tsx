import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import { Card, ErrorBox } from '../components/ui';
import { pc, t } from '../i18n';
import { useGrid } from '../lib/hooks';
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
          <table className="tbl"><thead><tr><th></th><th>{t('sen.a')}</th><th>{t('sen.b')}</th></tr></thead><tbody>
            <tr><td>{t('plan.coverage')}</td><td>{pc(r.a.coverage)}</td><td>{pc(r.b.coverage)}</td></tr>
            <tr><td>Erişim önce → sonra</td><td>{pc(r.a.access_before.pop_share)} → {pc(r.a.access_after.pop_share)}</td><td>{pc(r.b.access_before.pop_share)} → {pc(r.b.access_after.pop_share)}</td></tr>
            <tr><td>Gini</td><td>{r.a.access_after.gini.toFixed(3)}</td><td>{r.b.access_after.gini.toFixed(3)}</td></tr>
            <tr><td>TOPSIS</td><td>{t('sen.topsis', { n: r.a.topsis_same_top5 })}</td><td>{t('sen.topsis', { n: r.b.topsis_same_top5 })}</td></tr>
          </tbody></table>
        </>}
        <h3>{t('sen.share')}</h3>
        {plans.data?.[0] && <button className="btn" onClick={() => share.mutate(plans.data[0].id)}>{plans.data[0].code}: {t('onay.share')}</button>}
        {share.data && <p><code>{location.origin}/#share/{share.data.token}</code></p>}
      </Card>
      <div>{grid && <MapView bbox={grid.bbox} height={620} layers={['stations']}
        pins={[...(r?.a.picks || []).map((p: any, q: number) => ({ lonlat: p.lonlat, kind: 'pick' as const, label: 'A' + (q + 1) })),
          ...(r?.b.picks || []).map((p: any, q: number) => ({ lonlat: p.lonlat, kind: 'lock' as const, label: 'B' + (q + 1) }))]} />}</div>
    </div>
  );
}
