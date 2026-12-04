import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import { Card, ErrorBox, Legend, Slider } from '../components/ui';
import { pc, t } from '../i18n';
import { cellLonLat, effective, useGrid, usePreview, useScores } from '../lib/hooks';
import MapView, { Pin } from '../map/MapView';
import { useApp } from '../store/app';

const POWER = ['2 × 60 kW DC', '2 × 120 kW DC', '4 × 150 kW DC'];

export default function Plan() {
  const s = useApp();
  const qc = useQueryClient();
  const { grid } = useGrid();
  const { sc } = useScores(grid);
  const pv = usePreview(grid);
  const [mode, setMode] = useState<'info' | 'lock' | 'ban'>('info');
  const [msg, setMsg] = useState('');
  const save = useMutation({
    mutationFn: () => api('/plans', { body: { grid_id: grid!.id, weights: effective(s.weights, grid!.available), k: s.k, d_min: s.dmin, alpha: s.alpha,
      locks: s.locks, bans: s.bans, phased: s.phased, power_idx: s.power, weight_src: s.weightSrc, reason: s.reason || null } }),
    onSuccess: (r) => { s.set({ planId: r.id, selSeq: 0 }); setMsg(t('plan.saved', { code: r.code })); qc.invalidateQueries({ queryKey: ['plans'] }); },
  });
  if (!grid) return <p>{t('app.loading')}</p>;
  const d = pv.data;
  const onCell = (i: number) => {
    const ll = cellLonLat(grid, i);
    if (mode === 'lock') s.set({ locks: [...s.locks, ll] });
    if (mode === 'ban') s.set({ bans: [...s.bans, ll] });
  };
  const pins: Pin[] = [
    ...(d?.picks || []).map((p: any) => ({ lonlat: p.lonlat, kind: 'pick' as const, label: String(p.seq) })),
    ...s.locks.map(l => ({ lonlat: l, kind: 'lock' as const, label: 'K' })),
    ...s.bans.map(l => ({ lonlat: l, kind: 'ban' as const, label: '×' })),
  ];
  return (
    <div className="grid2">
      <Card title={t('plan.title')}>
        <Slider id="k" label={t('plan.k')} value={s.k} min={1} max={20} step={1} onChange={v => s.set({ k: Math.round(v) })} />
        <Slider id="dmin" label={t('plan.dmin')} value={s.dmin} min={0.8} max={1.2} step={0.2} onChange={v => s.set({ dmin: Math.round(v * 10) / 10 })} />
        <Slider id="alpha" label={t('plan.alpha')} value={s.alpha} min={0} max={1} step={0.1} onChange={v => s.set({ alpha: Math.round(v * 10) / 10 })} />
        <label className="check"><input type="checkbox" checked={s.phased} onChange={e => s.set({ phased: e.target.checked })} /> {t('plan.phased')}</label>
        <label htmlFor="pw">{t('plan.power')}</label>
        <select id="pw" value={s.power} onChange={e => s.set({ power: +e.target.value })}>{POWER.map((p, q) => <option key={q} value={q}>{p}</option>)}</select>
        <div className="row" role="group" aria-label={t('plan.mode')}>
          <span>{t('plan.mode')}:</span>
          {(['info', 'lock', 'ban'] as const).map(m => <button key={m} className="btn sm" aria-pressed={mode === m} onClick={() => setMode(m)}>{t('plan.mode' + m[0].toUpperCase() + m.slice(1))}</button>)}
          <span className="hint">{t('plan.locks', { n: s.locks.length })} · {t('plan.bans', { n: s.bans.length })}</span>
          <button className="btn ghost sm" onClick={() => s.set({ locks: [], bans: [] })}>{t('plan.clear')}</button>
        </div>
        {(s.locks.length > 0 || s.bans.length > 0) && <><label htmlFor="rs">{t('plan.reason')}</label><input id="rs" value={s.reason} onChange={e => s.set({ reason: e.target.value })} /></>}
        <ErrorBox error={pv.error} />
        {d && <>
          <p className="big">{t('plan.coverage')}: <b>{pc(d.coverage)}</b> · ort. puan {d.mean_score.toFixed(1).replace('.', ',')}</p>
          <p>{t('plan.simple')}: {((d.coverage - d.simple_coverage) * 100).toFixed(1).replace('.', ',')} puan · {t('plan.cost')}: {((d.unconstrained_coverage - d.coverage) * 100).toFixed(1).replace('.', ',')} puan</p>
          <p className="hint">{t('plan.load', { mw: d.grid_load_mw.toFixed(1).replace('.', ',') })} · {d.elapsed_ms} ms</p>
          {d.refused_locks?.length > 0 && <p className="warn">{t('plan.slopeRefused')}</p>}
          <table className="tbl"><thead><tr><th>{t('plan.seq')}</th><th>{t('plan.score')}</th><th>{t('plan.mahalle')}</th><th>{t('plan.type')}</th><th></th></tr></thead>
            <tbody>{d.picks.map((p: any) => <tr key={p.seq}><td>{p.seq}</td><td>{Math.round(p.score)}</td><td>{p.neighbourhood}</td>
              <td>{p.charger.current} {p.charger.kw} kW</td><td>{s.phased ? t('plan.year', { y: p.year }) : ''}{!p.slope_ok && ' ⚠'}</td></tr>)}</tbody></table>
        </>}
        <button className="btn primary" disabled={!d || save.isPending} onClick={() => save.mutate()}>{t('plan.save')}</button>
        <ErrorBox error={save.error} />
        {msg && <p className="ok" role="status">{msg} <a href="#gerekce">{t('nav.gerekce')} →</a> · <a href="#test">{t('nav.test')} →</a></p>}
      </Card>
      <div>
        <MapView bbox={grid.bbox} grid={grid} values={sc} pins={pins} onCell={onCell} layers={['stations']} height={620} />
        <Legend score masks stations />
      </div>
    </div>
  );
}
