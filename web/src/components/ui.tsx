import { ReactNode } from 'react';
import { t } from '../i18n';
import { KGM_CLASS_COLORS, LAND_COLORS, LAYER_COLORS, MASK_COLORS, NEIGH_COLOR, SCORE_RAMP } from '../map/MapView';
import { useApp } from '../store/app';
import { usePanel } from '../lib/panels';
import { SES_RAMP } from '../lib/ses';
import { cellAreaLabel } from '../lib/criteria';

/** Slider with a number box next to it: every value can be typed (WCAG 2.2: no drag-only control). */
export function Slider(p: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; suffix?: string; id: string }) {
  return (
    <div className="slider">
      <label htmlFor={p.id}>{p.label}</label>
      <div className="row">
        <input id={p.id} type="range" min={p.min} max={p.max} step={p.step} value={p.value} onChange={e => p.onChange(+e.target.value)} />
        <input aria-label={p.label + ' (sayı)'} type="number" min={p.min} max={p.max} step={p.step} value={Number(p.value.toFixed(4))}
          onChange={e => { const v = +e.target.value; if (!Number.isNaN(v)) p.onChange(Math.min(p.max, Math.max(p.min, v))); }} />
        {p.suffix && <span className="hint">{p.suffix}</span>}
      </div>
    </div>
  );
}

/** A card; with `panel` it can be hidden to a tab. The content stays mounted, so typed values are kept. */
export function Card(p: { title?: string; children: ReactNode; className?: string; panel?: string; name?: string }) {
  const [hidden, flip] = usePanel(p.panel || '');
  const folded = !!p.panel && hidden;
  return <section className={'card ' + (p.className || '') + (folded ? ' folded' : '')}>
    {p.panel && (folded ? <button type="button" className="panel-show link" onClick={flip}>{p.name} »</button>
      : <button type="button" className="panel-hide link" aria-label={t('panel.hideOf', { n: p.name || '' })} onClick={flip}>{t('veri.hidePanel')}</button>)}
    {p.title && <h2>{p.title}</h2>}{p.children}</section>;
}

export function Bar(p: { value: number; max?: number; label?: string; color?: string }) {
  const w = Math.max(0, Math.min(100, (100 * p.value) / (p.max || 1)));
  return <div className="bar" role="meter" aria-valuenow={p.value} aria-valuemin={0} aria-valuemax={p.max || 1} aria-label={p.label}><i style={{ width: w + '%', background: p.color }} /></div>;
}

export function Progress(p: { value: number; onCancel?: () => void }) {
  return <div className="progress"><Bar value={p.value} label="ilerleme" /><span>{t('test.progress', { p: Math.round(p.value * 100) })}</span>
    {p.onCancel && <button className="btn ghost sm" onClick={p.onCancel}>{t('test.cancel')}</button>}</div>;
}

/** ramp: name of a cell layer other than the score (a criterion, data confidence, demand, disagreement). */
export function Legend(p: { unit?: string; directionLabel?: string; gridStatsLabel?: string; score?: boolean; ramp?: string; rampColors?: string[];
  rampHint?: string; masks?: boolean; stations?: boolean; layers?: string[] }) {
  const cellM = useApp(s => s.cellM);
  const cells = p.score || p.ramp || p.masks;      // the cell size only matters where cells are drawn
  const special = ['stations', 'kgm_lines', 'landuse', 'ses'];
  const mahSrc = useApp(s => s.mahSrc);
  return (
    <div className="legend" aria-label="Lejant">
      {p.score && <div><b>{t('legend.score')}</b><span className="ramp">{SCORE_RAMP.map(c => <i key={c} style={{ background: c }} />)}</span><span className="hint">0 → 100</span></div>}
      {p.ramp && <div><b>{p.ramp}</b><span className="ramp">{(p.rampColors || SCORE_RAMP).map(c => <i key={c} style={{ background: c }} />)}</span><span className="hint">{p.rampHint ?? '0 → 100'}</span></div>}
      {p.layers?.includes('kgm_lines') && <div><b>{t('layers.kgm_lines')}</b><span className="ramp">{KGM_CLASS_COLORS.slice(1).map(c => <i key={c} style={{ background: c }} />)}</span><span className="hint">{t('legend.kgmClass')}</span></div>}
      {p.layers?.includes('ses') && <div><b>{t('legend.ses')}</b><span className="ramp">{SES_RAMP.map(c => <i key={c} style={{ background: c }} />)}</span><span className="hint">{t('legend.sesRange')} · {t('socio.tag')}</span></div>}
      {p.layers?.includes('landuse') && <div><b>{t('layers.landuse')}</b>{[1, 2, 3].map(k => <span key={k} className="sw"><i style={{ background: LAND_COLORS[k] }} />{t('legend.land.' + k)}</span>)}</div>}
      {p.masks && <div><b>{t('legend.mask')}</b>{[1, 2, 3, 4, 5, 6].map(k => <span key={k} className="sw"><i style={{ background: MASK_COLORS[k] }} />{t('mask.' + k)}</span>)}</div>}
      {p.stations && <div>{(['dc', 'ac', 'private'] as const).map(k => <span key={k} className="sw"><i className="dot" style={{ background: LAYER_COLORS[k] }} />{t('legend.' + k)}</span>)}
        <span className="sw"><i className="dot big" style={{ background: LAYER_COLORS.dc }} />{t('legend.cluster')}</span></div>}
      {p.layers && <div>{p.layers.filter(l => !special.includes(l)).map(l => <span key={l} className="sw"><i className="dot" style={{ background: l === 'neighbourhoods' ? NEIGH_COLOR[mahSrc] : LAYER_COLORS[l] }} />{t('layers.' + l)}</span>)}</div>}
      {cells && <div className="hint">{cellAreaLabel(cellM)}{p.unit ? ` · Birim: ${p.unit}` : ''}{p.directionLabel ? ` · ${p.directionLabel}` : ''}</div>}
      {p.gridStatsLabel && <div className="hint">{p.gridStatsLabel}</div>}
    </div>
  );
}

export function ErrorBox(p: { error: unknown }) {
  if (!p.error) return null;
  return <div className="err" role="alert">{t('app.error', { msg: (p.error as Error).message || String(p.error) })}</div>;
}
