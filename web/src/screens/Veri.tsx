import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api } from '../api/client';
import { Card, ErrorBox, Legend } from '../components/ui';
import { nf, t } from '../i18n';
import { cellName, useGrid } from '../lib/hooks';
import { cellValues } from '../lib/layers';
import MapView from '../map/MapView';

const LAYERS = ['stations', 'substations', 'poi', 'masks', 'neighbourhoods', 'bus', 'metro', 'power', 'kgm', 'kgm_lines', 'landuse', 'lanes',
  'osm_only_chargers', 'ocm'];
const CR = ['trafik', 'nufus', 'market', 'anayol', 'elektrik', 'rakip', 'arsa'];
const APPROX = new Set(['trafik', 'elektrik', 'arsa']);
// cell layers: the seven criteria in their fixed order, then the data confidence and the demand
const CELLS = ['k0', 'k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'conf', 'demand'];
const cellLabel = (key: string) => key[0] === 'k' ? t('crit.' + CR[+key[1]]) + (APPROX.has(CR[+key[1]]) ? ' ≈' : '') : t('veri.cell.' + key);

export default function Veri() {
  const fr = useQuery({ queryKey: ['fresh'], queryFn: () => api('/layers/freshness') });
  const { grid } = useGrid();
  const [on, setOn] = useState<string[]>(['stations', 'substations']);
  const [cell, setCell] = useState('');
  const [sel, setSel] = useState<number | null>(null);
  const values = useMemo(() => (grid && cell ? cellValues(grid, cell) : null), [grid, cell]);
  const selText = () => {
    if (!grid || !values || sel == null || sel < 0 || sel >= grid.n) return '';
    const name = cellName(sel, grid.nx);
    if (!grid.inside[sel]) return t('veri.cellOutside', { name });
    if (grid.mask[sel]) return t('uyg.cellMasked', { name, why: t('mask.' + grid.mask[sel]) });
    return t('veri.cellValue', { name, layer: cellLabel(cell), v: Math.round(100 * values[sel]) });
  };
  return (
    <div className="grid2">
      <Card title={t('veri.title')}>
        <ErrorBox error={fr.error} />
        <table className="tbl"><thead><tr><th>{t('veri.layer')}</th><th>{t('veri.source')}</th><th>{t('veri.date')}</th><th>{t('veri.count')}</th><th>{t('veri.status')}</th><th>{t('veri.licence')}</th></tr></thead>
          <tbody>{(fr.data?.rows || []).map((r: any) => (
            <tr key={r.layer}><td>{r.layer}{!r.scored && <span className="tag">{t('veri.notScored')}</span>}</td><td>{r.source}</td><td>{r.date}</td>
              <td>{r.count ? nf(r.count) : '—'}</td><td><span className={'st ' + r.status}>{t('veri.status.' + r.status)}</span></td><td className="hint">{r.licence}</td></tr>))}
          </tbody></table>
        <p className="hint">{fr.data?.note_trafo}</p>
        <label htmlFor="cl">{t('veri.cells')}</label>
        <select id="cl" value={cell} onChange={e => { setCell(e.target.value); setSel(null); }}>
          <option value="">{t('veri.cellNone')}</option>
          {CELLS.map(k => <option key={k} value={k}>{cellLabel(k)}</option>)}
        </select>
        <p className="hint">{t('veri.cellsHint')}</p>
        {selText() && <p className="sel" aria-live="polite">{selText()}</p>}
        <fieldset><legend>{t('veri.layers')}</legend>
          {LAYERS.map(l => <label key={l} className="check"><input type="checkbox" checked={on.includes(l)} onChange={e => setOn(e.target.checked ? [...on, l] : on.filter(x => x !== l))} /> {t('layers.' + l)}</label>)}
          <p className="hint">{t('veri.layersHint')}</p>
        </fieldset>
      </Card>
      <div>
        {grid && <MapView bbox={grid.bbox} grid={cell ? grid : null} values={values} valueMax={1} onCell={setSel} selected={sel} layers={on} height={600} />}
        <Legend ramp={cell ? cellLabel(cell) : undefined} masks={!!cell} stations layers={on} />
      </div>
    </div>
  );
}
