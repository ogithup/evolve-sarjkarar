import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import { Card, ErrorBox } from '../components/ui';
import { t } from '../i18n';
import { effective, useGrid } from '../lib/hooks';
import MapView from '../map/MapView';
import { useApp } from '../store/app';

export default function Gecmis() {
  const s = useApp();
  const { grid } = useGrid();
  const [src, setSrc] = useState('ocm2023');
  const run = useMutation({ mutationFn: () => api('/backtest', { body: { grid_id: grid!.id, source: src, weights: effective(s.weights, grid!.available), d_min: s.dmin, alpha: s.alpha } }) });
  const r = run.data;
  return (
    <div className="grid2">
      <Card title={t('bt.title')}>
        <label htmlFor="bs">{t('bt.source')}</label>
        <select id="bs" value={src} onChange={e => setSrc(e.target.value)}>{['ocm2023', 'ocm2025', 'epdk'].map(k => <option key={k} value={k}>{t('bt.' + k)}</option>)}</select>
        <button className="btn primary" disabled={!grid} onClick={() => run.mutate()}>{t('bt.run')}</button>
        <ErrorBox error={run.error} />
        {r && <><p className="big">{t('bt.hits', { n: r.n_later, h: r.hits, r: r.random_mean.toFixed(2).replace('.', ',') })}</p><p className="hint">{r.note}</p></>}
      </Card>
      <div>{grid && <MapView bbox={grid.bbox} height={620}
        pins={[...(r?.later_lonlat || []).map((p: any) => ({ lonlat: p, kind: 'later' as const })), ...(r?.picks_lonlat || []).map((p: any, q: number) => ({ lonlat: p, kind: 'pick' as const, label: String(q + 1) }))]} />}</div>
    </div>
  );
}
