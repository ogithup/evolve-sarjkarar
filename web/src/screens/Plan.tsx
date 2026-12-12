import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { Card, ErrorBox, Legend, Progress, Slider } from '../components/ui';
import { nf, pc, t } from '../i18n';
import { infoHtml, useCellInfo } from '../lib/cellcard';
import { centroid } from '../lib/geo';
import { cellLonLat, cellName, cellOf, effective, useCancel, useGrid, useJob, usePreview, useScores, useTween } from '../lib/hooks';
import MapView, { Pin } from '../map/MapView';
import { InvestCard, useParking } from '../components/Invest';
import { Pareto } from '../components/Pareto';
import { useApp } from '../store/app';

const POWER = ['2 × 60 kW DC', '2 × 120 kW DC', '4 × 150 kW DC'];
const POWER_KW = [120, 240, 600];   // kW per station of each template (api/config)

const sameCell = (g: any, a: [number, number], b: [number, number]) => cellOf(g, a) === cellOf(g, b);

function Stat(p: { v: number; fmt: (v: number) => string; label: string }) {
  const x = useTween(p.v);
  return <div className="stat"><b>{p.fmt(x)}</b><span>{p.label}</span></div>;
}

export default function Plan() {
  const s = useApp();
  const qc = useQueryClient();
  const { grid } = useGrid();
  const { sc } = useScores(grid);
  const pv = usePreview(grid);
  const [mode, setMode] = useState<'info' | 'lock' | 'ban'>('info');
  const [msg, setMsg] = useState('');
  const [year, setYear] = useState(3);
  const [sel, setSel] = useState<number | null>(null);
  const info = useCellInfo(grid?.id, sel);
  const [advice, setAdvice] = useState<any>(null);
  const parking = useParking(grid?.bbox);
  const save = useMutation({
    mutationFn: () => api('/plans', { body: { grid_id: grid!.id, weights: effective(s.weights, grid!.available), k: s.k, d_min: s.dmin, alpha: s.alpha,
      locks: s.locks, bans: s.bans, phased: s.phased, power_idx: s.power, weight_src: s.weightSrc, reason: s.reason || null } }),
    onSuccess: (r) => { s.set({ planId: r.id, selSeq: 0 }); setMsg(t('plan.saved', { code: r.code })); qc.invalidateQueries({ queryKey: ['plans'] }); },
  });
  // the reliability test of the saved plan runs on in the background: show its progress here, with cancel
  const saved = useQuery({ queryKey: ['plan', s.planId], queryFn: () => api('/plans/' + s.planId), enabled: !!s.planId && !!msg });
  const mc = useJob(saved.data?.mc_job);
  const cancel = useCancel();
  // what a lock or a ban cost, printed once the new plan has arrived
  const pending = useRef<{ name: string; verb: string; before: number } | null>(null);
  useEffect(() => {
    const d = pv.data;
    if (!pending.current || !d || pv.isFetching) return;
    const diff = (d.coverage - pending.current.before) * 100;
    s.say(t('plan.toast', { name: pending.current.name, verb: pending.current.verb, d: (diff >= 0 ? '+' : '−') + Math.abs(diff).toFixed(1).replace('.', ',') }));
    pending.current = null;
  }, [pv.data, pv.isFetching]);
  if (!grid) return <p>{t('app.loading')}</p>;
  const d = pv.data;
  const picks: any[] = d?.picks || [];
  const ny = s.phased ? year : 3;
  const shown = picks.filter(p => p.year <= ny);
  const lockedIdx = s.locks.map(l => cellOf(grid, l)), bannedIdx = s.bans.map(l => cellOf(grid, l));

  const note = (i: number, verb: string) => { pending.current = { name: cellName(i, grid.nx), verb, before: d?.coverage ?? 0 }; };
  const toggle = (kind: 'lock' | 'ban', i: number) => {
    const ll = cellLonLat(grid, i);
    const same = (a: [number, number]) => sameCell(grid, a, ll);
    if (kind === 'lock') {
      const at = s.locks.findIndex(same);
      if (at >= 0) { note(i, t('plan.unlocked')); s.set({ locks: s.locks.filter((_, q) => q !== at) }); return; }
      if (s.locks.length >= s.k) { s.say(t('plan.lockMax')); return; }
      note(i, t('plan.locked'));
      s.set({ locks: [...s.locks, ll], bans: s.bans.filter(b => !same(b)) });
    } else {
      const at = s.bans.findIndex(same);
      if (at >= 0) { note(i, t('plan.unbanned')); s.set({ bans: s.bans.filter((_, q) => q !== at) }); return; }
      note(i, t('plan.banned'));
      s.set({ bans: [...s.bans, ll], locks: s.locks.filter(l => !same(l)) });
    }
  };
  const onCell = (i: number) => {
    setSel(i);
    if (mode === 'lock' && grid.inside[i] && !grid.mask[i]) toggle('lock', i);
    if (mode === 'ban' && grid.inside[i]) toggle('ban', i);
  };
  const card = (i: number) => {
    if (!grid.inside[i]) return null;
    const name = cellName(i, grid.nx), q = picks.findIndex(p => p.cell === i);
    const head = `<strong>Kare ${name}${q >= 0 ? `, ${q + 1}. yer` : ''}</strong><br>`;
    if (grid.mask[i]) return head + `Elendi: ${t('mask.' + grid.mask[i])}`;
    const li = lockedIdx.includes(i), bi = bannedIdx.includes(i);
    return head + `Puan <b>${Math.round(sc![i])}</b> / 100${s.phased && q >= 0 ? `, ${picks[q].year}. yıl` : ''}<br>${infoHtml(i === sel ? info.data : null)}`
      + `<div class="acts"><button class="btn sm" data-act="lock">${li ? t('plan.unlock') : t('plan.lock')}</button><button class="btn sm" data-act="ban">${bi ? t('plan.unban') : t('plan.ban')}</button><button class="btn sm" data-act="toCard">${t('nav.gerekce')}</button></div>`;
  };
  const act = (a: string, i: number) => {
    if (a === 'lock' || a === 'ban') toggle(a, i);
    if (a === 'toCard') { s.set({ whyCell: i }); location.hash = '#gerekce'; }
  };
  const lockedCells = new Set(lockedIdx);
  const pins: Pin[] = [
    ...picks.map((p: any) => ({ lonlat: p.lonlat as [number, number], kind: (p.year > ny ? 'dim' : lockedCells.has(p.cell) ? 'lock' : 'pick') as Pin['kind'], label: String(p.seq) })),
    ...s.bans.map(l => ({ lonlat: l, kind: 'ban' as const, label: '×' })),
    ...(advice?.suggestions || []).map((q: any, i: number) => ({ lonlat: q.lonlat as [number, number], kind: 'cur' as const, label: String(i + 1) })),
  ];
  const cost = d ? (d.unconstrained_coverage - d.coverage) * 100 : 0;
  const covShown = d ? (shown.length === picks.length ? d.coverage : d.coverage * (shown.length / Math.max(1, picks.length))) * 100 : 0;
  return (
    <div className="grid2">
      <div className="stack">
      <InvestCard gridId={grid.id} center={grid.center} onResult={setAdvice} />
      <Card title={t('plan.title')}>
        <Slider id="k" label={t('plan.k')} value={s.k} min={1} max={20} step={1} onChange={v => s.set({ k: Math.round(v), locks: s.locks.slice(0, Math.round(v)) })} />
        <Slider id="dmin" label={t('plan.dmin')} value={s.dmin} min={0.8} max={1.2} step={0.2} onChange={v => s.set({ dmin: Math.round(v * 10) / 10 })} />
        <Slider id="alpha" label={t('plan.alpha')} value={s.alpha} min={0} max={1} step={0.1} onChange={v => s.set({ alpha: Math.round(v * 10) / 10 })} />
        <label className="check"><input type="checkbox" checked={s.phased} onChange={e => s.set({ phased: e.target.checked })} /> {t('plan.phased')}</label>
        {s.phased && <div className="segbtn" role="radiogroup" aria-label={t('plan.phased')}>
          {[1, 2, 3].map(y => <button key={y} role="radio" aria-checked={year === y} className="btn sm" onClick={() => setYear(y)}>{t('plan.untilYear', { y })}</button>)}
        </div>}
        <label htmlFor="pw">{t('plan.power')}</label>
        <select id="pw" value={s.power} onChange={e => s.set({ power: +e.target.value })}>{POWER.map((p, q) => <option key={q} value={q}>{p}</option>)}</select>
        <div className="row" role="group" aria-label={t('plan.mode')}>
          <span>{t('plan.mode')}:</span>
          {(['info', 'lock', 'ban'] as const).map(m => <button key={m} className="btn sm" aria-pressed={mode === m} onClick={() => setMode(m)}>{t('plan.mode' + m[0].toUpperCase() + m.slice(1))}</button>)}
          <button className="btn ghost sm" onClick={() => s.set({ locks: [], bans: [] })}>{t('plan.clear')}</button>
        </div>
        <h3>{t('plan.manual')}</h3>
        {s.locks.length || s.bans.length ? <>
          <div className="tags">
            {s.locks.map((l, q) => <span key={'l' + q} className="tag">{t('plan.lockedTag', { name: cellName(lockedIdx[q], grid.nx) })}<button aria-label={t('plan.removeTag', { name: cellName(lockedIdx[q], grid.nx) })} onClick={() => s.set({ locks: s.locks.filter((_, r) => r !== q) })}>×</button></span>)}
            {s.bans.map((l, q) => <span key={'b' + q} className="tag">{t('plan.bannedTag', { name: cellName(bannedIdx[q], grid.nx) })}<button aria-label={t('plan.removeTag', { name: cellName(bannedIdx[q], grid.nx) })} onClick={() => s.set({ bans: s.bans.filter((_, r) => r !== q) })}>×</button></span>)}
          </div>
          <p className="hint">{t('plan.costOf')}: {cost > 0.05 ? '−' + cost.toFixed(1).replace('.', ',') + ' puan kapsama' : 'kapsama değişmedi'}</p>
          <label htmlFor="rs">{t('plan.reason')}</label><input id="rs" value={s.reason} onChange={e => s.set({ reason: e.target.value })} />
        </> : <p className="hint">{t('plan.clickHint')}</p>}
        <ErrorBox error={pv.error} />
        {d && <>
          <div className="stats">
            <Stat v={covShown} fmt={v => '%' + Math.round(v)} label={t('plan.statCov')} />
            <Stat v={shown.length} fmt={v => String(Math.round(v))} label={t('plan.statK')} />
            <Stat v={shown.length * POWER_KW[s.power] / 1000} fmt={v => v.toFixed(1).replace('.', ',') + ' MW'} label={t('plan.statMW')} />
            <Stat v={(d.coverage - d.simple_coverage) * 100} fmt={v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1).replace('.', ',') + ' puan'} label={t('plan.statGain')} />
          </div>
          <p className="big">{t('plan.coverage')}: <b>{pc(d.coverage)}</b> · ort. puan {d.mean_score.toFixed(1).replace('.', ',')}</p>
          <p className="hint">{t('plan.load', { mw: d.grid_load_mw.toFixed(1).replace('.', ',') })} · {t('plan.took', { ms: Math.max(1, Math.round(d.elapsed_ms)) })}</p>
          {d.refused_locks?.length > 0 && <p className="warn">{t('plan.slopeRefused')}</p>}
          <table className="tbl"><thead><tr><th>{t('plan.seq')}</th><th>{t('plan.score')}</th><th>{t('plan.mahalle')}</th><th>{t('plan.type')}</th><th></th></tr></thead>
            <tbody>{picks.map((p: any) => <tr key={p.seq} style={p.year > ny ? { opacity: .45 } : undefined}><td>{p.seq}</td><td>{Math.round(p.score)}</td><td>{p.neighbourhood}</td>
              <td>{p.charger.current} {p.charger.kw} kW</td><td>{s.phased ? t('plan.year', { y: p.year }) : ''}{!p.slope_ok && ' ⚠'}</td></tr>)}</tbody></table>
        </>}
        <button className="btn primary" disabled={!d || save.isPending} onClick={() => save.mutate()}>{t('plan.save')}</button>
        <ErrorBox error={save.error} />
        {msg && <p className="ok" role="status">{msg} <a href="#gerekce">{t('nav.gerekce')} →</a> · <a href="#test">{t('nav.test')} →</a></p>}
        {msg && mc.data && <div>
          {mc.data.status === 'running' || mc.data.status === 'queued' ? <Progress value={mc.data.progress ?? 0} onCancel={() => cancel.mutate(String(saved.data.mc_job))} />
            : <p className="hint">{mc.data.status === 'done' ? t('plan.mcDone') : t('plan.mcStopped')}</p>}
        </div>}
        <Pareto grid={grid} />
      </Card>
      </div>
      <div>
        <MapView shapes={parking.data} rings={s.radius ? [{ lonlat: s.area.length > 2 ? centroid(s.area) : grid.center, km: s.radius / 1000 }] : undefined}
          bbox={grid.bbox} grid={grid} values={sc} pins={pins} onCell={onCell} selected={sel} cardKey={info.data?.cell} onAct={act}
          cellPopup={mode === 'info' ? card : undefined} layers={['stations']} height={620}
          cellLabel={i => grid.mask[i] ? t('uyg.cellMasked', { name: cellName(i, grid.nx), why: t('mask.' + grid.mask[i]) }) : t('uyg.cell', { name: cellName(i, grid.nx), score: Math.round(sc![i]) })} />
        <Legend score masks stations />
      </div>
    </div>
  );
}
