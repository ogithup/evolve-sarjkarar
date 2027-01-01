import { useState } from 'react';
import { t } from '../i18n';
import { CRITERIA } from '../lib/criteria';
import { valueWord } from '../lib/cellcard';
import { GROUPS, PRESETS, critChange, groupShare, presetOf, summary, type Levels, type Preset } from '../lib/groups';
import { LEVELS, pct } from '../lib/levels';
import type { Level } from '../store/app';

/** "Neye önem veriyorsun?" in three groups (draft 24 Dec): preset buttons, one sentence on what changed against the
 *  balanced start, and per criterion its level slider, the chosen kare's own value ("bu karede") and a line when moved. */
export function Importance(p: {
  levels: Levels; weights: number[]; custom: boolean;          // custom = weights that no levels give (Ne olsaydı girerdi?)
  onLevel: (k: string, v: Level) => void; onPreset: (lv: Levels) => void; onReset: () => void;
  here?: (k: string) => number | null;                         // the chosen kare's 0–1 value of a criterion
  changed?: { k: number; n: number };
}) {
  const [open, setOpen] = useState<string[]>(['mus']);
  const flip = (g: string) => setOpen(o => (o.includes(g) ? o.filter(x => x !== g) : [...o, g]));
  const preset: Preset = p.custom ? 'ozel' : presetOf(p.levels);
  const w = p.weights;
  return <div className="imp">
    <div className="headrow"><h3><span className="num">3</span>{t('ys.n3')}</h3>
      <button className="link" onClick={p.onReset} disabled={preset === 'dengeli'}>{t('imp.reset')}</button></div>
    <div className="imp-pre" role="radiogroup" aria-label={t('imp.presets')}>
      {(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map(k => <button key={k} role="radio" aria-checked={preset === k}
        onClick={() => p.onPreset(PRESETS[k])}>{t('imp.p.' + k)}</button>)}
      {preset === 'ozel' && <span className="ozel" role="radio" aria-checked="true">{t('imp.p.ozel')}</span>}
    </div>
    <p className={'imp-say ' + (preset === 'dengeli' ? 'even' : 'moved')} aria-live="polite">
      {p.custom ? t('ys.wi.customSay') : summary(p.levels, p.changed)}</p>
    {GROUPS.map(g => {
      const share = groupShare(w, g);
      const isOpen = open.includes(g.key);
      return <div key={g.key} className="imp-g">
        <button className="imp-gh" aria-expanded={isOpen} onClick={() => flip(g.key)}>
          <i className="gdot" style={{ background: g.color }} aria-hidden="true" />
          <span className="gt"><b>{t('imp.g.' + g.key)}</b><span className="gq">{t('imp.q.' + g.key)}</span></span>
          <b className="gp">{pct(share)}</b><span className="gc" aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
        </button>
        <div className="imp-gbar" aria-hidden="true"><i style={{ width: `${share * 100}%`, background: g.color }} /></div>
        {isOpen ? g.crit.map(k => {
          const lv = p.levels[k] ?? 'orta';
          const v = p.here?.(k);
          const line = p.custom ? null : critChange(k, p.levels);
          return <div key={k} className="imp-c">
            <div className="headrow"><span className="cn">{t('crit.' + k)}</span>
              <span className={'lvp ' + lv}>{t('ys.lv.' + lv)}</span><b className="pct">{pct(w[CRITERIA.indexOf(k as any)])}</b></div>
            <div className="slwrap">
              {lv !== 'orta' && <i className="startmark" title={t('imp.start')} aria-hidden="true" />}
              <input type="range" className="lv" min={0} max={LEVELS.length - 1} step={1} value={LEVELS.indexOf(lv)}
                aria-label={t('crit.' + k)} aria-valuetext={`${t('crit.' + k)}: ${t('ys.lv.' + lv)}`}
                onChange={e => p.onLevel(k, LEVELS[+e.target.value])} />
            </div>
            {v != null && <div className="here"><span>{t('imp.here')}</span><span className="hbar" aria-hidden="true"><i style={{ width: `${Math.round(v * 100)}%` }} /></span>
              <span>{valueWord(k, v)}</span></div>}
            {line && <p className={'chg ' + lv}><span aria-hidden="true">{lv === 'cok' ? '▲' : '▼'} </span>{line}</p>}
          </div>;
        }) : <p className="imp-fold">{g.crit.map((k, n) => <span key={k}>{n ? ' · ' : ''}{t('crit.' + k)} <b>{t('ys.lv.' + (p.levels[k] ?? 'orta'))}</b></span>)}</p>}
      </div>;
    })}
    {!p.here && <p className="hint">{t('imp.pickCell')}</p>}
  </div>;
}

/** "Puan nereden geldi?" on Gerekçe kartı in the same three groups: group points with a bar; a group opens to its criteria. */
export function GroupedParts(p: { parts: Record<string, number>; color: Record<string, string>; lines?: Record<string, string | null> }) {
  const [open, setOpen] = useState<string[]>([]);
  // the sentence under a criterion (where its value comes from) opens on a click, closed at first
  const [openC, setOpenC] = useState<string[]>([]);
  const flipC = (k: string) => setOpenC(o => (o.includes(k) ? o.filter(x => x !== k) : [...o, k]));
  const flip = (g: string) => setOpen(o => (o.includes(g) ? o.filter(x => x !== g) : [...o, g]));
  const total = Object.values(p.parts).reduce((a, b) => a + b, 0) || 1;
  return <div className="imp parts-g">
    {GROUPS.map(g => {
      const pts = g.crit.reduce((a, k) => a + (p.parts[k] ?? 0), 0);
      const isOpen = open.includes(g.key);
      return <div key={g.key} className="imp-g">
        <button className="imp-gh" aria-expanded={isOpen} onClick={() => flip(g.key)}>
          <i className="gdot" style={{ background: g.color }} aria-hidden="true" />
          <span className="gt"><b>{t('imp.g.' + g.key)}</b><span className="gq">{t('imp.q.' + g.key)}</span></span>
          <b className="gp">{pts} <span className="hint">puan</span></b><span className="gc" aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
        </button>
        <div className="imp-gbar" aria-hidden="true"><i style={{ width: `${(pts / total) * 100}%`, background: g.color }} /></div>
        {isOpen && g.crit.map(k => <div key={k} className="imp-c row-pts">
          {p.lines?.[k] ? <button type="button" className="cn link" aria-expanded={openC.includes(k)} onClick={() => flipC(k)}>{t('crit.' + k)} <span aria-hidden="true">{openC.includes(k) ? '▾' : '▸'}</span></button>
            : <span className="cn">{t('crit.' + k)}</span>}
          <span className="hbar wide" aria-hidden="true"><i style={{ width: `${Math.min(100, ((p.parts[k] ?? 0) / 30) * 100)}%`, background: p.color[k] }} /></span>
          <b className="pct">{p.parts[k] ?? 0}</b>
          {p.lines?.[k] && openC.includes(k) && <p className="hint partline" style={{ flexBasis: '100%' }}>{p.lines[k]}</p>}</div>)}
      </div>;
    })}
  </div>;
}
