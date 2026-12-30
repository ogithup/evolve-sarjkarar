import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api } from '../api/client';
import { Contradictions } from '../components/Contradictions';
import { FieldCard, FieldLayerRow, FieldLegend, useFieldReports } from '../components/FieldReports';
import { LayerChecks, LAYERS } from '../components/LayerChecks';
import { RentBox, SocioBox } from '../components/Socio';
import { ErrorBox } from '../components/ui';
import VeriLegend from '../components/VeriLegend';
import { nf, pc, t } from '../i18n';
import { cardHtml, rankOf, useCellInfo } from '../lib/cellcard';
import { rampOf } from '../lib/criteria';
import { inDistrict, onePerSite, pinIcon, pinKind, unseenCount, unseenElsewhere, useFieldLayer, visibleReports } from '../lib/field';
import { cellName, useCriteria, useGrid } from '../lib/hooks';
import { cellValues, critCorr, prepareLayerGridData } from '../lib/layers';
import MapView from '../map/MapView';
import { usePanel } from '../lib/panels';
import { PERM, useApp } from '../store/app';

const CR = ['trafik', 'nufus', 'market', 'anayol', 'elektrik', 'rakip', 'arsa'];
const APPROX = new Set(['trafik', 'elektrik', 'arsa']);
// cell layers: the seven criteria in their fixed order; map completeness (OSM) and demand are under "Ek görünümler"
const EXTRA = ['conf', 'demand'];
const DEMAND_RAMP = ['#FBEBDD', '#F6D3B0', '#F0B27A', '#E48A38', '#C8651B', '#8F4410'];
const CONF_RAMP = ['#E3EAFB', '#C4D4F5', '#9DB8EC', '#6F93DE', '#2456C8', '#163B8F'];   // map completeness (the demo's "data confidence") in blue
const cellLabel = (key: string) => key[0] === 'k' ? t('crit.' + CR[+key[1]]) + (APPROX.has(CR[+key[1]]) ? ' ≈' : '') : t('veri.cell.' + key);
const wide = () => typeof innerWidth === 'number' && innerWidth > 900;

/** Data screen (ONB-10…15): the map fills the page; layers, basemap, legend and sources float over it. */
export default function Veri() {
  const fr = useQuery({ queryKey: ['fresh'], queryFn: () => api('/layers/freshness') });
  const { grid } = useGrid();
  const lay = useApp(s => s.lay);
  const cellM = useApp(s => s.cellM);
  const role = useApp(s => s.role);
  const setApp = useApp(s => s.set);
  const [cell, setCell] = useState('k1');
  const [masksOn, setMasksOn] = useState(false);   // 24 Dec: Elenen alanlar starts off
  const [sel, setSel] = useState<number | null>(null);
  const [leftOff, flipLeft] = usePanel('veri.left');
  const [sources, setSources] = useState(false);
  const [legendOff, flipLegend] = usePanel('veri.legend');
  const [about, setAbout] = useState('');
  const [pad] = useState(() => (wide() ? { top: 20, bottom: 20, left: 320, right: 260 } : { top: 20, bottom: 20, left: 20, right: 20 }));
  const { color, unit, topics, meta } = useCriteria();
  const info = useCellInfo(grid?.id, sel);
  // field reports (#128, #131): pins of the open district out of the all-district list of the bell; the layer is on while
  // this district has unseen reports, unless switched by hand
  const fl = useFieldLayer();
  const frq = useFieldReports();
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api('/areas') });
  const district = useApp(s => s.district);
  const reports = useMemo(() => inDistrict(frq.data?.reports || [], district), [frq.data, district]);
  const elsewhere = unseenElsewhere(frq.data?.reports || [], district);
  const frOn = fl.on ?? unseenCount(reports) > 0;
  const marks = useMemo(() => (frOn ? onePerSite(visibleReports(reports, fl)) : []).map(q => ({ id: q.id, lonlat: q.lonlat, kind: pinKind(q),
    icon: pinIcon(q), label: `${q.plan} / ${q.seq}`, pulse: q.id === fl.focus })), [reports, frOn, fl.seen, fl.ok, fl.focus]);
  const openR = frOn ? reports.find(q => q.id === fl.open) : undefined;
  const focusR = reports.find(q => q.id === fl.focus);
  const values = useMemo(() => (grid && cell ? cellValues(grid, cell) : null), [grid, cell]);
  const r = useMemo(() => (grid ? critCorr(grid.crit, grid.n, grid.el, 1, 2) : 0), [grid]);
  const crit = cell[0] === 'k' ? CR[+cell[1]] : '';
  const ramp = cell === 'demand' ? DEMAND_RAMP : cell === 'conf' ? CONF_RAMP : crit ? rampOf(color[crit]) : undefined;
  const data = useMemo(() => {
    if (!grid || !values || !cell) return undefined;
    return prepareLayerGridData(cell, values.filter((_, i) => grid.inside[i] && !grid.mask[i]));
  }, [grid, values, cell]);
  const metaOf = (key: string) => meta?.criteria?.find((c: any) => c.key === key);
  const text = (i: number) => {
    if (!grid || !values) return '';
    const name = cellName(i, grid.nx);
    if (!grid.inside[i]) return t('veri.cellOutside', { name });
    if (masksOn && grid.mask[i]) return t('uyg.cellMasked', { name, why: t('mask.' + grid.mask[i]) });
    return cell ? t('veri.cellValue', { name, layer: cellLabel(cell), v: Math.round(100 * values[i]) }) : `Kare ${name}`;
  };
  // values of the scored cells in ascending order, for "karelerin %X'inden …" on the card
  const sorted = useMemo(() => {
    if (!grid || !values) return null;
    const v: number[] = [];
    for (let i = 0; i < grid.n; i++) if (grid.inside[i] && !grid.mask[i] && values[i] >= 0) v.push(values[i]);
    return Float64Array.from(v).sort();
  }, [grid, values]);
  const layerKey = crit || cell;
  const card = (i: number) => {
    if (!grid || !grid.inside[i]) return null;
    const mah = grid.names[grid.mah[i] - 1];
    const masked = grid.mask[i] && masksOn ? t('mask.' + grid.mask[i]) : undefined;
    const v = cell && values ? values[i] : undefined;
    return cardHtml({ name: cellName(i, grid.nx), mah, masked, layer: layerKey || undefined, layerLabel: cell ? cellLabel(cell) : '', color: crit ? color[crit] : ramp?.[4],
      value: v != null && v >= 0 ? v : undefined, rank: v != null && v >= 0 && sorted ? rankOf(sorted, v) : undefined, approx: APPROX.has(crit),
      source: crit ? metaOf(crit)?.source : cell ? t('vk.src.' + cell) : undefined, info: i === sel ? info.data : null });
  };
  // the socio-economic layer is a district fill under the cells: choosing it hides the cell layer, choosing a cell layer drops it
  const pick = (k: string) => { setCell(k); setSel(null); if (k && lay.includes('ses')) setApp({ lay: lay.filter(x => x !== 'ses') }); };
  const sesOn = !cell && lay.includes('ses');
  const showSes = () => { setCell(''); setSel(null); if (!lay.includes('ses')) setApp({ lay: [...lay, 'ses'] }); };
  const rentOn = lay.includes('land_prices');
  const flipRent = (on: boolean) => setApp({ lay: on ? [...lay, 'land_prices'] : lay.filter(x => x !== 'land_prices') });
  const rows: any[] = fr.data?.rows || [];
  const open = lay.filter(l => LAYERS.includes(l)).length;

  return (
    <div className="vscreen">
      <h1 className="sr-only">{t('veri.title')}</h1>
      {grid && <MapView stationRival={!!role && PERM[role].includes('veri')} bbox={grid.bbox} grid={cell || masksOn ? grid : null} values={values} valueMax={1} showMask={masksOn}
        ramp={ramp} onCell={setSel} selected={sel} height="100%" pad={pad} marks={marks} onMark={id => fl.set({ open: id })}
        goTo={focusR ? { lonlat: focusR.lonlat, zoom: 15.5, key: focusR.id } : undefined} buildingsOn={false} cellLabel={text} popupClass="vk" cellPopup={card} cardKey={info.data ? info.data.cell : undefined}
        floating={{ screen: 'veri', masks: masksOn, setMasks: setMasksOn, hideCards: sources, side: <div className="fp"><Contradictions bbox={grid.bbox} /></div> }} />}

      <div className="fp-col">
      {leftOff && <button className="fp fp-show" onClick={flipLeft}>{t('veri.showPanel')}</button>}
      {!leftOff && <aside className="fp fp-left" aria-label={t('map.layers')}>
        <div className="fp-head"><b>{t('map.layers')}</b><button className="link" onClick={flipLeft}>{t('veri.hidePanel')}</button></div>
        <FieldLayerRow reports={reports} on={frOn} days={frq.data?.days} district={areas.data?.[district]?.name} elsewhere={elsewhere} />
        <div role="radiogroup" aria-label={t('veri.seven')}>
          {topics.map(g => <div key={g.key} className="topic"><h2>{t('topic.' + g.key)}</h2>
            {g.crit.map(c => { const k = 'k' + CR.indexOf(c), m = metaOf(c); return <div key={c} className={'critrow' + (cell === k ? ' on' : '')}>
              <label className="check radio">
                <input type="radio" name="layer" checked={cell === k} onChange={() => pick(k)} /> <i className="swdot" style={{ background: color[c] }} />{cellLabel(k)}</label>
              <button type="button" className="qm" aria-expanded={about === c} aria-label={t('veri.about', { n: cellLabel(k) })} onClick={() => setAbout(about === c ? '' : c)}>?</button>
              <span className="unit">{unit[c]}</span>
              {about === c && m && <div className="aboutbox"><b>{m.name}</b><br />{t('veri.formula')}: {m.formula}<br />{t('veri.src')}: {m.source}<br />{m.unit} · {t('veri.higher')}{m.proxy ? ' · ' + t('veri.proxy') : ''}</div>}
            </div>; })}
            {g.key === 'people' && <div className={'critrow' + (sesOn ? ' on' : '')}>
              <label className="check radio"><input type="radio" name="layer" checked={sesOn} onChange={showSes} /> <i className="swdot" style={{ background: '#6A4C93' }} />{t('veri.socio')}</label>
              <button type="button" className="qm" aria-expanded={about === 'ses'} aria-label={t('veri.about', { n: t('veri.socio') })} onClick={() => setAbout(about === 'ses' ? '' : 'ses')}>?</button>
              <span className="unit">{t('socio.unit')}</span>
              {about === 'ses' && <div className="aboutbox">{t('socio.whyNoSlider')}</div>}
              {sesOn && <div className="aboutbox sociobox"><SocioBox /></div>}
            </div>}
            {g.key === 'money' && <div className={'critrow' + (rentOn ? ' on' : '')}>
              <label className="check"><input type="checkbox" checked={rentOn} onChange={e => flipRent(e.target.checked)} /> <i className="swdot" style={{ background: '#8A4B14' }} />{t('veri.rent')}</label>
              <span /><span className="unit">{t('rent.unit')}</span>
              {rentOn && <div className="aboutbox sociobox"><RentBox /></div>}
            </div>}
          </div>)}
        </div>
        <details className="acc"><summary>{t('veri.views')}</summary>
          {EXTRA.map(k => <label key={k} className="check radio">
            <input type="radio" name="layer" checked={cell === k} onChange={() => pick(k)} onClick={() => { if (cell === k) pick(''); }} /> {t('veri.extra.' + k)}</label>)}
          <p className="hint">{t('veri.extraHint')}</p>
          <p className="hint">{t('veri.cellsHint')}</p>
        </details>
        <details className="acc"><summary>{t('veri.layers')} <small>{t('veri.nOpen', { n: open, t: LAYERS.length })}</small></summary>
          <LayerChecks checked={l => lay.includes(l)} toggle={(l, on) => setApp({ lay: on ? [...lay, l] : lay.filter(x => x !== l) })} />
          <p className="hint">{t('veri.layersHint')}</p>
        </details>
        <button className="btn fp-src" aria-expanded={sources} aria-pressed={sources} onClick={() => setSources(!sources)}>{t('veri.sources', { n: rows.length })}</button>
        <ErrorBox error={fr.error} />
      </aside>}
      {legendOff && <button className="fp fp-show" onClick={flipLegend}>{t('panel.legend')} »</button>}
      {!legendOff && <section className="fp fp-legend" aria-label="Lejant">
        <button className="link panel-hide" aria-label={t('panel.hideOf', { n: t('panel.legend') })} onClick={flipLegend}>{t('veri.hidePanel')}</button>
        <VeriLegend k={layerKey} label={cell ? cellLabel(cell) : ''} source={crit ? metaOf(crit)?.source : cell ? t('vk.src.' + cell) : undefined}
          color={crit ? color[crit] : undefined} ramp={ramp} approx={APPROX.has(crit)} cells={data?.stats.validCount} masks={masksOn} layers={lay} sesOn={sesOn}>
          {r >= 0.7 && <p className="warn" role="status">{t('veri.dup', { p: pc(r) })}</p>}
          {frOn && <FieldLegend ok={fl.ok} />}
          {sel != null && grid && <p className="sr-only" aria-live="polite">{text(sel)}</p>}
        </VeriLegend>
      </section>}
      </div>

      {openR && <FieldCard r={openR} onClose={() => fl.set({ open: null, focus: null })} />}

      {sources && <section className="fp fp-drawer" aria-label={t('veri.sourcesTitle')}>
        <div className="fp-head"><b>{t('veri.sourcesTitle')}</b><button className="link" onClick={() => setSources(false)}>{t('veri.close')}</button></div>
        <div className="tblwrap"><table className="tbl"><thead><tr><th>{t('veri.layer')}</th><th>{t('veri.source')}</th><th>{t('veri.date')}</th><th>{t('veri.count')}</th><th>{t('veri.status')}</th><th>{t('veri.licence')}</th></tr></thead>
          <tbody>{rows.map(q => (
            <tr key={q.layer}><td>{q.layer}{!q.scored && <span className="tag">{t('veri.notScored')}</span>}</td><td>{q.source}</td><td>{q.date}</td>
              <td>{q.count ? nf(q.count) : '—'}</td><td><span className={'st ' + q.status}>{t('veri.status.' + q.status)}</span></td><td className="hint">{q.licence}</td></tr>))}
          </tbody></table></div>
        <p className="hint">{fr.data?.note_trafo}</p>
      </section>}

    </div>
  );
}
