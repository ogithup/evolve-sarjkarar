import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { Card, ErrorBox, Legend } from '../components/ui';
import { nf, t } from '../i18n';
import MapView from '../map/MapView';
import { useApp } from '../store/app';

export default function Ilce() {
  const s = useApp();
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api('/areas') });
  const ov = useQuery({ queryKey: ['overview', s.district], queryFn: () => api(`/areas/${s.district}/overview`) });
  const a = areas.data?.[s.district];
  const pins = (ov.data?.dc || []).slice(0, 400).map((p: number[]) => ({ lonlat: [p[0], p[1]] as [number, number], kind: 'ghost' as const }));
  if (a?.windows?.[s.windowRank]) pins.push({ lonlat: a.windows[s.windowRank].center, kind: 'sel', label: String(s.windowRank + 1) });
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
        {ov.data && <MapView bbox={ov.data.bbox} boundary={ov.data.boundary} pins={pins} height={560} />}
        <Legend stations />
      </div>
    </div>
  );
}
