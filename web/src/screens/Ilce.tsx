import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { Card, ErrorBox, Legend, Progress } from '../components/ui';
import { nf, t } from '../i18n';
import { cellName, useGrid, useJob } from '../lib/hooks';
import { areaM2, fmtArea, type LL } from '../lib/geo';
import MapView from '../map/MapView';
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
  const fr = useQuery({ queryKey: ['fresh'], queryFn: () => api('/layers/freshness') });
  const a = areas.data?.[s.district];
  const { grid, isFetching } = useGrid();
  const [move, setMove] = useState(false);
  const [draft, setDraft] = useState<LL[] | null>(null);    // region being drawn; null = not drawing
  const finish = () => { if (draft && draft.length > 2) s.set({ area: draft }); setDraft(null); };
  const win = a?.windows?.[s.windowRank];
  const centre: [number, number] | null = s.center ?? (win ? win.center : null);
  const frame = grid?.bbox ?? (centre ? windowBox(centre) : null);
  const pins = centre ? [{ lonlat: centre, kind: 'sel' as const, label: s.center ? '·' : String(s.windowRank + 1) }] : [];

  // tell the user what the neighbourhood source did to this window, as the demo's toast does
  const lastMah = useRef(s.mahSrc);
  useEffect(() => {
    if (!grid || lastMah.current === s.mahSrc) return;
    lastMah.current = s.mahSrc;
    s.say(t('ilce.mahToast', { src: s.mahSrc === 'seffaf' ? t('ilce.mahSeffafShort') : t('ilce.mahOsm'), n: grid.counts.mahalle ?? 0 }));
  }, [grid?.id]);

  const toWindow = (rank: number) => s.set({ windowRank: rank, center: null, planId: null, locks: [], bans: [] });
  const toPlace = (ll: [number, number]) => {
    s.set({ center: [Math.round(ll[0] * 1e5) / 1e5, Math.round(ll[1] * 1e5) / 1e5], planId: null, locks: [], bans: [] });
    s.say(t('ilce.moved'));
  };

  // administrator: EPDK refresh (dry run only here; the real fetch runs on the admin screen)
  const [job, setJob] = useState<string | null>(null);
  const refresh = useMutation({ mutationFn: () => api('/admin/refresh/epdk?dry_run=true', { method: 'POST' }), onSuccess: r => { setJob(r.job_id); s.say(t('ilce.epdkStarted')); } });
  const jq = useJob(job);
  const adm = s.role === 'yonetici';

  const sizes = [50, 100, 250];
  const cfg = [
    ['ilce', `${a?.name ?? ''}, Ankara`, ''],
    ['pencere', centre ? `${centre[1].toFixed(4)}, ${centre[0].toFixed(4)}` : '', ''],
    ['kare', `${s.cellM} m`, ''],
    ['k', String(s.k), t('ilce.src.user')],
    ['d_min', `${String(s.dmin).replace('.', ',')} km`, t('ilce.src.project')],
    ['eğim_sınırı', '%15', t('ilce.src.lit')],
  ];

  return (
    <div className="grid2">
      <Card title={t('ilce.title')}>
        <ErrorBox error={areas.error} />
        <label htmlFor="d">{t('ilce.pick')}</label>
        <select id="d" value={s.district} onChange={e => s.set({ district: +e.target.value, windowRank: 0, center: null, planId: null, locks: [], bans: [], area: [] })}>
          {(areas.data || []).map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        {a && <div className="res" aria-live="polite">
          <p><b>{a.name}</b>: {nf(a.area_km2 || 0, 1)} km²{a.hgm_km2 ? ` (OSM sınırı; HGM 2026 listesinde ${nf(a.hgm_km2)} km²)` : ''}, ≈ {nf(a.pop || 0)} kişi (WorldPop 2023)
            {a.seffaf_pop ? `, kayıtlı nüfus ${nf(a.seffaf_pop)} (Şeffaf Ankara)` : ''}, {a.mahalle} mahalle, EPDK’da {a.epdk_records} kayıt = {a.sites} yer, {a.dc_sites} tanesi halka açık DC, {a.substations} trafo (OSM)
            {a.ocm != null ? `, ${a.ocm} Open Charge Map kaydı` : ''}.</p>
          {grid && <p><b>{t('ilce.thisWindow')}</b>: {t('ilce.windowSum', { inside: nf(grid.counts.inside), eligible: nf(grid.counts.eligible), people: nf(grid.counts.people), mah: grid.counts.mahalle ?? 0 })}</p>}
        </div>}
        <label htmlFor="w">{t('ilce.window')}</label>
        <select id="w" value={s.center ? 'c' : s.windowRank} onChange={e => e.target.value !== 'c' && toWindow(+e.target.value)}>
          {(a?.windows || []).map((w: any) => <option key={w.rank} value={w.rank}>{w.rank + 1}. {w.label} (≈ {nf(w.pop || 0)} kişi)</option>)}
          {s.center && <option value="c">{t('ilce.picked')}</option>}
        </select>
        {ov.data && centre && <div className="mini">
          <MapView bbox={ov.data.bbox} boundary={ov.data.boundary} frame={grid?.bbox ?? frame} panel={false} numbers={false} height={210}
            pins={[...(a?.windows || []).map((w: any) => ({ lonlat: w.center as [number, number], kind: 'ghost' as const, label: String(w.rank + 1) })),
              ...(s.center ? [{ lonlat: s.center, kind: 'cur' as const, label: '·' }] : [])]}
            onClick={toPlace} />
        </div>}
        <p className="hint">{t('ilce.winHint')}</p>
        <label htmlFor="m">{t('ilce.mahSrc')}</label>
        <select id="m" value={s.mahSrc} onChange={e => s.set({ mahSrc: e.target.value as any })}>
          <option value="seffaf">{t('ilce.mahSeffaf')}</option><option value="osm">{t('ilce.mahOsm')}</option>
        </select>
        <h3>{t('ilce.cell')}</h3>
        <div className="segbtn" role="radiogroup" aria-label={t('ilce.cell')}>
          {sizes.map(m => <button key={m} role="radio" aria-checked={s.cellM === m} aria-pressed={s.cellM === m} className="btn sm" onClick={() => s.set({ cellM: m })}>{m} m</button>)}
        </div>
        <p className="hint" aria-live="polite">{isFetching ? t('app.loading') : grid ? t('ilce.cellHint', { n: nf(grid.counts.inside), e: nf(grid.counts.inside - grid.counts.eligible) }) : ''}</p>
        <h3>{t('ilce.cfg')}</h3>
        <pre className="cfg">{cfg.map(([k, v, src]) => `${k}: ${v}${src ? '  [' + src + ']' : ''}`).join('\n')}</pre>
        <p><a className="btn primary" href="#veri">{t('ilce.go')}</a></p>
      </Card>
      <div>
        <div className="row wrap">
          <button className="btn sm" aria-pressed={move} onClick={() => setMove(!move)}>{t('ilce.move')}</button>
          {move && <span className="hint">{t('ilce.moveHint')}</span>}
          <button className="btn sm" aria-pressed={!!draft} onClick={() => (draft ? finish() : (setDraft([]), setMove(false)))}>{draft ? t('ilce.drawDone') : t('ilce.draw')}</button>
          {draft && draft.length > 0 && <button className="btn sm" onClick={() => setDraft(draft.slice(0, -1))}>{t('ilce.drawUndo')}</button>}
          {!draft && s.area.length > 0 && <button className="btn sm" onClick={() => s.set({ area: [] })}>{t('ilce.drawClear')}</button>}
          {draft && <span className="hint">{t('ilce.drawHint')}</span>}
          {!draft && s.area.length > 2 && <span className="hint" role="status">{t('ilce.areaPicked', { a: fmtArea(areaM2(s.area)) })}</span>}
        </div>
        {ov.data && <MapView bbox={frame ?? ov.data.bbox} frame={frame} boundary={ov.data.boundary} grid={grid} showMask={false} gridLines busy={isFetching}
          layers={['stations', 'neighbourhoods']} pins={pins} height={560}
          cellLabel={i => grid ? `Kare ${cellName(i, grid.nx)}${grid.names[grid.mah[i] - 1] ? ' · ' + grid.names[grid.mah[i] - 1] : ''}` : ''}
          draft={draft ?? undefined} onClick={draft ? (ll => setDraft(d => [...(d || []), ll])) : move ? toPlace : undefined} />}
        <Legend stations layers={['neighbourhoods']} />
        <Card title={t('ilce.layers')}>
          <ErrorBox error={fr.error} />
          <table className="tbl"><thead><tr><th>{t('veri.layer')}</th><th>{t('veri.date')}</th><th>{t('veri.status')}</th></tr></thead>
            <tbody>{(fr.data?.rows || []).map((r: any) => <tr key={r.layer}><td>{r.layer}<br /><small className="hint">{t('ilce.licence')}: {r.licence}</small></td><td>{r.date}</td>
              <td><span className={'st ' + r.status}>{t('veri.status.' + r.status)}</span>{r.approx && <span className="tag">≈ yaklaşık</span>}</td></tr>)}</tbody></table>
          <button className="btn sm" disabled={!adm || refresh.isPending} onClick={() => refresh.mutate()}>{t('ilce.epdk')}</button>
          <p className="hint">{adm ? t('ilce.epdkAdmin') : t('ilce.epdkNeedAdmin')}</p>
          {jq.data && jq.data.status !== 'done' && <Progress value={jq.data.progress} />}
          {jq.data?.status === 'done' && <pre className="small">{jq.data.result?.stdout}</pre>}
          <ErrorBox error={refresh.error} />
        </Card>
      </div>
    </div>
  );
}
