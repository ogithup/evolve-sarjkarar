import { ReactNode } from 'react';
import { t } from '../i18n';
import { cellAreaLabel } from '../lib/criteria';
import { usePanel } from '../lib/panels';
import { SES_RAMP } from '../lib/ses';
import { KGM_CLASS_COLORS, LAND_COLORS, LAYER_COLORS, MASK_COLORS, NEIGH_COLOR } from '../map/MapView';
import { useApp } from '../store/app';

/** Map overlays in the legend's "Diğer işaretler" part, grouped; drawn as a line, an area or a dot. */
const GROUPS: [string, string[]][] = [
  ['roads', ['kgm_lines', 'lanes', 'kgm']],
  ['land', ['landuse']],
  ['energy', ['stations', 'substations', 'power', 'osm_only_chargers', 'ocm']],
  ['other', ['poi', 'bus', 'metro', 'neighbourhoods', 'land_prices', 'ses']],
];
const LINES = new Set(['power', 'lanes', 'neighbourhoods']);

function Ends(p: { k: string }) {
  const [lo, hi] = t('vk.ends.' + p.k).split('|');
  return <div className="vk-ends"><b>{lo}</b><b>{hi}</b></div>;
}

/** One key of an overlay layer. */
function Key(p: { l: string }) {
  const mahSrc = useApp(s => s.mahSrc);
  const l = p.l;
  if (l === 'kgm_lines') return <span className="wide"><i className="ln" style={{ width: 40, background: `linear-gradient(90deg, ${KGM_CLASS_COLORS.slice(1).join(',')})` }} />{t('vk.kgmLine')}</span>;
  if (l === 'landuse') return <>{[1, 2, 3].map(k => <span key={k}><i style={{ background: LAND_COLORS[k] }} />{t('legend.land.' + k)}</span>)}</>;
  if (l === 'stations') return <>{(['dc', 'ac', 'private'] as const).map(k => <span key={k}><i className="d" style={{ background: LAYER_COLORS[k] }} />{t('legend.' + k)}</span>)}</>;
  if (l === 'ses') return <span className="wide"><i className="ln" style={{ width: 40, height: 8, background: `linear-gradient(90deg, ${SES_RAMP.join(',')})` }} />{t('legend.ses')}</span>;
  const c = l === 'neighbourhoods' ? NEIGH_COLOR[mahSrc] : LAYER_COLORS[l];
  return <span className={l === 'osm_only_chargers' ? 'wide' : ''}><i className={LINES.has(l) ? 'ln' : 'd'} style={{ background: c }} />{t('layers.' + l)}</span>;
}

/** Fold-out row of the legend; open or closed is remembered like the panels. */
export function Fold(p: { id: string; title: string; note: string; count: string; chips: ReactNode; children: ReactNode }) {
  const [open, flip] = usePanel('veri.lg.' + p.id);
  return <div className="vk-fold">
    <button type="button" className="vk-acc" aria-expanded={open} onClick={flip}>
      <span className="ar" aria-hidden="true">{open ? '▾' : '▸'}</span>{open ? <b>{p.title}</b> : p.title}
      {!open && <span className="chips" aria-hidden="true">{p.chips}</span>}<span className="cnt">{open ? p.note : p.count}</span>
    </button>
    {open && <div className="vk-open">{p.children}</div>}
  </div>;
}

/** "Diğer işaretler": every overlay that is on, grouped (roads and traffic, land use, electricity and stations, other). */
export function OtherFold(p: { id: string; layers: string[]; skip?: string[] }) {
  const others = GROUPS.map(([g, ls]) => [g, ls.filter(l => p.layers.includes(l) && !(p.skip || []).includes(l))] as [string, string[]]).filter(([, ls]) => ls.length);
  const n = others.reduce((a, [, ls]) => a + ls.length, 0);
  if (!n) return null;
  return <Fold id={p.id} title={t('vk.other')} note={t('vk.otherNote')} count={t('vk.otherN', { n })}
    chips={others.flatMap(([, ls]) => ls).slice(0, 6).map(l => <i key={l} className="d" style={{ background: l === 'stations' ? LAYER_COLORS.dc : LAYER_COLORS[l] }} />)}>
    {others.map(([g, ls]) => <div key={g} className="vk-grp-wrap"><div className="vk-grp">{t('vk.grp.' + g)}</div>{ls.map(l => <Key key={l} l={l} />)}</div>)}
  </Fold>;
}

/** Legend of the data screen: the top half explains only the chosen layer (what it measures, the colour bar, one sentence);
 *  eliminated areas and every other overlay wait in two fold-out rows below. */
export default function VeriLegend(p: { k: string; label: string; source?: string; color?: string; ramp?: string[]; approx?: boolean;
  cells?: number; masks: boolean; layers: string[]; sesOn: boolean; children?: ReactNode }) {
  const cellM = useApp(s => s.cellM);
  const nOther = GROUPS.flatMap(([, ls]) => ls).filter(l => p.layers.includes(l) && !(l === 'ses' && p.sesOn)).length;
  return <div className="vk-lg">
    {p.k ? <>
      <div className="vk-lh"><i className="sw" style={{ background: p.color || (p.ramp || [])[4] }} /><b>{p.label}</b>{p.source && <span className="src" title={p.source}>{p.source}</span>}</div>
      <div className="vk-what">{t('vk.what.' + p.k)}</div>
      <div className="vk-ramp" style={{ background: `linear-gradient(90deg, ${(p.ramp || []).join(',')})` }} />
      <Ends k={p.k} />
      <div className="vk-read">{t('vk.read.' + p.k)}</div>
      {p.approx && <div className="vk-approxl">{t('vk.approx.' + p.k)}</div>}
    </> : p.sesOn ? <>
      <div className="vk-lh"><i className="sw" style={{ background: LAYER_COLORS.ses }} /><b>{t('veri.socio')}</b><span className="src">TÜİK SES 2023</span></div>
      <div className="vk-what">{t('vk.sesWhat')}</div>
      <div className="vk-ramp" style={{ background: `linear-gradient(90deg, ${SES_RAMP.join(',')})` }} />
      <Ends k="ses" />
      <div className="vk-read">{t('vk.sesRead')}</div>
    </> : <div className="vk-what">{t('vk.pick')}</div>}
    {(p.masks || nOther > 0) && <div className="vk-sec">
      {p.masks && <Fold id="masks" title={t('vk.masks')} note={t('vk.masksNote')} count={t('vk.masksN', { n: 6 })}
        chips={[1, 2, 3, 4, 5, 6].map(k => <i key={k} style={{ background: MASK_COLORS[k] }} />)}>
        {[1, 2, 3, 4, 5, 6].map(k => <span key={k}><i style={{ background: MASK_COLORS[k] }} />{t('mask.' + k)}</span>)}
      </Fold>}
      <OtherFold id="other" layers={p.layers} skip={p.sesOn ? ['ses'] : []} />
    </div>}
    {p.k && <div className="vk-meta">{cellAreaLabel(cellM)}{p.cells ? ' · ' + t('veri.cellsN', { n: p.cells.toLocaleString('tr-TR') }) : ''}</div>}
    {p.children}
  </div>;
}
