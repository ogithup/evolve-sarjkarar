import { useMemo, useState } from 'react';
import { Card, ErrorBox, Legend, Slider } from '../components/ui';
import { nf, t } from '../i18n';
import { cellLonLat, cellName, useGrid, useGroup, useScores } from '../lib/hooks';
import { infoHtml, useCellInfo } from '../lib/cellcard';
import { normalize, topSpaced } from '../lib/score';
import MapView from '../map/MapView';
import { useApp } from '../store/app';

const CR = ['trafik', 'nufus', 'market', 'anayol', 'elektrik', 'rakip', 'arsa'];
const APPROX = new Set(['trafik', 'elektrik', 'arsa']);
const cname = (k: number) => t('crit.' + CR[k]) + (APPROX.has(CR[k]) ? ' ≈' : '');

export default function Uygunluk() {
  const s = useApp();
  const { grid, error, isLoading } = useGrid();
  const { sc, ms } = useScores(grid);
  const group = useGroup();
  const [sel, setSel] = useState<number | null>(null);
  const [focus, setFocus] = useState<{ i: number; k: number } | undefined>();
  const info = useCellInfo(grid?.id, sel);
  // slider positions as the user left them; the weights in use are these scaled to a sum of 1
  const [raw, setRaw] = useState<number[] | null>(null);
  // the demo's "En iyi 5 kare": the best cells that are at least d_min apart, not five neighbours
  const top = useMemo(() => (sc && grid ? topSpaced(sc, 5, grid.nx, grid.cellM / 1000, s.dmin) : []), [sc, grid, s.dmin]);
  if (isLoading) return <p>{t('app.loading')}</p>;
  if (!grid || !sc) return <ErrorBox error={error} />;
  const label = (i: number) => grid.mask[i] ? t('uyg.cellMasked', { name: cellName(i, grid.nx), why: t('mask.' + grid.mask[i]) })
    : t('uyg.cell', { name: cellName(i, grid.nx), score: Math.round(sc[i]) });
  const mahOf = (i: number) => grid.names[grid.mah[i] - 1];
  const card = (i: number) => {
    if (!grid.inside[i]) return null;
    const name = cellName(i, grid.nx);
    if (grid.mask[i]) return `<strong>Kare ${name}</strong><br>Elendi: ${t('mask.' + grid.mask[i])}`;
    return `<strong>Kare ${name}${mahOf(i) ? ' · ' + mahOf(i) : ''}</strong><br>Puan <b>${Math.round(sc[i])}</b> / 100<br>${infoHtml(i === sel ? info.data : null)}`
      + `<div class="acts"><button class="btn sm" data-act="toCard">${t('uyg.toCard')}</button></div>`;
  };
  const act = (a: string, i: number) => { if (a === 'toCard') { s.set({ whyCell: i }); location.hash = '#gerekce'; } };
  const pos = raw ?? s.weights;
  const move = (k: number, x: number) => {
    const r = pos.map((y, q) => (q === k ? x : y));
    if (r.reduce((a, b) => a + b, 0) <= 0) return;
    setRaw(r);
    s.set({ weights: normalize(r), weightSrc: 'slider' });
  };
  return (
    <div className="grid2">
      <Card title={t('uyg.title')}>
        <p>{t('uyg.counts', { inside: nf(grid.counts.inside), eligible: nf(grid.counts.eligible), people: nf(grid.counts.people) })}</p>
        {grid.warnings.map(w => <p key={w} className="warn">{t('uyg.warn', { w })}</p>)}
        <p className="hint">{t('uyg.preview', { ms: ms.toFixed(1).replace('.', ',') })}</p>
        <h3>{t('uyg.top5')}</h3>
        <p className="hint">{t('uyg.top5Hint', { d: String(s.dmin).replace('.', ',') })}</p>
        <ol>{top.map(i => <li key={i}><button className="link" onClick={() => { setSel(i); setFocus({ i, k: Date.now() }); }}>{label(i)}{grid.names[grid.mah[i] - 1] ? ` · ${grid.names[grid.mah[i] - 1]}` : ''}</button></li>)}</ol>
        {sel != null && <p className="sel" aria-live="polite">{label(sel)}{grid.names[grid.mah[sel] - 1] ? ` · ${grid.names[grid.mah[sel] - 1]}` : ''}</p>}
        <label htmlFor="cellpick">Kare numarası (klavye ile seçim)</label>
        <input id="cellpick" type="number" min={0} max={grid.n - 1} value={sel ?? ''} onChange={e => setSel(+e.target.value)} />
        <details>
          <summary>{t('uyg.quick')}</summary>
          <p className="hint">{t('uyg.quickHint')}</p>
          {pos.map((v, k) => <Slider key={k} id={'q' + k} label={cname(k)} suffix={t('uyg.quickShare', { p: Math.round(100 * s.weights[k]) })} value={v} min={0} max={1} step={0.01} onChange={x => move(k, x)} />)}
          <button className="btn ghost" disabled={s.weightSrc === 'ahp' || !group.data} onClick={() => { setRaw(null); s.set({ weights: group.data.weights, weightSrc: 'ahp' }); }}>{t('uyg.quickReset')}</button>
        </details>
        <p><a className="btn primary" href="#plan">{t('nav.plan')} →</a></p>
      </Card>
      <div>
        <MapView bbox={grid.bbox} grid={grid} values={sc} onCell={setSel} selected={sel} focus={focus} cellLabel={label} cellPopup={card} onAct={act} cardKey={info.data?.cell}
          rings={top.map(i => ({ lonlat: cellLonLat(grid, i), km: s.dmin }))}
          pins={top.map((i, q) => ({ lonlat: cellLonLat(grid, i), kind: 'ghost', label: String(q + 1) }))} layers={['stations']} height={600} />
        <Legend score masks stations />
      </div>
    </div>
  );
}
