import maplibregl, { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { t } from '../i18n';
import { hoverHtml, popupHtml } from '../lib/popup';
import { areaM2, fmtArea, fmtDistance, lengthM } from '../lib/geo';
import { donutHtml, stationCardHtml } from '../lib/station';
import { usePanel } from '../lib/panels';
import { SES_BREAKS, SES_RAMP } from '../lib/ses';
import { useApp } from '../store/app';

// ONB-11 basemaps: street / satellite / buildings. ONB-12 per-layer colours + legend.
// ONB-13 clustering of stations. ONB-14 scale bar and distance measurement.
const STREET = 'https://tiles.openfreemap.org/styles/liberty';
const SAT = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const BLANK: any = { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#eef1f4' } }] };

export const LAYER_COLORS: Record<string, string> = {
  dc: '#E4600F', ac: '#27907B', private: '#8a8f99', substations: '#F2B33D', poi: '#0A4A48', bus: '#6A4C93', metro: '#D62828',
  power: '#8A5A00', kgm: '#7a1f3d', masks: '#9aa3ad', neighbourhoods: '#14213d', ocm: '#c0660f',
  kgm_lines: '#a72b44', landuse: '#B07A00', lanes: '#455A64', osm_only_chargers: '#7B1FA2', ses: '#6A4C93', land_prices: '#8A4B14',
};
// colours of the demo: land use 1 residential, 2 industrial, 3 commercial; KGM traffic classes 1 (lowest) to 6
export const LAND_COLORS = ['', '#B07A00', '#455A64', '#C2334D'];
export const KGM_CLASS_COLORS = ['', '#e6909b', '#d76c7c', '#c2495e', '#a72b44', '#851630', '#5e0a1f'];
export const SCORE_RAMP = ['#EDF3EF', '#CDE6DA', '#9AD1BC', '#5DB59E', '#27907B', '#0F6A60', '#0A4A48'];
// the two neighbourhood sources get two colours, so that switching the source shows at a glance
export const NEIGH_COLOR: Record<string, string> = { seffaf: '#0E7C6B', osm: '#6B2C91' };
export const EXTRA_LAYERS = ['substations', 'poi', 'bus', 'metro', 'kgm', 'kgm_lines', 'power', 'landuse', 'lanes', 'osm_only_chargers', 'ocm', 'neighbourhoods', 'masks', 'ses', 'land_prices'];
export const MASK_COLORS: Record<number, string> = { 1: '#7fb3e0', 2: '#8cc58c', 3: '#c9a27a', 4: '#e07a7a', 5: '#a08cc8', 6: '#e0b07a' };

export const LAYER_TOPICS = [
  { key: 'stations', layers: ['substations', 'osm_only_chargers', 'ocm'] },
  { key: 'access', layers: ['kgm', 'kgm_lines', 'lanes', 'bus', 'metro'] },
  { key: 'land', layers: ['poi', 'landuse', 'power', 'neighbourhoods', 'masks'] },
  { key: 'socio', layers: ['ses', 'land_prices'] },
];
export type GridShape = { nx: number; ny: number; corners: Float64Array; inside: Uint8Array; mask: Uint8Array };
export type Pin = { lonlat: [number, number]; label?: string; kind: 'pick' | 'lock' | 'ban' | 'later' | 'ghost' | 'sel' | 'dim' | 'cur' | 'good' | 'mid' | 'low' | 'this' | 'sug' | 'pb1' | 'pb2' | 'pb3' | 'pb4' | 'pb5'; big?: boolean; sub?: string;
  warn?: { level: 'r' | 'o'; text: string; tip: string; corner?: 'ne' | 'nw' | 'se' | 'sw'; name?: string };   // warning mark on the pin's corner (draft 24 Dec)
  ok?: string };   // green tick on the opposite top corner: the user's own kare is suitable (Gerekçe kartı); the text is its name for screen readers

type Props = {
  label?: string;                   // name of the map canvas; needed when a screen has two maps
  bbox?: [number, number, number, number];
  grid?: GridShape | null;
  values?: Float32Array | null;     // 0..100 (score) or 0..1 when valueMax = 1; < 0 = no value
  valueMax?: number;
  ramp?: string[];
  showMask?: boolean;               // colour the eliminated cells (default: yes)
  gridLines?: boolean;              // thin outline of every cell (district screen)
  frame?: [number, number, number, number] | null;   // outline of the work window
  pins?: Pin[];
  boundary?: any;
  layers?: string[];                // overlay layers from /layers/{name}
  onCell?: (i: number) => void;
  onPin?: (n: number) => void;      // a pin was clicked (its index in pins); the cell under it is then not picked
  onClick?: (lonlat: [number, number]) => void;
  height?: number | string;
  selected?: number | null;
  cellLabel?: (i: number) => string;                  // read-out under the pointer (also for screen readers)
  cellPopup?: (i: number) => string | null;           // card that opens on the clicked cell
  popupClass?: string;                                // extra class on that card (Veri: its own layout and close button)
  badges?: { lonlat: [number, number]; n: string; rate: string; kind: 'good' | 'mid' | 'low' }[];   // Güven: ring + %rate
  tags?: { lonlat: [number, number]; text: string }[];   // short labels on the map (radius, chosen cell)
  // field reports (#128): a clickable mark with its label; a click calls onMark and does not pick the cell under it
  marks?: { id: number; lonlat: [number, number]; kind: string; icon: string; label: string; pulse?: boolean }[];
  onMark?: (id: number) => void;
  stationRival?: boolean;          // station card offers Say / Göz ardı et (Veri screen only, #84)
  onAct?: (act: string, i: number) => void;           // buttons with data-act inside the card
  rings?: { lonlat: [number, number]; km: number }[]; // d_min rings
  spot?: { lonlat: [number, number]; km: number }[];  // spot light: the map is darkened except these circles (suggestions stand out)
  lines?: [[number, number], [number, number]][];      // thin links, e.g. chosen cell -> each suggestion
  circles?: { lonlat: [number, number]; km: number }[]; // search radius (blue dashed)
  busy?: boolean;                                      // loading veil
  panel?: boolean;                                     // layer list and "?" help (default yes)
  cardKey?: string | number;                           // changes when the card's content has new data: the open card is redrawn
  focus?: { i: number; k: number };                    // centre on a cell and open its card (list buttons)
  draft?: [number, number][];                          // region being drawn (otherwise the saved region is shown)
  shapes?: any;                                        // extra polygons, e.g. candidate parking sites
  // full-page map (data screen): basemap card and a vertical tool rail instead of the button row
  floating?: { screen: string; masks?: boolean; setMasks?: (v: boolean) => void; extra?: ReactNode; side?: ReactNode; hideCards?: boolean };
  controls?: boolean;                                  // the button row (default yes); off on the small district map
  pad?: { top: number; bottom: number; left: number; right: number };   // room kept free for floating panels
  buildingsOn?: boolean;                               // OSM buildings at start (default yes); off on Veri, Yer seç, Gerekçe kartı
  goTo?: { lonlat: [number, number]; zoom: number; key: string | number };  // move and zoom here whenever key changes (Gerekçe kartı)
  // a place a sentence names (24 Dec): a line from the measured point to it, a labelled mark, the distance; both ends in view
  place?: { from: [number, number]; to: [number, number]; label: string; dist: string; key: string | number } | null;
};

const PIN_COLORS: Record<string, string> = { pick: '#C0660F', lock: '#2456C8', ban: '#B3261E', later: '#2456C8', ghost: '#5b6475', sel: '#14213d', dim: '#9aa3ad', cur: '#C0660F',
  good: '#1B873F', mid: '#C2570C', low: '#B3261E', this: '#E89B0C', sug: '#1F3A8A',
  pb1: '#1B873F', pb2: '#7CB342', pb3: '#E89B0C', pb4: '#C2410C', pb5: '#9aa3ad' };   // money panel: payback classes   // Güven labels; Gerekçe: this card / other suggestions

function gridGeoJSON(g: GridShape, values: Float32Array | null | undefined, vmax: number, showMask = true) {
  const feats: any[] = [];
  const W = g.nx + 1;
  const c = (ix: number, iy: number) => [g.corners[2 * (iy * W + ix)], g.corners[2 * (iy * W + ix) + 1]];
  for (let iy = 0; iy < g.ny; iy++) for (let ix = 0; ix < g.nx; ix++) {
    const i = iy * g.nx + ix;
    if (!g.inside[i]) continue;
    const raw = values ? values[i] : -1;
    const v = Number.isFinite(raw) ? raw : -1;      // NaN would reach MapLibre as null ("expected number")
    const q = v < 0 ? -1 : v / (vmax || 1);
    const nv = Number.isFinite(q) ? q : -1;
    feats.push({ type: 'Feature', id: i, properties: { i, v: nv, m: showMask ? (g.mask[i] || 0) : 0 },
      geometry: { type: 'Polygon', coordinates: [[c(ix, iy), c(ix + 1, iy), c(ix + 1, iy + 1), c(ix, iy + 1), c(ix, iy)]] } });
  }
  return { type: 'FeatureCollection', features: feats };
}

function rampExpr(ramp: string[]): any {
  return ['case', ['>', ['get', 'm'], 0], ['match', ['get', 'm'], 1, MASK_COLORS[1], 2, MASK_COLORS[2], 3, MASK_COLORS[3], 4, MASK_COLORS[4], 5, MASK_COLORS[5], MASK_COLORS[6]],
    ['<', ['get', 'v'], 0], 'rgba(0,0,0,0)',
    ['interpolate', ['linear'], ['get', 'v'], ...ramp.flatMap((c, q) => [q / (ramp.length - 1), c])]];
}

function frameGeoJSON(b?: [number, number, number, number] | null) {
  if (!b) return { type: 'FeatureCollection', features: [] };
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]] } };
}

/** Spot light: one dark polygon over the whole world with a hole for every circle.
 *  The circles are the suggestions' half-spacing rings, so they never overlap (holes must not). */
function spotGeoJSON(spots?: { lonlat: [number, number]; km: number }[]) {
  if (!spots?.length) return { type: 'FeatureCollection', features: [] };
  // suggestions 300 m apart have 150 m rings that touch; touching holes break the fill, so each hole is a little smaller
  const holes = ringGeoJSON(spots.map(q => ({ ...q, km: q.km * 0.94 }))).features.map(f => (f.geometry.coordinates[0] as number[][]).slice().reverse());
  // a box ~30 km around the suggestions, not the whole world: a world-sized polygon is cut into tiles badly at street zoom
  const xs = spots.map(q => q.lonlat[0]), ys = spots.map(q => q.lonlat[1]);
  const w = Math.min(...xs) - 0.4, e = Math.max(...xs) + 0.4, s = Math.min(...ys) - 0.3, n = Math.max(...ys) + 0.3;
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]], ...holes] } };
}

function ringGeoJSON(rings?: { lonlat: [number, number]; km: number }[]) {
  return { type: 'FeatureCollection', features: (rings || []).map(r => {
    const dLat = r.km / 111.32, dLon = r.km / (111.32 * Math.cos(r.lonlat[1] * Math.PI / 180));
    const ring = Array.from({ length: 49 }, (_, q) => [r.lonlat[0] + dLon * Math.cos(q * Math.PI / 24), r.lonlat[1] + dLat * Math.sin(q * Math.PI / 24)]);
    return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
  }) };
}

/** Notices known only by their district have no point (geometry null): they are left off the map. */
const placed = (fc: any) => (fc?.features?.some((f: any) => !f.geometry) ? { ...fc, features: fc.features.filter((f: any) => f.geometry) } : fc);
const layerOf = (id: string) => id.replace(/^L-/, '').replace(/-(c|n)$/, '');

const Icon = (p: { d: string }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={p.d} /></svg>;

export default function MapView(p: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const [ready, setReady] = useState(false);
  const [base, setBase] = useState<'street' | 'satellite' | 'simple'>('street');
  const [buildings, setBuildings] = useState(p.buildingsOn ?? true);
  const [tool, setTool] = useState<'' | 'dist' | 'area'>('');
  const [full, setFull] = useState(false);
  const [stationsAt, setStationsAt] = useState(0);        // bumps when the station layer has arrived
  const [mpts, setMpts] = useState<[number, number][]>([]);
  const [hov, setHov] = useState('');
  const [panel, setPanel] = useState<'' | 'lay' | 'help'>('');
  const [counts, setCounts] = useState<Record<string, number>>({});
  const mahSrc = useApp(s => s.mahSrc);
  const lay = useApp(s => s.lay);
  const setApp = useApp(s => s.set);
  const lastSrc = useRef(mahSrc);
  const fetched = useRef<Record<string, string>>({});     // bbox each overlay layer was last asked for
  const area = useApp(s => s.area);
  const stKinds = useApp(s => s.stKinds);
  const stTop = useApp(s => s.stTop);
  const ignored = useApp(s => s.ignored);
  const stations = useRef<any>(null);                      // station features as fetched, before the AC/DC filter
  const donuts = useRef(new Map<string, maplibregl.Marker>());     // keyed by place and content
  const baseIds = useRef<{ id: string; type: string; layer: string }[]>([]);
  const cb = useRef(p);
  cb.current = p;
  const measureRef = useRef(false);
  measureRef.current = tool !== '';
  const interactive = useRef(new Set<string>());
  const popup = useRef<maplibregl.Popup | null>(null);
  const tip = useRef<maplibregl.Popup | null>(null);
  const hovCell = useRef(-2);
  const showPanel = p.panel !== false;
  const [rightOff, flipRight] = usePanel((p.floating?.screen || '') + '.right');
  const want = Array.from(new Set([...(p.layers || []), ...(showPanel ? lay : [])]));

  const closePopup = () => { popup.current?.remove(); popup.current = null; };
  const cellCenter = (i: number): [number, number] | null => {
    const g = cb.current.grid; if (!g) return null;
    const W = g.nx + 1, ix = i % g.nx, iy = Math.floor(i / g.nx);
    const a = [g.corners[2 * (iy * W + ix)], g.corners[2 * (iy * W + ix) + 1]], b = [g.corners[2 * ((iy + 1) * W + ix + 1)], g.corners[2 * ((iy + 1) * W + ix + 1) + 1]];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  const openCard = (i: number) => {
    const m = map.current, html = cb.current.cellPopup?.(i), c = cellCenter(i);
    closePopup();
    if (!m || !html || !c) return;
    const pp = new maplibregl.Popup({ maxWidth: '300px', className: 'cellcard' + (cb.current.popupClass ? ' ' + cb.current.popupClass : '') }).setLngLat(c).setHTML(html).addTo(m);
    pp.getElement().addEventListener('click', e => {
      const b = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (b) { cb.current.onAct?.(b.dataset.act!, i); closePopup(); }
    });
    pp.on('close', () => { if (popup.current === pp) popup.current = null; });
    popup.current = pp;
  };
  const pickCell = (i: number) => { cb.current.onCell?.(i); openCard(i); };

  useEffect(() => {
    let m: MlMap | null = null;
    let dead = false;
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 3500);
    // fetch the basemap style first; without internet (or if blocked) fall back to a plain background
    fetch(STREET, { signal: ctl.signal }).then(r => (r.ok ? r.json() : Promise.reject())).catch(() => BLANK).then((style) => {
      clearTimeout(to);
      if (dead) return;
      m = new maplibregl.Map({ container: el.current!, style, bounds: p.bbox as any, attributionControl: false, locale: { 'Map.Title': p.label ?? 'Harita' }, fitBoundsOptions: { padding: p.pad ?? 20 } });
      map.current = m;
      if (!p.floating) m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
      m.addControl(new maplibregl.ScaleControl({ unit: 'metric', maxWidth: 140 }), 'bottom-left');
      const attr = (txt: string) => m!.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: txt }), 'bottom-right');
      // the attribution starts folded: opened, it covers a small map (it unfolds with its button)
      const fold = () => { const a = el.current?.querySelector('.maplibregl-ctrl-attrib'); a?.classList.remove('maplibregl-compact-show'); a?.removeAttribute('open'); };
      api('/licences').then(l => { attr(l.short); fold(); }).catch(() => { attr('© OpenStreetMap katkıcıları'); fold(); });
      m.once('idle', fold);
      m.on('style.load', () => {
        baseIds.current = (m!.getStyle().layers || []).map((l: any) => ({ id: l.id, type: l.type, layer: l['source-layer'] || '' }));
        addOwn(m!); setReady(true);
      });
      m.on('render', () => syncDonuts(m!));
      m.on('idle', () => syncDonuts(m!));     // new station data may finish after the last frame
      m.on('click', (e) => {
        const ll: [number, number] = [e.lngLat.lng, e.lngLat.lat];
        if (measureRef.current) { setMpts(a => [...a, ll]); return; }
        const box: [[number, number], [number, number]] = [[e.point.x - 7, e.point.y - 7], [e.point.x + 7, e.point.y + 7]];
        const ids = Array.from(interactive.current).filter(id => m!.getLayer(id));
        const hit = ids.length ? m!.queryRenderedFeatures(box, { layers: ids }) : [];
        const top = hit[0];
        if (top) {
          closePopup();
          if (top.layer.id.endsWith('-c')) {      // a cluster: zoom in until it falls apart
            const src = m!.getSource(top.layer.source as string) as GeoJSONSource;
            src.getClusterExpansionZoom(top.properties!.cluster_id).then(z => m!.easeTo({ center: (top.geometry as any).coordinates, zoom: z + 0.3 }));
            return;
          }
          const name = layerOf(top.layer.id);
          if (name === 'stations') { stationCard(m!, e.lngLat, top.properties!); return; }
          popup.current = new maplibregl.Popup({ maxWidth: '300px' }).setLngLat(e.lngLat).setHTML(popupHtml(name, top.properties!)).addTo(m!);
          return;
        }
        if (cb.current.onPin && m!.getLayer('pins')) {
          const pf = m!.queryRenderedFeatures(box, { layers: ['pins'] });
          if (pf.length && pf[0].properties!.n >= 0) { closePopup(); cb.current.onPin(pf[0].properties!.n as number); return; }
        }
        const f = m!.getLayer('grid-fill') ? m!.queryRenderedFeatures(e.point, { layers: ['grid-fill'] }) : [];
        if (f.length && cb.current.onCell) pickCell(f[0].properties!.i as number);
        else if (f.length && cb.current.cellPopup) openCard(f[0].properties!.i as number);
        else closePopup();
        cb.current.onClick?.(ll);
      });
      m.on('mousemove', (e) => {
        if (measureRef.current) return;
        const box: [[number, number], [number, number]] = [[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]];
        const ids = Array.from(interactive.current).filter(id => m!.getLayer(id));
        const hit = ids.length ? m!.queryRenderedFeatures(box, { layers: ids }) : [];
        m!.getCanvas().style.cursor = hit.length ? 'pointer' : '';
        if (hit.length) {
          const f = hit[0];
          if (f.layer.id.endsWith('-c')) { tip.current?.remove(); tip.current = null; setHov(''); return; }
          const html = hoverHtml(layerOf(f.layer.id), f.properties!);
          if (!tip.current) tip.current = new maplibregl.Popup({ closeButton: false, closeOnClick: false, className: 'hovtip', offset: 10, maxWidth: '240px' });
          tip.current.setLngLat((f.geometry as any).coordinates || e.lngLat).setHTML(html).addTo(m!);
          return;
        }
        tip.current?.remove(); tip.current = null;
        const g = m!.getLayer('grid-fill') ? m!.queryRenderedFeatures(e.point, { layers: ['grid-fill'] }) : [];
        const i = g.length ? (g[0].properties!.i as number) : -1;
        if (i !== hovCell.current) { hovCell.current = i; setHov(i >= 0 && cb.current.cellLabel ? cb.current.cellLabel(i) : ''); }
      });
      m.on('mouseout', () => { tip.current?.remove(); tip.current = null; hovCell.current = -2; setHov(''); });
    });
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { closePopup(); setPanel(''); setFull(false); } };
    document.addEventListener('keydown', esc);
    return () => { dead = true; clearTimeout(to); document.removeEventListener('keydown', esc); donuts.current.clear(); m?.remove(); };
  }, []);

  function stationCard(m: MlMap, at: maplibregl.LngLatLike, props: Record<string, any>) {
    const id = Number(props.seq);
    const pp = new maplibregl.Popup({ maxWidth: '360px', className: 'stcard' }).setLngLat(at)
      .setHTML(stationCardHtml(props, useApp.getState().ignored.includes(id), !!cb.current.stationRival)).addTo(m);
    popup.current = pp;
    pp.getElement().addEventListener('click', async e => {
      const act = (e.target as HTMLElement).closest('[data-act]')?.getAttribute('data-act');
      if (!act || !cb.current.stationRival) return;
      const st = useApp.getState();
      if (act === 'show') {                       // "do not count" first asks for the reason
        const box = pp.getElement().querySelector<HTMLElement>('.reasonbox');
        if (box) { box.hidden = false; box.querySelector('input')?.focus(); }
        return;
      }
      if (act === 'count' && !st.ignored.includes(id)) return;
      if (act !== 'ignore' && act !== 'count') return;
      const reason = pp.getElement().querySelector<HTMLInputElement>('.reason')?.value.trim() || '';
      try {
        if (act === 'ignore') {
          if (!reason) { st.say(t('map.needReason')); return; }
          await api(`/stations/${id}/ignore`, { body: { reason } });
          st.set({ ignored: [...useApp.getState().ignored.filter(x => x !== id), id] });
          st.say(t('map.ignored'));
        } else {
          await api(`/stations/${id}/ignore`, { method: 'DELETE' });
          st.set({ ignored: useApp.getState().ignored.filter(x => x !== id) });
          st.say(t('map.counted'));
        }
        pp.remove();
      } catch (x) { st.say(String((x as Error).message || x)); }
    });
  }

  // clusters of stations are drawn as HTML rings so that the DC / AC share is visible (ONB-13)
  function syncDonuts(m: MlMap) {
    const src = m.getSource('L-stations');
    const shown = src && m.getLayer('L-stations') && m.getLayoutProperty('L-stations', 'visibility') !== 'none';
    if (!shown) { donuts.current.forEach(k => k.remove()); donuts.current.clear(); return; }
    if (!m.isSourceLoaded('L-stations')) return;
    const seen = new Set<string>();
    for (const f of m.querySourceFeatures('L-stations', { filter: ['has', 'point_count'] })) {
      const q: any = f.properties, cid = q.cluster_id as number, at = (f.geometry as any).coordinates as [number, number];
      const key = [cid, q.point_count, q.dc, q.ac, at].join();   // cluster ids repeat after new data
      if (seen.has(key)) continue;
      seen.add(key);
      if (donuts.current.has(key)) continue;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'donutbtn';
      b.setAttribute('aria-label', t('map.cluster', { n: q.point_count, dc: q.dc, ac: q.ac }));
      b.innerHTML = donutHtml(q.point_count, q.dc, q.ac);
      b.addEventListener('click', ev => {
        ev.stopPropagation();
        (m.getSource('L-stations') as GeoJSONSource).getClusterExpansionZoom(cid).then(z => m.easeTo({ center: at, zoom: z + 0.3 }));
      });
      donuts.current.set(key, new maplibregl.Marker({ element: b }).setLngLat(at).addTo(m));
    }
    donuts.current.forEach((k, key) => { if (!seen.has(key)) { k.remove(); donuts.current.delete(key); } });
  }

  const filtered = () => ({ type: 'FeatureCollection', features: (stations.current?.features || [])
    .filter((f: any) => useApp.getState().stKinds.includes(f.properties.kind))
    .map((f: any) => ({ ...f, properties: { ...f.properties, ig: useApp.getState().ignored.includes(f.properties.seq) } })) }) as any;

  function addOwn(m: MlMap) {
    const firstSymbol = m.getStyle().layers?.find(l => l.type === 'symbol')?.id;
    if (!m.getSource('sat')) m.addSource('sat', { type: 'raster', tiles: [SAT], tileSize: 256, maxzoom: 19, attribution: 'Esri, Maxar, Earthstar Geographics' });
    if (!m.getLayer('sat')) m.addLayer({ id: 'sat', type: 'raster', source: 'sat', layout: { visibility: 'none' } }, firstSymbol);
    const empty: any = { type: 'FeatureCollection', features: [] };
    if (!m.getSource('spot')) m.addSource('spot', { type: 'geojson', data: empty, tolerance: 0.1, buffer: 256 });
    for (const id of ['grid', 'boundary', 'window', 'pins', 'measure', 'rings', 'area', 'shapes', 'links', 'circles', 'place']) if (!m.getSource(id)) m.addSource(id, { type: 'geojson', data: empty });
    if (!m.getLayer('grid-fill')) {
      m.addLayer({ id: 'grid-fill', type: 'fill', source: 'grid', paint: {
        'fill-color': rampExpr(cb.current.ramp || SCORE_RAMP),
        'fill-opacity': ['case', ['>', ['get', 'm'], 0], 0.45, 0.72] } }, firstSymbol);
      m.addLayer({ id: 'grid-line', type: 'line', source: 'grid', layout: { visibility: 'none' }, paint: { 'line-color': '#5b6475', 'line-width': 0.5, 'line-opacity': 0.45 } }, firstSymbol);
      m.addLayer({ id: 'grid-sel', type: 'line', source: 'grid', filter: ['==', ['get', 'i'], -9], paint: { 'line-color': '#14213d', 'line-width': 2.5 } });
      m.addLayer({ id: 'boundary', type: 'line', source: 'boundary', paint: { 'line-color': '#14213d', 'line-width': 2, 'line-dasharray': [3, 2] } });
      m.addLayer({ id: 'window', type: 'line', source: 'window', paint: { 'line-color': '#C0660F', 'line-width': 3 } });
      // everything drawn before this (basemap, cells, overlay layers such as stations) is dimmed by the spot light;
      // overlay layers are inserted under it, the suggestion rings, links and pins stay above
      m.addLayer({ id: 'spot', type: 'fill', source: 'spot', paint: { 'fill-color': '#0B1220', 'fill-opacity': 0.55, 'fill-antialias': false } });
      m.moveLayer('grid-sel');   // the chosen kare's outline stays bright over the spot light
      m.addLayer({ id: 'spot-edge', type: 'line', source: 'spot', paint: { 'line-color': '#fff', 'line-width': 1.5, 'line-opacity': 0.85, 'line-dasharray': [3, 2] } });
      m.addLayer({ id: 'rings', type: 'line', source: 'rings', paint: { 'line-color': '#C0660F', 'line-width': 1.5, 'line-dasharray': [2, 2], 'line-opacity': 0.8 } });
      m.addLayer({ id: 'circles', type: 'line', source: 'circles', paint: { 'line-color': '#2456C8', 'line-width': 2.5, 'line-dasharray': [3, 2] } });
      m.addLayer({ id: 'place-halo', type: 'line', source: 'place', paint: { 'line-color': '#fff', 'line-width': 6, 'line-opacity': 0.9 } });
      m.addLayer({ id: 'place-line', type: 'line', source: 'place', paint: { 'line-color': '#D9480F', 'line-width': 3, 'line-dasharray': [2, 1.2] } });
      m.addLayer({ id: 'links', type: 'line', source: 'links', paint: { 'line-color': '#1F3A8A', 'line-width': 1.2, 'line-opacity': 0.7 } });
      m.addLayer({ id: 'pins', type: 'circle', source: 'pins', paint: { 'circle-radius': ['get', 'r'], 'circle-opacity': ['get', 'o'], 'circle-stroke-opacity': ['get', 'o'], 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
      if (m.getStyle().glyphs) {
        m.addLayer({ id: 'pins-l', type: 'symbol', source: 'pins', layout: { 'text-field': ['get', 'label'], 'text-size': 11, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true },
          paint: { 'text-color': '#fff' } });
        // a second, darker label beside a pin (money panel: "10,2 y")
        m.addLayer({ id: 'pins-s', type: 'symbol', source: 'pins', layout: { 'text-field': ['get', 'sub'], 'text-size': 12, 'text-font': ['Noto Sans Bold'],
          'text-allow-overlap': true, 'text-anchor': 'left', 'text-offset': [1.1, 0] },
          paint: { 'text-color': ['get', 'c'], 'text-halo-color': '#fff', 'text-halo-width': 2 } });
      }
      m.addLayer({ id: 'area-fill', type: 'fill', source: 'area', paint: { 'fill-color': '#C0660F', 'fill-opacity': 0.08 } });
      m.addLayer({ id: 'area-line', type: 'line', source: 'area', paint: { 'line-color': '#C0660F', 'line-width': 2.5 } });
      m.addLayer({ id: 'shapes-fill', type: 'fill', source: 'shapes', paint: { 'fill-color': '#8A4B14', 'fill-opacity': 0.25, 'fill-outline-color': '#8A4B14' } });
      m.addLayer({ id: 'measure-fill', type: 'fill', source: 'measure', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#B3261E', 'fill-opacity': 0.12 } });
      m.addLayer({ id: 'measure', type: 'line', source: 'measure', paint: { 'line-color': '#B3261E', 'line-width': 2.5, 'line-dasharray': [2, 1] } });
    }
  }

  // basemap (street / satellite / plain) + buildings toggle
  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    if (m.getLayer('sat')) m.setLayoutProperty('sat', 'visibility', base === 'satellite' ? 'visible' : 'none');
    for (const l of baseIds.current) {
      if (!m.getLayer(l.id)) continue;
      const building = /building/.test(l.id);
      const plain = l.type === 'background' || ['water', 'waterway', 'transportation', 'transportation_name', 'place', 'boundary'].includes(l.layer);
      const on = building ? buildings : base !== 'simple' || plain;
      m.setLayoutProperty(l.id, 'visibility', on ? 'visible' : 'none');
    }
  }, [base, buildings, ready]);

  useEffect(() => {
    const t0 = setTimeout(() => map.current?.resize(), 50);
    document.body.style.overflow = full ? 'hidden' : '';
    return () => { clearTimeout(t0); document.body.style.overflow = ''; };
  }, [full]);

  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    const pts = p.draft ?? area;
    const geometry = pts.length > 2 ? { type: 'Polygon', coordinates: [[...pts, pts[0]]] } : { type: pts.length > 1 ? 'LineString' : 'MultiPoint', coordinates: pts };
    (m.getSource('area') as GeoJSONSource)?.setData({ type: 'Feature', properties: {}, geometry } as any);
  }, [ready, JSON.stringify(p.draft ?? area)]);

  useEffect(() => { (map.current?.getSource('shapes') as GeoJSONSource | undefined)?.setData(p.shapes || { type: 'FeatureCollection', features: [] }); }, [ready, p.shapes]);

  useEffect(() => {
    const m = map.current; if (!m || !ready || !m.getSource('L-stations')) return;
    donuts.current.forEach(k => k.remove()); donuts.current.clear();
    (m.getSource('L-stations') as GeoJSONSource).setData(filtered());
  }, [stKinds.join(','), ignored.join(','), stationsAt, ready]);

  useEffect(() => {
    const m = map.current; if (!m || !ready || !m.getLayer('L-stations')) return;
    m.moveLayer('L-stations', stTop ? undefined : 'grid-fill');
    el.current?.classList.toggle('stations-under', !stTop);
  }, [stTop, stationsAt, ready]);

  useEffect(() => { const m = map.current; if (m && ready && p.bbox) m.fitBounds(p.bbox as any, { padding: p.pad ?? 20, duration: 0 }); }, [ready, p.bbox?.join(',')]);
  const wentTo = useRef<string | number | null>(null);
  useEffect(() => {
    const m = map.current; if (!m || !ready || !p.goTo) return;
    const first = wentTo.current === null; wentTo.current = p.goTo.key;
    // the free area between the floating panels is the target, so the place is not hidden under them
    m.easeTo({ center: p.goTo.lonlat, zoom: p.goTo.zoom, padding: p.pad ?? 20, duration: first ? 0 : 700 });
  }, [ready, p.goTo?.key, p.bbox?.join(',')]);

  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    (m.getSource('grid') as GeoJSONSource)?.setData((p.grid ? gridGeoJSON(p.grid, p.values, p.valueMax ?? 100, p.showMask !== false) : { type: 'FeatureCollection', features: [] }) as any);
    if (m.getLayer('grid-fill')) m.setLayoutProperty('grid-fill', 'visibility', 'visible');
    if (m.getLayer('grid-line')) m.setLayoutProperty('grid-line', 'visibility', p.gridLines ? 'visible' : 'none');
  }, [ready, p.grid, p.values, p.valueMax, p.showMask, p.gridLines]);

  useEffect(() => { const m = map.current; if (m && ready && m.getLayer('grid-fill')) m.setPaintProperty('grid-fill', 'fill-color', rampExpr(p.ramp || SCORE_RAMP)); }, [ready, (p.ramp || []).join(',')]);

  useEffect(() => { (map.current?.getSource('window') as GeoJSONSource | undefined)?.setData(frameGeoJSON(p.frame) as any); }, [ready, p.frame?.join(',')]);

  useEffect(() => { (map.current?.getSource('rings') as GeoJSONSource | undefined)?.setData(ringGeoJSON(p.rings) as any); }, [ready, JSON.stringify(p.rings || [])]);

  useEffect(() => { (map.current?.getSource('spot') as GeoJSONSource | undefined)?.setData(spotGeoJSON(p.spot) as any); }, [ready, JSON.stringify(p.spot || [])]);

  useEffect(() => { (map.current?.getSource('circles') as GeoJSONSource | undefined)?.setData(ringGeoJSON(p.circles) as any); }, [ready, JSON.stringify(p.circles || [])]);

  useEffect(() => { (map.current?.getSource('links') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection',
    features: (p.lines || []).map(l => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: l } })) } as any); }, [ready, JSON.stringify(p.lines || [])]);

  useEffect(() => { const m = map.current; if (m && ready && m.getLayer('grid-sel')) m.setFilter('grid-sel', ['==', ['get', 'i'], p.selected ?? -9]); }, [ready, p.selected]);

  useEffect(() => { const m = map.current; if (!m || !ready) return; (m.getSource('boundary') as GeoJSONSource)?.setData(p.boundary || { type: 'FeatureCollection', features: [] }); }, [ready, p.boundary]);

  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    const el = (cls: string, parts: [string, string][]) => {
      const d = document.createElement('div'); d.className = cls;
      for (const [tag, text] of parts) { const c = document.createElement(tag); c.textContent = text; d.appendChild(c); }
      return d;
    };
    const made = [
      ...(p.tags || []).map(x => new maplibregl.Marker({ element: el('maptag', [['span', x.text]]), anchor: 'bottom', offset: [0, -8] }).setLngLat(x.lonlat).addTo(m)),
      ...(p.badges || []).map(x => new maplibregl.Marker({ element: el('rbadge ' + x.kind, [['b', x.n], ['em', x.rate]]), anchor: 'left', offset: [-13, 0] }).setLngLat(x.lonlat).addTo(m)),
    ];
    return () => made.forEach(k => k.remove());
  }, [ready, JSON.stringify(p.badges || []), JSON.stringify(p.tags || [])]);

  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    const made = (p.marks || []).map(x => {
      const b = document.createElement('button'), i = document.createElement('i'), s = document.createElement('span');
      b.type = 'button'; b.className = 'frpin ' + x.kind + (x.pulse ? ' pulse' : ''); i.textContent = x.icon; s.textContent = x.label; b.append(i, s);
      b.addEventListener('click', e => { e.stopPropagation(); cb.current.onMark?.(x.id); });
      return new maplibregl.Marker({ element: b, anchor: 'top', offset: [0, -14] }).setLngLat(x.lonlat).addTo(m);
    });
    return () => made.forEach(k => k.remove());
  }, [ready, JSON.stringify(p.marks || [])]);

  // a place a sentence names: line, marks and the view that holds both ends (24 Dec)
  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    const q = p.place;
    (m.getSource('place') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: q
      ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [q.from, q.to] } }] : [] } as any);
    if (!q) return;
    const mk = (cls: string, html: [string, string][]) => {
      const d = document.createElement('div'); d.className = cls;
      for (const [tag, text] of html) { const c = document.createElement(tag); c.textContent = text; d.appendChild(c); }
      return d;
    };
    const mid: [number, number] = [(q.from[0] + q.to[0]) / 2, (q.from[1] + q.to[1]) / 2];
    const made = [
      new maplibregl.Marker({ element: mk('placepin', [['i', '']]) }).setLngLat(q.to).addTo(m),
      new maplibregl.Marker({ element: mk('placetag', [['b', q.label]]), anchor: 'bottom', offset: [0, -14] }).setLngLat(q.to).addTo(m),
      new maplibregl.Marker({ element: mk('placedist', [['span', q.dist]]) }).setLngLat(mid).addTo(m),
    ];
    const w = Math.min(q.from[0], q.to[0]), e = Math.max(q.from[0], q.to[0]), s0 = Math.min(q.from[1], q.to[1]), n = Math.max(q.from[1], q.to[1]);
    // MapLibre adds the map's own padding (set by an earlier easeTo) to this one: ask only for what is still missing
    const pad = p.pad ?? { top: 20, bottom: 20, left: 20, right: 20 }, cur = m.getPadding();
    const side = (k: 'top' | 'bottom' | 'left' | 'right') => Math.max(0, pad[k] + 60 - (cur[k] || 0));
    m.fitBounds([[w, s0], [e, n]], { padding: { top: side('top'), bottom: side('bottom'), left: side('left'), right: side('right') }, maxZoom: 17, duration: 700 });
    return () => made.forEach(k => k.remove());
  }, [ready, p.place?.key]);

  // warning marks: one per pin, on the corner away from the nearest pin; pins that overlap on screen share one mark
  const warnKey = JSON.stringify((p.pins || []).map(q => [q.lonlat, q.warn, q.big]));
  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    const list = (p.pins || []).filter(q => q.warn);
    const OFF: Record<string, [number, number]> = { ne: [1, -1], nw: [-1, -1], se: [1, 1], sw: [-1, 1] };
    const made = list.map(q => {
      const d = document.createElement('div');
      d.className = 'wmark ' + q.warn!.level;
      d.setAttribute('role', 'img');
      d.setAttribute('aria-label', q.warn!.tip);                 // starts with "Ciddi" or "Dikkat"
      d.title = q.warn!.tip;
      const b = document.createElement('b'); b.textContent = q.warn!.text; d.appendChild(b);
      const r = (q.big ? 12 : 9) + 3;
      const [ox, oy] = OFF[q.warn!.corner || 'ne'];
      return { q, d, b, mk: new maplibregl.Marker({ element: d, offset: [ox * r, oy * r] }).setLngLat(q.lonlat).addTo(m) };
    });
    const group = () => {
      const pts = made.map(x => m.project(x.q.lonlat as any));
      const used = new Set<number>();
      made.forEach((x, a) => {
        if (used.has(a)) return;
        const near = made.map((_, b) => b).filter(b => b !== a && !used.has(b) && Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y) < 22);
        near.forEach(b => { used.add(b); made[b].d.style.display = 'none'; });
        x.d.style.display = '';
        const all = [x, ...near.map(b => made[b])];
        // classList, not className: MapLibre's own marker class (position: absolute) must stay
        const red = all.some(y => y.q.warn!.level === 'r');
        x.d.classList.toggle('grp', all.length > 1);
        x.d.classList.toggle('r', red);
        x.d.classList.toggle('o', !red);
        x.b.textContent = '!';                                    // never a count: round numbers on a pin are suggestion numbers
        x.d.title = all.length > 1 ? t(red ? 'warn.tipR' : 'warn.tipO', { tip: t('warn.group', { n: all.length }) }) : x.q.warn!.tip;
        if (all.length > 1) x.d.setAttribute('aria-label', x.d.title);
      });
    };
    group();
    m.on('zoomend', group);
    return () => { m.off('zoomend', group); made.forEach(x => x.mk.remove()); };
  }, [ready, warnKey]);

  // green tick on the user's own kare when it is suitable: top corner on the side away from the warning mark
  const okKey = JSON.stringify((p.pins || []).filter(q => q.ok).map(q => [q.lonlat, q.ok, q.big, q.warn?.corner]));
  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    const made = (p.pins || []).filter(q => q.ok).map(q => {
      const d = document.createElement('div');
      d.className = 'okmark';
      d.setAttribute('role', 'img');
      d.setAttribute('aria-label', q.ok!);
      d.title = q.ok!;
      d.textContent = '✓';
      const r = (q.big ? 12 : 9) + 3;
      const ox = q.warn && (q.warn.corner === 'nw' || q.warn.corner === 'sw') ? 1 : -1;
      return new maplibregl.Marker({ element: d, offset: [ox * r, -r] }).setLngLat(q.lonlat).addTo(m);
    });
    return () => made.forEach(x => x.remove());
  }, [ready, okKey]);

  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    (m.getSource('pins') as GeoJSONSource)?.setData({ type: 'FeatureCollection', features: (p.pins || []).map((q, n) => ({ type: 'Feature',
      properties: { n, label: q.label || '', sub: q.sub || '', c: PIN_COLORS[q.kind], o: q.kind === 'dim' ? 0.45 : 1, r: q.kind === 'cur' || q.big ? 12 : 9 }, geometry: { type: 'Point', coordinates: q.lonlat } })) } as any);
  }, [ready, p.pins]);

  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    const geometry = tool === 'area' && mpts.length > 2 ? { type: 'Polygon', coordinates: [[...mpts, mpts[0]]] } : { type: 'LineString', coordinates: mpts };
    (m.getSource('measure') as GeoJSONSource)?.setData({ type: 'Feature', properties: {}, geometry } as any);
  }, [ready, mpts, tool]);

  // overlay layers (fetched per bbox)
  useEffect(() => {
    const m = map.current; if (!m || !ready || !p.bbox) return;
    if (lastSrc.current !== mahSrc) {   // another neighbourhood source: drop the cached layer so it is fetched again
      lastSrc.current = mahSrc;
      for (const id of ['L-neighbourhoods', 'L-neighbourhoods-n']) if (m.getLayer(id)) m.removeLayer(id);
      if (m.getSource('L-neighbourhoods')) m.removeSource('L-neighbourhoods');
    }
    const on = new Set(want);
    const all = ['stations', 'substations', 'poi', 'masks', 'bus', 'metro', 'power', 'kgm', 'kgm_lines', 'landuse', 'lanes', 'osm_only_chargers',
      'neighbourhoods', 'ocm', 'ses', 'land_prices'];
    for (const name of all) {
      const ids = [`L-${name}`, `L-${name}-c`, `L-${name}-n`];
      if (!on.has(name)) { ids.forEach(id => m.getLayer(id) && m.setLayoutProperty(id, 'visibility', 'none')); continue; }
      const bb = p.bbox.map((v, q) => v + (q < 2 ? -0.02 : 0.02)).join(',');
      const url = `/layers/${name}?bbox=${bb}` + (name === 'neighbourhoods' ? `&src=${mahSrc}` : '');
      if (m.getSource('L-' + name)) {
        ids.forEach(id => m.getLayer(id) && m.setLayoutProperty(id, 'visibility', 'visible'));
        if (fetched.current[name] === bb) continue;
        fetched.current[name] = bb;                         // the window or district moved: ask again for this place
        api(url).then(fc => {
          const src = m.getSource('L-' + name) as GeoJSONSource | undefined;
          if (!src || fetched.current[name] !== bb) return;
          fc = placed(fc);
          setCounts(c => ({ ...c, [name]: fc.features.length }));
          if (name !== 'stations') { src.setData(fc); return; }
          stations.current = fc;          // the old rings stay until the new data is drawn
          src.setData(filtered());
        }).catch(() => { fetched.current[name] = ''; });
        continue;
      }
      fetched.current[name] = bb;
      api(url).then(fc => {
        if (m.getSource('L-' + name)) return;
        fc = placed(fc);
        setCounts(c => ({ ...c, [name]: fc.features.length }));
        const cluster = name === 'stations' || name === 'poi' || name === 'bus';
        const kind = (k: string) => ['+', ['case', ['==', ['get', 'kind'], k], 1, 0]];
        if (name === 'stations') stations.current = fc;
        m.addSource('L-' + name, { type: 'geojson', data: name === 'stations' ? filtered() : fc, cluster, clusterRadius: 40, clusterMaxZoom: 15,
          ...(name === 'stations' ? { clusterProperties: { dc: kind('dc'), ac: kind('ac') } as any } : {}) });
        const col = LAYER_COLORS[name] || '#333';
        const card = () => interactive.current.add(`L-${name}`);
        if (name === 'masks') {
          m.addLayer({ id: `L-${name}`, type: 'line', source: 'L-' + name, paint: { 'line-color': col, 'line-width': 1, 'line-opacity': 0.7 } }, 'spot');
          return;
        }
        if (name === 'neighbourhoods') {
          m.addLayer({ id: `L-${name}`, type: 'line', source: 'L-' + name, paint: { 'line-color': NEIGH_COLOR[mahSrc] || col, 'line-width': 1.8, 'line-opacity': 0.9 } }, 'spot');
          if (m.getStyle().glyphs) m.addLayer({ id: `L-${name}-n`, type: 'symbol', source: 'L-' + name, minzoom: 12.2,
            layout: { 'text-field': ['get', 'name'], 'text-size': 11, 'text-font': ['Noto Sans Bold'], 'text-max-width': 7 },
            paint: { 'text-color': NEIGH_COLOR[mahSrc] || col, 'text-halo-color': 'rgba(255,255,255,.9)', 'text-halo-width': 1.4 } }, 'spot');
          return;
        }
        if (name === 'ses') {       // ONB-05: district fill by TÜİK score under the cells, outline and "district · score" label on top
          m.addLayer({ id: 'L-ses', type: 'fill', source: 'L-ses', paint: { 'fill-opacity': 0.55,
            'fill-color': ['step', ['get', 'score'], SES_RAMP[0], ...SES_BREAKS.flatMap((b, q) => [b, SES_RAMP[q + 1]])] } } as any, m.getLayer('grid-fill') ? 'grid-fill' : 'spot');
          m.addLayer({ id: 'L-ses-c', type: 'line', source: 'L-ses', paint: { 'line-color': col, 'line-width': 2, 'line-opacity': 0.85 } }, 'spot');
          if (m.getStyle().glyphs) {
            m.addLayer({ id: 'L-ses-n', type: 'symbol', source: 'L-ses',
              layout: { 'text-field': ['concat', ['get', 'district'], '\n', ['number-format', ['get', 'score'], { locale: 'tr-TR', 'max-fraction-digits': 1 }]],
                'text-size': 12, 'text-font': ['Noto Sans Bold'] },
              paint: { 'text-color': '#3B1F5C', 'text-halo-color': 'rgba(255,255,255,.95)', 'text-halo-width': 1.6 } } as any, 'spot');
            interactive.current.add('L-ses-n');   // the label opens the card; the fill must not catch clicks meant for cells
          }
          return;
        }
        if (name === 'power') { m.addLayer({ id: `L-${name}`, type: 'line', source: 'L-' + name, paint: { 'line-color': col, 'line-width': 2, 'line-dasharray': [3, 2] } }, 'spot'); card(); return; }
        if (name === 'landuse') {   // residential / industrial / commercial areas of 2 ha and more (shown only, not scored)
          m.addLayer({ id: `L-${name}`, type: 'fill', source: 'L-' + name, paint: { 'fill-opacity': 0.3, 'fill-outline-color': '#5b6475',
            'fill-color': ['match', ['get', 'kind'], 1, LAND_COLORS[1], 2, LAND_COLORS[2], 3, LAND_COLORS[3], '#888'] } }, 'spot');
          card(); return;
        }
        if (name === 'lanes') {     // roads with a lanes tag: the line gets wider with the number of lanes
          m.addLayer({ id: `L-${name}`, type: 'line', source: 'L-' + name, paint: { 'line-color': col, 'line-opacity': 0.75,
            'line-width': ['interpolate', ['linear'], ['coalesce', ['get', 'lanes'], 1], 1, 1.5, 8, 8] } }, 'spot');
          card(); return;
        }
        if (name === 'kgm_lines') { // KGM 2025 traffic class of a road section: darker and wider with the class
          m.addLayer({ id: `L-${name}`, type: 'line', source: 'L-' + name, layout: { 'line-cap': 'round' }, paint: {
            'line-color': ['match', ['get', 'cls'], 1, KGM_CLASS_COLORS[1], 2, KGM_CLASS_COLORS[2], 3, KGM_CLASS_COLORS[3], 4, KGM_CLASS_COLORS[4],
              5, KGM_CLASS_COLORS[5], KGM_CLASS_COLORS[6]],
            'line-width': ['interpolate', ['linear'], ['coalesce', ['get', 'cls'], 1], 1, 2.5, 6, 7] } }, 'spot');
          card(); return;
        }
        if (cluster && name !== 'stations') {
          m.addLayer({ id: `L-${name}-c`, type: 'circle', source: 'L-' + name, filter: ['has', 'point_count'],
            paint: { 'circle-color': col, 'circle-opacity': 0.85, 'circle-radius': ['step', ['get', 'point_count'], 12, 10, 16, 50, 22], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } }, 'spot');
          interactive.current.add(`L-${name}-c`);
          if (m.getStyle().glyphs) m.addLayer({ id: `L-${name}-n`, type: 'symbol', source: 'L-' + name, filter: ['has', 'point_count'],
            layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 11, 'text-font': ['Noto Sans Bold'] }, paint: { 'text-color': '#fff' } }, 'spot');
        }
        const color: any = name === 'stations' ? ['match', ['get', 'kind'], 'dc', LAYER_COLORS.dc, 'ac', LAYER_COLORS.ac, LAYER_COLORS.private] : col;
        // 150 kW and more: bigger mark with a dark ring, as the demo's own icon for fast chargers
        const radius: any = name === 'stations' ? ['case', ['>=', ['coalesce', ['get', 'kw'], 0], 150], 8.5, 6] : 4;
        m.addLayer({ id: `L-${name}`, type: 'circle', source: 'L-' + name, filter: cluster ? ['!', ['has', 'point_count']] : ['all'],
          paint: { 'circle-color': color, 'circle-radius': radius, 'circle-stroke-color': name === 'stations' ? ['case', ['>=', ['coalesce', ['get', 'kw'], 0], 150], '#14213d', '#fff'] : '#fff',
            'circle-stroke-width': name === 'stations' ? ['case', ['>=', ['coalesce', ['get', 'kw'], 0], 150], 2.2, 1] : 1,
            'circle-opacity': name === 'stations' ? ['case', ['==', ['get', 'ig'], true], 0.3, 1] : 1 } }, 'spot');
        card();
        if (name === 'stations') setStationsAt(x => x + 1);
      }).catch(() => { /* layer optional */ });
    }
  }, [ready, want.join(','), p.bbox?.join(','), mahSrc]);

  useEffect(() => { if (popup.current && p.selected != null && p.selected >= 0) openCard(p.selected); }, [p.cardKey]);

  useEffect(() => {
    if (!p.focus || !ready) return;
    const c = cellCenter(p.focus.i);
    if (c && map.current) { map.current.easeTo({ center: c, duration: 300 }); openCard(p.focus.i); }
  }, [p.focus?.k, ready]);

  // keyboard: arrow keys move the selected cell, Enter opens its card
  const onKey = (e: React.KeyboardEvent) => {
    const g = p.grid; if (!g || !p.onCell) return;
    const keys: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: g.nx, ArrowDown: -g.nx };
    if (e.key === 'Enter' && p.selected != null && p.selected >= 0) { e.preventDefault(); openCard(p.selected); return; }
    if (!(e.key in keys)) return;
    const cur = p.selected ?? Math.floor(g.ny / 2) * g.nx + Math.floor(g.nx / 2);
    let i = p.selected == null ? cur : cur + keys[e.key];
    if (i < 0 || i >= g.nx * g.ny) i = cur;
    e.preventDefault(); e.stopPropagation();
    p.onCell(i); setHov(p.cellLabel ? p.cellLabel(i) : '');
    const c = cellCenter(i); if (c && map.current && !map.current.getBounds().contains(c)) map.current.easeTo({ center: c, duration: 150 });
  };

  const pickTool = (v: 'dist' | 'area') => { setTool(x => (x === v ? '' : v)); setMpts([]); };
  const flip = (k: string) => setApp({ stKinds: stKinds.includes(k) ? stKinds.filter(x => x !== k) : [...stKinds, k] });
  const readout = tool === 'area'
    ? (mpts.length < 3 ? t('map.areaHint') : t('map.area', { a: fmtArea(areaM2(mpts)) }))
    : (mpts.length < 2 ? t('map.measureHint') : t('map.distance', { d: fmtDistance(lengthM(mpts)) }));

  return (
    <div className={'mapwrap' + (full ? ' full' : '') + (tool || p.draft ? ' picking' : '') + (p.spot?.length ? ' spotlit' : '')} style={{ height: full ? '100vh' : p.height ?? 520 }} onKeyDownCapture={onKey}>
      <div ref={el} className="map" role="application" tabIndex={p.grid && p.onCell ? 0 : undefined}
        aria-label={p.grid && p.onCell ? t('map.keyboard') : 'Harita'} />
      {!p.floating && p.controls !== false && <div className="mapctl" role="group" aria-label="Altlık">
        <button aria-pressed={base === 'street'} onClick={() => setBase('street')}>{t('map.street')}</button>
        <button aria-pressed={base === 'satellite'} onClick={() => setBase('satellite')}>{t('map.satellite')}</button>
        <button aria-pressed={base === 'simple'} onClick={() => setBase('simple')}>{t('map.simple')}</button>
        <button aria-pressed={buildings} onClick={() => setBuildings(b => !b)}>{t('map.buildings')}</button>
        <button aria-pressed={tool === 'dist'} onClick={() => pickTool('dist')}>{tool === 'dist' ? t('map.measureOff') : t('map.measure')}</button>
        <button aria-pressed={tool === 'area'} onClick={() => pickTool('area')}>{tool === 'area' ? t('map.measureOff') : t('map.measureArea')}</button>
        <button aria-pressed={full} onClick={() => setFull(f => !f)}>{full ? t('map.fullOff') : t('map.full')}</button>
        {showPanel && <button aria-pressed={panel === 'lay'} aria-expanded={panel === 'lay'} onClick={() => setPanel(panel === 'lay' ? '' : 'lay')}>{t('map.layers')}</button>}
        {showPanel && <button aria-pressed={panel === 'help'} aria-expanded={panel === 'help'} aria-label={t('map.helpLabel')} onClick={() => setPanel(panel === 'help' ? '' : 'help')}>?</button>}
      </div>}
      {p.floating && !full && !p.floating.hideCards && rightOff && <button className="fp fp-show fp-show-right" onClick={flipRight}>« {t('veri.basemap')}</button>}
      {p.floating && !full && !p.floating.hideCards && !rightOff && <div className="fp-right">
        <section className="fp" aria-label={t('veri.basemap')}>
          <button className="link panel-hide" aria-label={t('panel.hideOf', { n: t('veri.basemap') })} onClick={flipRight}>{t('veri.hidePanel')}</button>
          <h2 className="fph">{t('veri.basemap')}</h2>
          <div className="fp-seg" role="group">{(['street', 'satellite', 'simple'] as const).map(b => <button key={b} aria-pressed={base === b} onClick={() => setBase(b)}>{t('map.' + b)}</button>)}</div>
          <label className="check"><input type="checkbox" checked={buildings} onChange={() => setBuildings(b => !b)} /> {t('veri.buildings')}</label>
          {p.floating.setMasks && <label className="check"><input type="checkbox" checked={!!p.floating.masks} onChange={e => p.floating!.setMasks!(e.target.checked)} /> {t('layers.masks')}</label>}
          <label className="check"><input type="checkbox" checked={stTop} onChange={e => setApp({ stTop: e.target.checked })} /> {t('map.stationsTop')}</label>
          <h2 className="fph sep">{t('veri.stationFilter')}</h2>
          {(['dc', 'ac', 'private'] as const).map(k => <label key={k} className="check"><input type="checkbox" checked={stKinds.includes(k)} onChange={() => flip(k)} />
            <i className="swdot" style={{ background: LAYER_COLORS[k] }} />{t('veri.kind.' + k)}</label>)}
          {p.floating.extra}
        </section>
        {p.floating.side}
      </div>}
      {p.floating && <div className={'fp-tools' + (p.floating.hideCards ? ' shifted' : '')} role="toolbar" aria-orientation="vertical" aria-label={t('veri.tools')}>
        <button aria-label={t('veri.zoomIn')} title={t('veri.zoomIn')} onClick={() => map.current?.zoomIn()}>+</button>
        <button aria-label={t('veri.zoomOut')} title={t('veri.zoomOut')} onClick={() => map.current?.zoomOut()}>−</button>
        <button aria-label={t('map.measure')} title={t('map.measure')} aria-pressed={tool === 'dist'} onClick={() => pickTool('dist')}><Icon d="M3 17 17 3l4 4L7 21z M7 13l2 2 M10 10l2 2 M13 7l2 2" /></button>
        <button aria-label={t('map.measureArea')} title={t('map.measureArea')} aria-pressed={tool === 'area'} onClick={() => pickTool('area')}><Icon d="M4 7 14 3l6 9-5 9-11-4z" /></button>
        <button aria-label={full ? t('map.fullOff') : t('map.full')} title={full ? t('map.fullOff') : t('map.full')} aria-pressed={full} onClick={() => setFull(f => !f)}><Icon d="M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5" /></button>
        <button aria-label={t('map.helpLabel')} title={t('map.helpLabel')} aria-pressed={panel === 'help'} aria-expanded={panel === 'help'} onClick={() => setPanel(panel === 'help' ? '' : 'help')}>?</button>
      </div>}
      {panel === 'lay' && <div className="mappanel" role="dialog" aria-label={t('map.layers')}>
        <button className="x" aria-label={t('map.close')} onClick={() => setPanel('')}>×</button>
        <strong>{t('map.layers')}</strong>
        <fieldset className="rivals"><legend>{t('map.rivals')}</legend>
          {(['dc', 'ac', 'private'] as const).map(k => <label key={k} className="check"><input type="checkbox" checked={stKinds.includes(k)} onChange={() => flip(k)} />
            <i className="swdot" style={{ background: LAYER_COLORS[k] }} />{t('legend.' + k)}</label>)}
          <label className="check"><input type="checkbox" checked={stTop} onChange={e => setApp({ stTop: e.target.checked })} />{t('map.stationsTop')}</label>
        </fieldset>
        <p className="hint">{t('map.layersHint')}</p>
        {LAYER_TOPICS.map(g => <fieldset key={g.key}><legend>{t('map.topic.' + g.key)}</legend>
          {g.layers.map(l => <label key={l} className="check"><input type="checkbox" checked={lay.includes(l)}
            onChange={e => setApp({ lay: e.target.checked ? [...lay, l] : lay.filter(x => x !== l) })} />
            <span><b>{t('layers.' + l)}</b>{counts[l] != null && <small> · {t('map.inWindow', { n: counts[l] })}</small>}</span></label>)}
        </fieldset>)}
        <p className="hint">{t('map.neighHint')}</p>
      </div>}
      {panel === 'help' && <div className="mappanel" role="dialog" aria-label={t('map.helpLabel')}>
        <button className="x" aria-label={t('map.close')} onClick={() => setPanel('')}>×</button>
        <strong>{t('map.helpTitle')}</strong>
        {['dc', 'ac', 'private', 'fast', 'cluster', 'pick', 'lock', 'ban', 'masked', 'rings', 'cells'].map(k => <p key={k} className="hint"><b>{t('map.help.' + k + '.t')}</b>: {t('map.help.' + k)}</p>)}
      </div>}
      {p.busy && <div className="maploading" role="status">{t('app.loading')}</div>}
      {hov && <div className="sr-only" aria-live="polite">{hov}</div>}
      {tool && <div className="measure" role="status">{readout}</div>}
    </div>
  );
}
