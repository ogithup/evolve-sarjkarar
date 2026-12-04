import { ReactNode } from 'react';
import { t } from '../i18n';
import { LAYER_COLORS, MASK_COLORS, SCORE_RAMP } from '../map/MapView';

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

export function Card(p: { title?: string; children: ReactNode; className?: string }) {
  return <section className={'card ' + (p.className || '')}>{p.title && <h2>{p.title}</h2>}{p.children}</section>;
}

export function Bar(p: { value: number; max?: number; label?: string; color?: string }) {
  const w = Math.max(0, Math.min(100, (100 * p.value) / (p.max || 1)));
  return <div className="bar" role="meter" aria-valuenow={p.value} aria-valuemin={0} aria-valuemax={p.max || 1} aria-label={p.label}><i style={{ width: w + '%', background: p.color }} /></div>;
}

export function Progress(p: { value: number; onCancel?: () => void }) {
  return <div className="progress"><Bar value={p.value} label="ilerleme" /><span>{t('test.progress', { p: Math.round(p.value * 100) })}</span>
    {p.onCancel && <button className="btn ghost sm" onClick={p.onCancel}>{t('test.cancel')}</button>}</div>;
}

export function Legend(p: { score?: boolean; masks?: boolean; stations?: boolean; layers?: string[] }) {
  return (
    <div className="legend" aria-label="Lejant">
      {p.score && <div><b>{t('legend.score')}</b><span className="ramp">{SCORE_RAMP.map(c => <i key={c} style={{ background: c }} />)}</span><span className="hint">0 → 100</span></div>}
      {p.masks && <div><b>{t('legend.mask')}</b>{[1, 2, 3, 4, 5, 6].map(k => <span key={k} className="sw"><i style={{ background: MASK_COLORS[k] }} />{t('mask.' + k)}</span>)}</div>}
      {p.stations && <div>{(['dc', 'ac', 'private'] as const).map(k => <span key={k} className="sw"><i className="dot" style={{ background: LAYER_COLORS[k] }} />{t('legend.' + k)}</span>)}
        <span className="sw"><i className="dot big" style={{ background: LAYER_COLORS.dc }} />{t('legend.cluster')}</span></div>}
      {p.layers && <div>{p.layers.filter(l => l !== 'stations').map(l => <span key={l} className="sw"><i className="dot" style={{ background: LAYER_COLORS[l] }} />{t('layers.' + l)}</span>)}</div>}
    </div>
  );
}

export function ErrorBox(p: { error: unknown }) {
  if (!p.error) return null;
  return <div className="err" role="alert">{t('app.error', { msg: (p.error as Error).message || String(p.error) })}</div>;
}
