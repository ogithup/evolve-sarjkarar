import maplibregl, { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { t } from '../i18n';
import { hoverHtml, popupHtml } from '../lib/popup';
import { useApp } from '../store/app';

// ONB-11 basemaps: street / satellite / buildings. ONB-12 per-layer colours + legend.
// ONB-13 clustering of stations. ONB-14 scale bar and distance measurement.
const STREET = 'https://tiles.openfreemap.org/styles/liberty';
const SAT = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const BLANK: any = { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#eef1f4' } }] };

export const LAYER_COLORS: Record<string, string> = {
  dc: '#2456C8', ac: '#27907B', private: '#8a8f99', substations: '#F2B33D', poi: '#0A4A48', bus: '#6A4C93', metro: '#D62828',
  power: '#8A5A00', kgm: '#7a1f3d', masks: '#9aa3ad', neighbourhoods: '#14213d', ocm: '#c0660f',
  kgm_lines: '#a72b44', landuse: '#B07A00', lanes: '#455A64', osm_only_chargers: '#7B1FA2',
};
// colours of the demo: land use 1 residential, 2 industrial, 3 commercial; KGM traffic classes 1 (lowest) to 6
export const LAND_COLORS = ['', '#B07A00', '#455A64', '#C2334D'];
export const KGM_CLASS_COLORS = ['', '#e6909b', '#d76c7c', '#c2495e', '#a72b44', '#851630', '#5e0a1f'];
export const SCORE_RAMP = ['#EDF3EF', '#CDE6DA', '#9AD1BC', '#5DB59E', '#27907B', '#0F6A60', '#0A4A48'];
// the two neighbourhood sources get two colours, so that switching the source shows at a glance
export const NEIGH_COLOR: Record<string, string> = { seffaf: '#0E7C6B', osm: '#6B2C91' };
export const EXTRA_LAYERS = ['substations', 'poi', 'bus', 'metro', 'kgm', 'kgm_lines', 'power', 'landuse', 'lanes', 'osm_only_chargers', 'ocm', 'neighbourhoods', 'masks'];
export const MASK_COLORS: Record<number, string> = { 1: '#7fb3e0', 2: '#8cc58c', 3: '#c9a27a', 4: '#e07a7a', 5: '#a08cc8', 6: '#e0b07a' };

export type GridShape = { nx: number; ny: number; corners: Float64Array; inside: Uint8Array; mask: Uint8Array };
export type Pin = { lonlat: [number, number]; label?: string; kind: 'pick' | 'lock' | 'ban' | 'later' | 'ghost' | 'sel' | 'dim' | 'cur' };

type Props = {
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
  onClick?: (lonlat: [number, number]) => void;
  height?: number | string;
  selected?: number | null;
  cellLabel?: (i: number) => string;                  // read-out under the pointer (also for screen readers)
  cellPopup?: (i: number) => string | null;           // card that opens on the clicked cell
  onAct?: (act: string, i: number) => void;           // buttons with data-act inside the card
  rings?: { lonlat: [number, number]; km: number }[]; // d_min rings
  busy?: boolean;                                      // loading veil
  panel?: boolean;                                     // layer list and "?" help (default yes)
  cardKey?: string | number;                           // changes when the card's content has new data: the open card is redrawn
  focus?: { i: number; k: number };                    // centre on a cell and open its card (list buttons)
  numbers?: boolean;                                   // value inside the cell when zoomed in (default yes)
};

const PIN_COLORS: Record<string, string> = { pick: '#C0660F', lock: '#2456C8', ban: '#B3261E', later: '#2456C8', ghost: '#5b6475', sel: '#14213d', dim: '#9aa3ad', cur: '#C0660F' };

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
    feats.push({ type: 'Feature', id: i, properties: { i, v: nv, n: nv < 0 ? '' : String(Math.round(nv * 100)), m: showMask ? (g.mask[i] || 0) : 0 },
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

function ringGeoJSON(rings?: { lonlat: [number, number]; km: number }[]) {
  return { type: 'FeatureCollection', features: (rings || []).map(r => {
    const dLat = r.km / 111.32, dLon = r.km / (111.32 * Math.cos(r.lonlat[1] * Math.PI / 180));
    const ring = Array.from({ length: 49 }, (_, q) => [r.lonlat[0] + dLon * Math.cos(q * Math.PI / 24), r.lonlat[1] + dLat * Math.sin(q * Math.PI / 24)]);
    return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
  }) };
}

const layerOf = (id: string) => id.replace(/^L-/, '').replace(/-(c|n)$/, '');

function haversine(a: [number, number], b: [number, number]) {
  const R = 6371.0088, r = Math.PI / 180;
  const dl = (b[1] - a[1]) * r, dn = (b[0] - a[0]) * r;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export default function MapView(p: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const [ready, setReady] = useState(false);
  const [base, setBase] = useState<'street' | 'satellite'>('street');
  const [buildings, setBuildings] = useState(true);
  const [measure, setMeasure] = useState(false);
  const [mpts, setMpts] = useState<[number, number][]>([]);
  const [hov, setHov] = useState('');
  const [panel, setPanel] = useState<'' | 'lay' | 'help'>('');
  const [counts, setCounts] = useState<Record<string, number>>({});
  const mahSrc = useApp(s => s.mahSrc);
  const lay = useApp(s => s.lay);
  const setApp = useApp(s => s.set);
  const lastSrc = useRef(mahSrc);
  const cb = useRef(p);
  cb.current = p;
  const measureRef = useRef(false);
  measureRef.current = measure;
  const interactive = useRef(new Set<string>());
  const popup = useRef<maplibregl.Popup | null>(null);
  const tip = useRef<maplibregl.Popup | null>(null);
  const hovCell = useRef(-2);
  const showPanel = p.panel !== false;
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
    const pp = new maplibregl.Popup({ maxWidth: '300px', className: 'cellcard' }).setLngLat(c).setHTML(html).addTo(m);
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
      m = new maplibregl.Map({ container: el.current!, style, bounds: p.bbox as any, attributionControl: false, fitBoundsOptions: { padding: 20 } });
      map.current = m;
      m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
      m.addControl(new maplibregl.ScaleControl({ unit: 'metric', maxWidth: 140 }), 'bottom-left');
      const attr = (txt: string) => m!.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: txt }), 'bottom-right');
      api('/licences').then(l => attr(l.short)).catch(() => attr('© OpenStreetMap katkıcıları'));
      m.on('style.load', () => { addOwn(m!); setReady(true); });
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
          popup.current = new maplibregl.Popup({ maxWidth: '300px' }).setLngLat(e.lngLat).setHTML(popupHtml(name, top.properties!)).addTo(m!);
          return;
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
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { closePopup(); setPanel(''); } };
    document.addEventListener('keydown', esc);
    return () => { dead = true; clearTimeout(to); document.removeEventListener('keydown', esc); m?.remove(); };
  }, []);

  function addOwn(m: MlMap) {
    const firstSymbol = m.getStyle().layers?.find(l => l.type === 'symbol')?.id;
    if (!m.getSource('sat')) m.addSource('sat', { type: 'raster', tiles: [SAT], tileSize: 256, maxzoom: 19, attribution: 'Esri, Maxar, Earthstar Geographics' });
    if (!m.getLayer('sat')) m.addLayer({ id: 'sat', type: 'raster', source: 'sat', layout: { visibility: 'none' } }, firstSymbol);
    const empty: any = { type: 'FeatureCollection', features: [] };
    for (const id of ['grid', 'boundary', 'window', 'pins', 'measure', 'rings']) if (!m.getSource(id)) m.addSource(id, { type: 'geojson', data: empty });
    if (!m.getLayer('grid-fill')) {
      m.addLayer({ id: 'grid-fill', type: 'fill', source: 'grid', paint: {
        'fill-color': rampExpr(cb.current.ramp || SCORE_RAMP),
        'fill-opacity': ['case', ['>', ['get', 'm'], 0], 0.45, 0.72] } }, firstSymbol);
      m.addLayer({ id: 'grid-line', type: 'line', source: 'grid', layout: { visibility: 'none' }, paint: { 'line-color': '#5b6475', 'line-width': 0.5, 'line-opacity': 0.45 } }, firstSymbol);
      m.addLayer({ id: 'grid-sel', type: 'line', source: 'grid', filter: ['==', ['get', 'i'], -9], paint: { 'line-color': '#14213d', 'line-width': 2.5 } });
      m.addLayer({ id: 'boundary', type: 'line', source: 'boundary', paint: { 'line-color': '#14213d', 'line-width': 2, 'line-dasharray': [3, 2] } });
      m.addLayer({ id: 'window', type: 'line', source: 'window', paint: { 'line-color': '#C0660F', 'line-width': 3 } });
      m.addLayer({ id: 'rings', type: 'line', source: 'rings', paint: { 'line-color': '#C0660F', 'line-width': 1.5, 'line-dasharray': [2, 2], 'line-opacity': 0.8 } });
      m.addLayer({ id: 'pins', type: 'circle', source: 'pins', paint: { 'circle-radius': ['get', 'r'], 'circle-opacity': ['get', 'o'], 'circle-stroke-opacity': ['get', 'o'], 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
      if (m.getStyle().glyphs) {
        m.addLayer({ id: 'pins-l', type: 'symbol', source: 'pins', layout: { 'text-field': ['get', 'label'], 'text-size': 11, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true },
          paint: { 'text-color': '#fff' } });
        // the value (0-100) written inside each cell once the cells are big enough on screen
        m.addLayer({ id: 'grid-num', type: 'symbol', source: 'grid', minzoom: 14.6, filter: ['all', ['>=', ['get', 'v'], 0], ['==', ['get', 'm'], 0]],
          layout: { 'text-field': ['get', 'n'], 'text-size': 11, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true },
          paint: { 'text-color': '#14213d', 'text-halo-color': 'rgba(255,255,255,.85)', 'text-halo-width': 1.2 } }, 'pins');
      }
      m.addLayer({ id: 'measure', type: 'line', source: 'measure', paint: { 'line-color': '#B3261E', 'line-width': 2.5, 'line-dasharray': [2, 1] } });
    }
  }

  // basemap + buildings toggle
  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    if (m.getLayer('sat')) m.setLayoutProperty('sat', 'visibility', base === 'satellite' ? 'visible' : 'none');
    for (const l of m.getStyle().layers || []) {
      if (/building/.test(l.id)) m.setLayoutProperty(l.id, 'visibility', buildings ? 'visible' : 'none');
    }
  }, [base, buildings, ready]);

  useEffect(() => { const m = map.current; if (m && ready && p.bbox) m.fitBounds(p.bbox as any, { padding: 20, duration: 0 }); }, [ready, p.bbox?.join(',')]);

  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    (m.getSource('grid') as GeoJSONSource)?.setData((p.grid ? gridGeoJSON(p.grid, p.values, p.valueMax ?? 100, p.showMask !== false) : { type: 'FeatureCollection', features: [] }) as any);
    if (m.getLayer('grid-fill')) m.setLayoutProperty('grid-fill', 'visibility', 'visible');
    if (m.getLayer('grid-line')) m.setLayoutProperty('grid-line', 'visibility', p.gridLines ? 'visible' : 'none');
    if (m.getLayer('grid-num')) m.setLayoutProperty('grid-num', 'visibility', p.numbers === false || !p.values ? 'none' : 'visible');
  }, [ready, p.grid, p.values, p.valueMax, p.showMask, p.gridLines, p.numbers]);

  useEffect(() => { const m = map.current; if (m && ready && m.getLayer('grid-fill')) m.setPaintProperty('grid-fill', 'fill-color', rampExpr(p.ramp || SCORE_RAMP)); }, [ready, (p.ramp || []).join(',')]);

  useEffect(() => { (map.current?.getSource('window') as GeoJSONSource | undefined)?.setData(frameGeoJSON(p.frame) as any); }, [ready, p.frame?.join(',')]);

  useEffect(() => { (map.current?.getSource('rings') as GeoJSONSource | undefined)?.setData(ringGeoJSON(p.rings) as any); }, [ready, JSON.stringify(p.rings || [])]);

  useEffect(() => { const m = map.current; if (m && ready && m.getLayer('grid-sel')) m.setFilter('grid-sel', ['==', ['get', 'i'], p.selected ?? -9]); }, [ready, p.selected]);

  useEffect(() => { const m = map.current; if (!m || !ready) return; (m.getSource('boundary') as GeoJSONSource)?.setData(p.boundary || { type: 'FeatureCollection', features: [] }); }, [ready, p.boundary]);

  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    (m.getSource('pins') as GeoJSONSource)?.setData({ type: 'FeatureCollection', features: (p.pins || []).map(q => ({ type: 'Feature',
      properties: { label: q.label || '', c: PIN_COLORS[q.kind], o: q.kind === 'dim' ? 0.45 : 1, r: q.kind === 'cur' ? 12 : 9 }, geometry: { type: 'Point', coordinates: q.lonlat } })) } as any);
  }, [ready, p.pins]);

  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    (m.getSource('measure') as GeoJSONSource)?.setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: mpts } } as any);
  }, [ready, mpts]);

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
      'neighbourhoods', 'ocm'];
    for (const name of all) {
      const ids = [`L-${name}`, `L-${name}-c`, `L-${name}-n`];
      if (!on.has(name)) { ids.forEach(id => m.getLayer(id) && m.setLayoutProperty(id, 'visibility', 'none')); continue; }
      if (m.getSource('L-' + name)) { ids.forEach(id => m.getLayer(id) && m.setLayoutProperty(id, 'visibility', 'visible')); continue; }
      const bb = p.bbox.map((v, q) => v + (q < 2 ? -0.02 : 0.02)).join(',');
      api(`/layers/${name}?bbox=${bb}` + (name === 'neighbourhoods' ? `&src=${mahSrc}` : '')).then(fc => {
        if (m.getSource('L-' + name)) return;
        setCounts(c => ({ ...c, [name]: fc.features.length }));
        const cluster = name === 'stations' || name === 'poi' || name === 'bus';
        m.addSource('L-' + name, { type: 'geojson', data: fc, cluster, clusterRadius: 40, clusterMaxZoom: 15 });
        const col = LAYER_COLORS[name] || '#333';
        const card = () => interactive.current.add(`L-${name}`);
        if (name === 'masks') {
          m.addLayer({ id: `L-${name}`, type: 'line', source: 'L-' + name, paint: { 'line-color': col, 'line-width': 1, 'line-opacity': 0.7 } }, 'pins');
          return;
        }
        if (name === 'neighbourhoods') {
          m.addLayer({ id: `L-${name}`, type: 'line', source: 'L-' + name, paint: { 'line-color': NEIGH_COLOR[mahSrc] || col, 'line-width': 1.8, 'line-opacity': 0.9 } }, 'pins');
          if (m.getStyle().glyphs) m.addLayer({ id: `L-${name}-n`, type: 'symbol', source: 'L-' + name, minzoom: 12.2,
            layout: { 'text-field': ['get', 'name'], 'text-size': 11, 'text-font': ['Noto Sans Bold'], 'text-max-width': 7 },
            paint: { 'text-color': NEIGH_COLOR[mahSrc] || col, 'text-halo-color': 'rgba(255,255,255,.9)', 'text-halo-width': 1.4 } }, 'pins');
          return;
        }
        if (name === 'power') { m.addLayer({ id: `L-${name}`, type: 'line', source: 'L-' + name, paint: { 'line-color': col, 'line-width': 2, 'line-dasharray': [3, 2] } }, 'pins'); card(); return; }
        if (name === 'landuse') {   // residential / industrial / commercial areas of 2 ha and more (shown only, not scored)
          m.addLayer({ id: `L-${name}`, type: 'fill', source: 'L-' + name, paint: { 'fill-opacity': 0.3, 'fill-outline-color': '#5b6475',
            'fill-color': ['match', ['get', 'kind'], 1, LAND_COLORS[1], 2, LAND_COLORS[2], 3, LAND_COLORS[3], '#888'] } }, 'pins');
          card(); return;
        }
        if (name === 'lanes') {     // roads with a lanes tag: the line gets wider with the number of lanes
          m.addLayer({ id: `L-${name}`, type: 'line', source: 'L-' + name, paint: { 'line-color': col, 'line-opacity': 0.75,
            'line-width': ['interpolate', ['linear'], ['coalesce', ['get', 'lanes'], 1], 1, 1.5, 8, 8] } }, 'pins');
          card(); return;
        }
        if (name === 'kgm_lines') { // KGM 2025 traffic class of a road section: darker and wider with the class
          m.addLayer({ id: `L-${name}`, type: 'line', source: 'L-' + name, layout: { 'line-cap': 'round' }, paint: {
            'line-color': ['match', ['get', 'cls'], 1, KGM_CLASS_COLORS[1], 2, KGM_CLASS_COLORS[2], 3, KGM_CLASS_COLORS[3], 4, KGM_CLASS_COLORS[4],
              5, KGM_CLASS_COLORS[5], KGM_CLASS_COLORS[6]],
            'line-width': ['interpolate', ['linear'], ['coalesce', ['get', 'cls'], 1], 1, 2.5, 6, 7] } }, 'pins');
          card(); return;
        }
        if (cluster) {
          m.addLayer({ id: `L-${name}-c`, type: 'circle', source: 'L-' + name, filter: ['has', 'point_count'],
            paint: { 'circle-color': name === 'stations' ? LAYER_COLORS.dc : col, 'circle-opacity': 0.85, 'circle-radius': ['step', ['get', 'point_count'], 12, 10, 16, 50, 22], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } }, 'pins');
          interactive.current.add(`L-${name}-c`);
          if (m.getStyle().glyphs) m.addLayer({ id: `L-${name}-n`, type: 'symbol', source: 'L-' + name, filter: ['has', 'point_count'],
            layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 11, 'text-font': ['Noto Sans Bold'] }, paint: { 'text-color': '#fff' } }, 'pins');
        }
        const color: any = name === 'stations' ? ['match', ['get', 'kind'], 'dc', LAYER_COLORS.dc, 'ac', LAYER_COLORS.ac, LAYER_COLORS.private] : col;
        // 150 kW and more: bigger mark with a dark ring, as the demo's own icon for fast chargers
        const radius: any = name === 'stations' ? ['case', ['>=', ['coalesce', ['get', 'kw'], 0], 150], 8.5, 6] : 4;
        m.addLayer({ id: `L-${name}`, type: 'circle', source: 'L-' + name, filter: cluster ? ['!', ['has', 'point_count']] : ['all'],
          paint: { 'circle-color': color, 'circle-radius': radius, 'circle-stroke-color': name === 'stations' ? ['case', ['>=', ['coalesce', ['get', 'kw'], 0], 150], '#14213d', '#fff'] : '#fff',
            'circle-stroke-width': name === 'stations' ? ['case', ['>=', ['coalesce', ['get', 'kw'], 0], 150], 2.2, 1] : 1 } }, 'pins');
        card();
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

  let dist = 0;
  for (let q = 1; q < mpts.length; q++) dist += haversine(mpts[q - 1], mpts[q]);

  return (
    <div className="mapwrap" style={{ height: p.height ?? 520 }} onKeyDownCapture={onKey}>
      <div ref={el} className="map" role="application" tabIndex={p.grid && p.onCell ? 0 : undefined}
        aria-label={p.grid && p.onCell ? t('map.keyboard') : 'Harita'} />
      <div className="mapctl" role="group" aria-label="Altlık">
        <button aria-pressed={base === 'street'} onClick={() => setBase('street')}>{t('map.street')}</button>
        <button aria-pressed={base === 'satellite'} onClick={() => setBase('satellite')}>{t('map.satellite')}</button>
        <button aria-pressed={buildings} onClick={() => setBuildings(b => !b)}>{t('map.buildings')}</button>
        <button aria-pressed={measure} onClick={() => { setMeasure(v => !v); setMpts([]); }}>{measure ? t('map.measureOff') : t('map.measure')}</button>
        {showPanel && <button aria-pressed={panel === 'lay'} aria-expanded={panel === 'lay'} onClick={() => setPanel(panel === 'lay' ? '' : 'lay')}>{t('map.layers')}</button>}
        {showPanel && <button aria-pressed={panel === 'help'} aria-expanded={panel === 'help'} aria-label={t('map.helpLabel')} onClick={() => setPanel(panel === 'help' ? '' : 'help')}>?</button>}
      </div>
      {panel === 'lay' && <div className="mappanel" role="dialog" aria-label={t('map.layers')}>
        <button className="x" aria-label={t('map.close')} onClick={() => setPanel('')}>×</button>
        <strong>{t('map.layers')}</strong>
        <p className="hint">{t('map.layersHint')}</p>
        {EXTRA_LAYERS.map(l => <label key={l} className="check"><input type="checkbox" checked={lay.includes(l)}
          onChange={e => setApp({ lay: e.target.checked ? [...lay, l] : lay.filter(x => x !== l) })} />
          <span><b>{t('layers.' + l)}</b>{counts[l] != null && <small> · {t('map.inWindow', { n: counts[l] })}</small>}</span></label>)}
        <p className="hint">{t('map.neighHint')}</p>
      </div>}
      {panel === 'help' && <div className="mappanel" role="dialog" aria-label={t('map.helpLabel')}>
        <button className="x" aria-label={t('map.close')} onClick={() => setPanel('')}>×</button>
        <strong>{t('map.helpTitle')}</strong>
        {['dc', 'ac', 'private', 'fast', 'cluster', 'pick', 'lock', 'ban', 'masked', 'rings', 'cells'].map(k => <p key={k} className="hint"><b>{t('map.help.' + k + '.t')}</b>: {t('map.help.' + k)}</p>)}
      </div>}
      {p.busy && <div className="maploading" role="status">{t('app.loading')}</div>}
      {hov && <div className="mapread" aria-live="polite">{hov}</div>}
      {measure && <div className="measure">{mpts.length < 2 ? t('map.measureHint') : t('map.distance', { d: dist < 1 ? Math.round(dist * 1000) + ' m' : dist.toFixed(2).replace('.', ',') + ' km' })}</div>}
    </div>
  );
}
