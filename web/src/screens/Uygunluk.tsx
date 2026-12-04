import { useMemo, useState } from 'react';
import { Card, ErrorBox, Legend } from '../components/ui';
import { nf, t } from '../i18n';
import { cellLonLat, cellName, useGrid, useScores } from '../lib/hooks';
import { topIdx } from '../lib/score';
import MapView from '../map/MapView';

export default function Uygunluk() {
  const { grid, error, isLoading } = useGrid();
  const { sc, ms } = useScores(grid);
  const [sel, setSel] = useState<number | null>(null);
  const top = useMemo(() => (sc ? topIdx(sc, 5) : []), [sc]);
  if (isLoading) return <p>{t('app.loading')}</p>;
  if (!grid || !sc) return <ErrorBox error={error} />;
  const label = (i: number) => grid.mask[i] ? t('uyg.cellMasked', { name: cellName(i, grid.nx), why: t('mask.' + grid.mask[i]) })
    : t('uyg.cell', { name: cellName(i, grid.nx), score: Math.round(sc[i]) });
  return (
    <div className="grid2">
      <Card title={t('uyg.title')}>
        <p>{t('uyg.counts', { inside: nf(grid.counts.inside), eligible: nf(grid.counts.eligible), people: nf(grid.counts.people) })}</p>
        {grid.warnings.map(w => <p key={w} className="warn">{t('uyg.warn', { w })}</p>)}
        <p className="hint">{t('uyg.preview', { ms: ms.toFixed(1).replace('.', ',') })}</p>
        <h3>{t('uyg.top5')}</h3>
        <ol>{top.map(i => <li key={i}><button className="link" onClick={() => setSel(i)}>{label(i)}{grid.names[grid.mah[i] - 1] ? ` · ${grid.names[grid.mah[i] - 1]}` : ''}</button></li>)}</ol>
        {sel != null && <p className="sel" aria-live="polite">{label(sel)}{grid.names[grid.mah[sel] - 1] ? ` · ${grid.names[grid.mah[sel] - 1]}` : ''}</p>}
        <label htmlFor="cellpick">Kare numarası (klavye ile seçim)</label>
        <input id="cellpick" type="number" min={0} max={grid.n - 1} value={sel ?? ''} onChange={e => setSel(+e.target.value)} />
        <p><a className="btn primary" href="#plan">{t('nav.plan')} →</a></p>
      </Card>
      <div>
        <MapView bbox={grid.bbox} grid={grid} values={sc} onCell={setSel} selected={sel}
          pins={top.map((i, q) => ({ lonlat: cellLonLat(grid, i), kind: 'ghost', label: String(q + 1) }))} layers={['stations']} height={600} />
        <Legend score masks stations />
      </div>
    </div>
  );
}
