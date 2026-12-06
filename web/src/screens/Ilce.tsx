import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { Card, ErrorBox, Legend } from '../components/ui';
import { nf, t } from '../i18n';
import MapView from '../map/MapView';
import { useGrid } from '../lib/hooks';
import { useApp } from '../store/app';

// work window of the demo: 6.4 x 5.2 km around the window centre (used until the server grid is there)
function windowBox(c: [number, number]): [number, number, number, number] {
  const dLat = 2.6 / 111.32, dLon = 3.2 / (111.32 * Math.cos(c[1] * Math.PI / 180));
  return [c[0] - dLon, c[1] - dLat, c[0] + dLon, c[1] + dLat];
}

export default function Ilce() {
  const s = useApp();
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api('/areas') });
  const ov = useQuery({ queryKey: ['overview', s.district], queryFn: () => api(`/areas/${s.district}/overview`) });
  const a = areas.data?.[s.district];
  const { grid } = useGrid();
  const win = a?.windows?.[s.windowRank];
  const frame = grid?.bbox ?? (win ? windowBox(win.center) : null);
  const pins = win ? [{ lonlat: win.center as [number, number], kind: 'sel' as const, label: String(s.windowRank + 1) }] : [];
  return (
    <div className="grid2">
      <Card title={t('ilce.title')}>
        <ErrorBox error={areas.error} />
        <label htmlFor="d">{t('ilce.pick')}</label>
        <select id="d" value={s.district} onChange={e => s.set({ district: +e.target.value, windowRank: 0, planId: null, locks: [], bans: [] })}>
          {(areas.data || []).map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        {a && <table className="kv"><tbody>
          <tr><td>{t('ilce.area')}</td><td>{nf(a.area_km2 || 0, 1)} km²</td></tr>
          <tr><td>{t('ilce.pop')}</td><td>{nf(a.seffaf_pop || a.pop || 0)}</td></tr>
          <tr><td>{t('ilce.mahalle')}</td><td>{a.mahalle}</td></tr>
          <tr><td>{t('ilce.dc')}</td><td>{a.dc_sites}</td></tr></tbody></table>}
        <label htmlFor="w">{t('ilce.window')}</label>
        <select id="w" value={s.windowRank} onChange={e => s.set({ windowRank: +e.target.value, planId: null, locks: [], bans: [] })}>
          {(a?.windows || []).map((w: any) => <option key={w.rank} value={w.rank}>{w.rank + 1}. {w.label} (≈ {nf(w.pop || 0)} kişi)</option>)}
        </select>
        <label htmlFor="c">{t('ilce.cell')}</label>
        <select id="c" value={s.cellM} onChange={e => s.set({ cellM: +e.target.value })}>
          {[50, 100, 250].map(m => <option key={m} value={m}>{m} m</option>)}
        </select>
        <label htmlFor="m">{t('ilce.mahSrc')}</label>
        <select id="m" value={s.mahSrc} onChange={e => s.set({ mahSrc: e.target.value as any })}>
          <option value="seffaf">{t('ilce.mahSeffaf')}</option><option value="osm">{t('ilce.mahOsm')}</option>
        </select>
        <p><a className="btn primary" href="#veri">{t('ilce.go')}</a></p>
      </Card>
      <div>
        {ov.data && <MapView bbox={frame ?? ov.data.bbox} frame={frame} boundary={ov.data.boundary} grid={grid} showMask={false} gridLines
          layers={['stations', 'neighbourhoods']} pins={pins} height={560} />}
        <Legend stations layers={['neighbourhoods']} />
      </div>
    </div>
  );
}
