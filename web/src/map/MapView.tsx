import maplibregl, { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { t } from '../i18n';
import { popupHtml } from '../lib/popup';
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
export const MASK_COLORS: Record<number, string> = { 1: '#7fb3e0', 2: '#8cc58c', 3: '#c9a27a', 4: '#e07a7a', 5: '#a08cc8', 6: '#e0b07a' };

export type GridShape = { nx: number; ny: number; corners: Float64Array; inside: Uint8Array; mask: Uint8Array };
export type Pin = { lonlat: [number, number]; label?: string; kind: 'pick' | 'lock' | 'ban' | 'later' | 'ghost' | 'sel' };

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
};

const PIN_COLORS: Record<string, string> = { pick: '#C0660F', lock: '#2456C8', ban: '#B3261E', later: '#2456C8', ghost: '#9aa3ad', sel: '#14213d' };

function gridGeoJSON(g: GridShape, values: Float32Array | null | undefined, vmax: number, showMask = true) {
  const feats: any[] = [];
  const W = g.nx + 1;
  const c = (ix: number, iy: number) => [g.corners[2 * (iy * W + ix)], g.corners[2 * (iy * W + ix) + 1]];
  for (let iy = 0; iy < g.ny; iy++) for (let ix = 0; ix < g.nx; ix++) {
    const i = iy * g.nx + ix;
    if (!g.inside[i]) continue;
    const v = values ? values[i] : -1;
    feats.push({ type: 'Feature', id: i, properties: { i, v: v < 0 ? -1 : v / vmax, m: showMask ? g.mask[i] : 0 },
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
  const mahSrc = useApp(s => s.mahSrc);
  const lastSrc = useRef(mahSrc);
  const cb = useRef(p);
  cb.current = p;
  const measureRef = useRef(false);
  measureRef.current = measure;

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
      api('/licences').then(l => m!.addControl(new maplibregl.AttributionControl({ compact: false, customAttribution: l.short }), 'bottom-right'))
        .catch(() => m!.addControl(new maplibregl.AttributionControl({ compact: false, customAttribution: '© OpenStreetMap katkıcıları' })));
      m.on('style.load', () => { addOwn(m!); setReady(true); });
      m.on('click', (e) => {
        const ll: [number, number] = [e.lngLat.lng, e.lngLat.lat];
        if (measureRef.current) { setMpts(a => [...a, ll]); return; }
        const f = m!.getLayer('grid-fill') ? m!.queryRenderedFeatures(e.point, { layers: ['grid-fill'] }) : [];
        if (f.length && cb.current.onCell) cb.current.onCell(f[0].properties!.i as number);
        cb.current.onClick?.(ll);
      });
    });
    return () => { dead = true; clearTimeout(to); m?.remove(); };
  }, []);

  function addOwn(m: MlMap) {
    const firstSymbol = m.getStyle().layers?.find(l => l.type === 'symbol')?.id;
    if (!m.getSource('sat')) m.addSource('sat', { type: 'raster', tiles: [SAT], tileSize: 256, maxzoom: 19, attribution: 'Esri, Maxar, Earthstar Geographics' });
    if (!m.getLayer('sat')) m.addLayer({ id: 'sat', type: 'raster', source: 'sat', layout: { visibility: 'none' } }, firstSymbol);
    const empty: any = { type: 'FeatureCollection', features: [] };
    for (const id of ['grid', 'boundary', 'window', 'pins', 'measure']) if (!m.getSource(id)) m.addSource(id, { type: 'geojson', data: empty });
    if (!m.getLayer('grid-fill')) {
      m.addLayer({ id: 'grid-fill', type: 'fill', source: 'grid', paint: {
        'fill-color': rampExpr(cb.current.ramp || SCORE_RAMP),
        'fill-opacity': ['case', ['>', ['get', 'm'], 0], 0.45, 0.72] } }, firstSymbol);
      m.addLayer({ id: 'grid-line', type: 'line', source: 'grid', layout: { visibility: 'none' }, paint: { 'line-color': '#5b6475', 'line-width': 0.5, 'line-opacity': 0.45 } }, firstSymbol);
      m.addLayer({ id: 'grid-sel', type: 'line', source: 'grid', filter: ['==', ['get', 'i'], -9], paint: { 'line-color': '#14213d', 'line-width': 2.5 } });
      m.addLayer({ id: 'boundary', type: 'line', source: 'boundary', paint: { 'line-color': '#14213d', 'line-width': 2, 'line-dasharray': [3, 2] } });
      m.addLayer({ id: 'window', type: 'line', source: 'window', paint: { 'line-color': '#C0660F', 'line-width': 3 } });
      m.addLayer({ id: 'pins', type: 'circle', source: 'pins', paint: { 'circle-radius': 9, 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
      if (m.getStyle().glyphs) m.addLayer({ id: 'pins-l', type: 'symbol', source: 'pins', layout: { 'text-field': ['get', 'label'], 'text-size': 11, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true },
        paint: { 'text-color': '#fff' } });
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
  }, [ready, p.grid, p.values, p.valueMax, p.showMask, p.gridLines]);

  useEffect(() => { const m = map.current; if (m && ready && m.getLayer('grid-fill')) m.setPaintProperty('grid-fill', 'fill-color', rampExpr(p.ramp || SCORE_RAMP)); }, [ready, (p.ramp || []).join(',')]);

  useEffect(() => { (map.current?.getSource('window') as GeoJSONSource | undefined)?.setData(frameGeoJSON(p.frame) as any); }, [ready, p.frame?.join(',')]);

  useEffect(() => { const m = map.current; if (m && ready && m.getLayer('grid-sel')) m.setFilter('grid-sel', ['==', ['get', 'i'], p.selected ?? -9]); }, [ready, p.selected]);

  useEffect(() => { const m = map.current; if (!m || !ready) return; (m.getSource('boundary') as GeoJSONSource)?.setData(p.boundary || { type: 'FeatureCollection', features: [] }); }, [ready, p.boundary]);

  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    (m.getSource('pins') as GeoJSONSource)?.setData({ type: 'FeatureCollection', features: (p.pins || []).map(q => ({ type: 'Feature', properties: { label: q.label || '', c: PIN_COLORS[q.kind] }, geometry: { type: 'Point', coordinates: q.lonlat } })) } as any);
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
      if (m.getLayer('L-neighbourhoods')) m.removeLayer('L-neighbourhoods');
      if (m.getSource('L-neighbourhoods')) m.removeSource('L-neighbourhoods');
    }
    const want = new Set(p.layers || []);
    const all = ['stations', 'substations', 'poi', 'masks', 'bus', 'metro', 'power', 'kgm', 'kgm_lines', 'landuse', 'lanes', 'osm_only_chargers',
      'neighbourhoods', 'ocm'];
    for (const name of all) {
      const ids = [`L-${name}`, `L-${name}-c`, `L-${name}-n`];
      if (!want.has(name)) { ids.forEach(id => m.getLayer(id) && m.setLayoutProperty(id, 'visibility', 'none')); continue; }
      if (m.getSource('L-' + name)) { ids.forEach(id => m.getLayer(id) && m.setLayoutProperty(id, 'visibility', 'visible')); continue; }
      const bb = p.bbox.map((v, q) => v + (q < 2 ? -0.02 : 0.02)).join(',');
      api(`/layers/${name}?bbox=${bb}` + (name === 'neighbourhoods' ? `&src=${mahSrc}` : '')).then(fc => {
        if (m.getSource('L-' + name)) return;
        const cluster = name === 'stations' || name === 'poi' || name === 'bus';
        m.addSource('L-' + name, { type: 'geojson', data: fc, cluster, clusterRadius: 40, clusterMaxZoom: 15 });
        const col = LAYER_COLORS[name] || '#333';
        const card = () => m.on('click', `L-${name}`, (e) => {
          const pr = e.features?.[0]?.properties; if (!pr) return;
          new maplibregl.Popup({ maxWidth: '280px' }).setLngLat(e.lngLat).setHTML(popupHtml(name, pr)).addTo(m);
        });
        if (name === 'masks' || name === 'neighbourhoods') {
          m.addLayer({ id: `L-${name}`, type: 'line', source: 'L-' + name, paint: { 'line-color': col, 'line-width': name === 'masks' ? 1 : 0.8, 'line-opacity': 0.7 } }, 'pins');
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
            'line-width': ['interpolate', ['linear'], ['get', 'lanes'], 1, 1.5, 8, 8] } }, 'pins');
          card(); return;
        }
        if (name === 'kgm_lines') { // KGM 2025 traffic class of a road section: darker and wider with the class
          m.addLayer({ id: `L-${name}`, type: 'line', source: 'L-' + name, layout: { 'line-cap': 'round' }, paint: {
            'line-color': ['match', ['get', 'cls'], 1, KGM_CLASS_COLORS[1], 2, KGM_CLASS_COLORS[2], 3, KGM_CLASS_COLORS[3], 4, KGM_CLASS_COLORS[4],
              5, KGM_CLASS_COLORS[5], KGM_CLASS_COLORS[6]],
            'line-width': ['interpolate', ['linear'], ['get', 'cls'], 1, 2.5, 6, 7] } }, 'pins');
          card(); return;
        }
        if (cluster) {
          m.addLayer({ id: `L-${name}-c`, type: 'circle', source: 'L-' + name, filter: ['has', 'point_count'],
            paint: { 'circle-color': name === 'stations' ? LAYER_COLORS.dc : col, 'circle-opacity': 0.85, 'circle-radius': ['step', ['get', 'point_count'], 12, 10, 16, 50, 22], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } }, 'pins');
          if (m.getStyle().glyphs) m.addLayer({ id: `L-${name}-n`, type: 'symbol', source: 'L-' + name, filter: ['has', 'point_count'],
            layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 11, 'text-font': ['Noto Sans Bold'] }, paint: { 'text-color': '#fff' } }, 'pins');
        }
        const color: any = name === 'stations' ? ['match', ['get', 'kind'], 'dc', LAYER_COLORS.dc, 'ac', LAYER_COLORS.ac, LAYER_COLORS.private] : col;
        m.addLayer({ id: `L-${name}`, type: 'circle', source: 'L-' + name, filter: cluster ? ['!', ['has', 'point_count']] : ['all'],
          paint: { 'circle-color': color, 'circle-radius': name === 'stations' ? 6 : 4, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 } }, 'pins');
        card();
      }).catch(() => { /* layer optional */ });
    }
  }, [ready, (p.layers || []).join(','), p.bbox?.join(','), mahSrc]);

  let dist = 0;
  for (let q = 1; q < mpts.length; q++) dist += haversine(mpts[q - 1], mpts[q]);

  return (
    <div className="mapwrap" style={{ height: p.height ?? 520 }}>
      <div ref={el} className="map" role="application" aria-label="Harita" />
      <div className="mapctl" role="group" aria-label="Altlık">
        <button aria-pressed={base === 'street'} onClick={() => setBase('street')}>{t('map.street')}</button>
        <button aria-pressed={base === 'satellite'} onClick={() => setBase('satellite')}>{t('map.satellite')}</button>
        <button aria-pressed={buildings} onClick={() => setBuildings(b => !b)}>{t('map.buildings')}</button>
        <button aria-pressed={measure} onClick={() => { setMeasure(v => !v); setMpts([]); }}>{measure ? t('map.measureOff') : t('map.measure')}</button>
      </div>
      {measure && <div className="measure">{mpts.length < 2 ? t('map.measureHint') : t('map.distance', { d: dist < 1 ? Math.round(dist * 1000) + ' m' : dist.toFixed(2).replace('.', ',') + ' km' })}</div>}
    </div>
  );
}
