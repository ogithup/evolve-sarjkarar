import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api } from '../api/client';
import { Card, ErrorBox, Legend } from '../components/ui';
import { nf, pc, t } from '../i18n';
import { cellName, useGrid } from '../lib/hooks';
import { infoHtml, useCellInfo } from '../lib/cellcard';
import { cellValues, critCorr, formatGridStatsLabel, prepareLayerGridData } from '../lib/layers';
import { CRIT_COLOR, rampOf, TOPICS } from '../lib/criteria';
import { Contradictions } from '../components/Contradictions';
import MapView, { LAYER_COLORS, MASK_COLORS } from '../map/MapView';
import { useApp } from '../store/app';

const LAYERS = ['stations', 'substations', 'poi', 'neighbourhoods', 'bus', 'metro', 'power', 'kgm', 'kgm_lines', 'landuse', 'lanes',
  'osm_only_chargers', 'ocm'];
const CR = ['trafik', 'nufus', 'market', 'anayol', 'elektrik', 'rakip', 'arsa'];
const APPROX = new Set(['trafik', 'elektrik', 'arsa']);
// cell layers: the seven criteria in their fixed order; data confidence and demand are the radio buttons of "Ek katmanlar"
const CELLS = ['k0', 'k1', 'k2', 'k3', 'k4', 'k5', 'k6'];
const EXTRA = ['conf', 'demand'];
const DEMAND_RAMP = ['#FBEBDD', '#F6D3B0', '#F0B27A', '#E48A38', '#C8651B', '#8F4410'];
const CONF_RAMP = ['#E3EAFB', '#C4D4F5', '#9DB8EC', '#6F93DE', '#2456C8', '#163B8F'];   // the demo shows data confidence in blue
const cellLabel = (key: string) => key[0] === 'k' ? t('crit.' + CR[+key[1]]) + (APPROX.has(CR[+key[1]]) ? ' ≈' : '') : t('veri.cell.' + key);

export default function Veri() {
  const fr = useQuery({ queryKey: ['fresh'], queryFn: () => api('/layers/freshness') });
  const { grid } = useGrid();
  const lay = useApp(s => s.lay);
  const setApp = useApp(s => s.set);
  const [cell, setCell] = useState('k0');
  const [masksOn, setMasksOn] = useState(true);
  const [sel, setSel] = useState<number | null>(null);
  const meta = useQuery({ queryKey: ['critmeta'], queryFn: () => api('/criteria/meta'), staleTime: Infinity });
  const [about, setAbout] = useState('');
  const info = useCellInfo(grid?.id, sel);
  const values = useMemo(() => (grid && cell ? cellValues(grid, cell) : null), [grid, cell]);
  const r = useMemo(() => (grid ? critCorr(grid.crit, grid.n, grid.el, 1, 2) : 0), [grid]);
  const crit = cell[0] === 'k' ? CR[+cell[1]] : '';
  const ramp = cell === 'demand' ? DEMAND_RAMP : cell === 'conf' ? CONF_RAMP : crit ? rampOf(CRIT_COLOR[crit]) : undefined;
  const stats = useMemo(() => {
    if (!grid || !values || !cell) return undefined;
    const shown = values.filter((_, i) => grid.inside[i] && !grid.mask[i]);
    const d = prepareLayerGridData(cell, shown);
    return formatGridStatsLabel(d.stats, d.unit);
  }, [grid, values, cell]);
  const m = meta.data?.criteria?.find((c: any) => c.key === about);
  const hint = cell === 'demand' ? t('veri.lowHigh') : cell === 'conf' ? t('veri.lowHighConf') : cell ? t('veri.lowHighScore') : undefined;
  const text = (i: number) => {
    if (!grid || !values) return '';
    const name = cellName(i, grid.nx);
    if (!grid.inside[i]) return t('veri.cellOutside', { name });
    if (masksOn && grid.mask[i]) return t('uyg.cellMasked', { name, why: t('mask.' + grid.mask[i]) });
    return cell ? t('veri.cellValue', { name, layer: cellLabel(cell), v: Math.round(100 * values[i]) }) : `Kare ${name}`;
  };
  const card = (i: number) => {
    if (!grid || !grid.inside[i]) return null;
    const name = cellName(i, grid.nx), mah = grid.names[grid.mah[i] - 1];
    const head = grid.mask[i] && masksOn ? `<strong>Bu kare elendi</strong><br>Sebep: ${t('mask.' + grid.mask[i])}`
      : `<strong>Kare ${name}${mah ? ' · ' + mah : ''}</strong><br>${cell ? cellLabel(cell) + ': <b>' + (values![i]).toFixed(2).replace('.', ',') + '</b> (0–1)' : ''}`;
    return head + '<br>' + infoHtml(i === sel ? info.data : null);
  };
  return (
    <div className="grid2">
      <Card title={t('veri.title')}>
        <ErrorBox error={fr.error} />
        <table className="tbl"><thead><tr><th>{t('veri.layer')}</th><th>{t('veri.source')}</th><th>{t('veri.date')}</th><th>{t('veri.count')}</th><th>{t('veri.status')}</th><th>{t('veri.licence')}</th></tr></thead>
          <tbody>{(fr.data?.rows || []).map((q: any) => (
            <tr key={q.layer}><td>{q.layer}{!q.scored && <span className="tag">{t('veri.notScored')}</span>}</td><td>{q.source}</td><td>{q.date}</td>
              <td>{q.count ? nf(q.count) : '—'}</td><td><span className={'st ' + q.status}>{t('veri.status.' + q.status)}</span></td><td className="hint">{q.licence}</td></tr>))}
          </tbody></table>
        <p className="hint">{fr.data?.note_trafo}</p>
        <h3>{t('veri.seven')}</h3>
        <div className="opts" role="radiogroup" aria-label={t('veri.seven')}>
          {TOPICS.map(g => <div key={g.key} className="topic"><h4>{t('topic.' + g.key)}</h4>
            {g.crit.map(c => { const k = 'k' + CR.indexOf(c); return <div key={c} className="critrow">
              <label className={'check radio' + (cell === k ? ' on' : '')}>
                <input type="radio" name="layer" checked={cell === k} onChange={() => { setCell(k); setSel(null); }} /> <i className="swdot" style={{ background: CRIT_COLOR[c] }} />{cellLabel(k)}</label>
              <button type="button" className="qm" aria-expanded={about === c} aria-label={t('veri.about', { n: cellLabel(k) })} onClick={() => setAbout(about === c ? '' : c)}>?</button>
              {about === c && m && <div className="aboutbox"><b>{m.name}</b><br />{t('veri.formula')}: {m.formula}<br />{t('veri.src')}: {m.source}<br />{m.unit} · {t('veri.higher')}{m.proxy ? ' · ' + t('veri.proxy') : ''}</div>}
            </div>; })}
            {g.key === 'people' && <p className="nodata">{t('veri.socio')} <span className="tag">{t('veri.searching')}</span></p>}
            {g.key === 'money' && <p className="nodata">{t('veri.rent')} <span className="tag">{t('veri.searching')}</span></p>}
          </div>)}
        </div>
        <p className="hint">{t('veri.cellsHint')}</p>
        {r >= 0.7 && <p className="warn" role="status">{t('veri.dup', { p: pc(r) })}</p>}
        {sel != null && grid && <p className="sel" aria-live="polite">{text(sel)}</p>}
        <fieldset className="extra"><legend>{t('veri.extra')}</legend>
          <label className="check"><input type="checkbox" checked={masksOn} onChange={e => setMasksOn(e.target.checked)} /> {t('layers.masks')}</label>
          {EXTRA.map(k => <label key={k} className={'check radio' + (cell === k ? ' on' : '')}>
            <input type="radio" name="layer" checked={cell === k} onChange={() => { setCell(k); setSel(null); }}
              onClick={() => { if (cell === k) { setCell(''); setSel(null); } }} /> {t('veri.extra.' + k)}</label>)}
          {masksOn && <span className="sw"><i style={{ background: MASK_COLORS[1] }} />{t('veri.masked')}</span>}
          <span className="sw"><i className="dot" style={{ background: LAYER_COLORS.dc }} />{t('veri.existing')}</span>
          <p className="hint">{t('veri.extraHint')}</p>
        </fieldset>
        <fieldset><legend>{t('veri.layers')}</legend>
          {LAYERS.map(l => <label key={l} className="check"><input type="checkbox" checked={lay.includes(l)} onChange={e => setApp({ lay: e.target.checked ? [...lay, l] : lay.filter(x => x !== l) })} /> {t('layers.' + l)}</label>)}
          <p className="hint">{t('veri.layersHint')}</p>
        </fieldset>
      </Card>
      <div>
        {grid && <MapView bbox={grid.bbox} grid={cell || masksOn ? grid : null} values={values} valueMax={1} showMask={masksOn}
          ramp={ramp} onCell={setSel} selected={sel} layers={['stations']} height={600} cellLabel={text} cellPopup={card} cardKey={info.data ? info.data.cell : undefined} />}
        <Legend ramp={cell ? cellLabel(cell) : undefined} rampColors={ramp} rampHint={hint} masks={masksOn} stations layers={lay}
          unit={cell ? prepareLayerGridData(cell, new Float32Array()).unit : undefined} directionLabel={crit ? t('veri.higher') : undefined} gridStatsLabel={stats} />
        {grid && <Contradictions bbox={grid.bbox} />}
      </div>
    </div>
  );
}
