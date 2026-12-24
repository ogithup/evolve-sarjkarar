import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { LayerChecks, LAYERS } from '../components/LayerChecks';
import { ErrorBox, Progress } from '../components/ui';
import { OtherFold } from '../components/VeriLegend';
import { nf, t } from '../i18n';
import { areaM2, fmtArea, type LL } from '../lib/geo';
import { cellName, useGrid, useJob } from '../lib/hooks';
import MapView, { LAYER_COLORS, NEIGH_COLOR } from '../map/MapView';
import { usePanel } from '../lib/panels';
import { useApp } from '../store/app';

// work window of the demo: 6.4 x 5.2 km around the window centre (used until the server grid is there)
function windowBox(c: [number, number]): [number, number, number, number] {
  const dLat = 2.6 / 111.32, dLon = 3.2 / (111.32 * Math.cos(c[1] * Math.PI / 180));
  return [c[0] - dLon, c[1] - dLat, c[0] + dLon, c[1] + dLat];
}
const wide = () => typeof innerWidth === 'number' && innerWidth > 900;
const Stat = (p: { v: string | number; l: string }) => <div className="fp-stat"><b>{p.v}</b><span>{p.l}</span></div>;

/** Screen 1: the map fills the page; district and window on the left, basemap, layers and sources on the right. */
export default function Ilce() {
  const s = useApp();
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api('/areas') });
  const ov = useQuery({ queryKey: ['overview', s.district], queryFn: () => api(`/areas/${s.district}/overview`) });
  const fr = useQuery({ queryKey: ['fresh'], queryFn: () => api('/layers/freshness') });
  const a = areas.data?.[s.district];
  const { grid, isFetching } = useGrid();
  const [move, setMove] = useState(false);
  const [draft, setDraft] = useState<LL[] | null>(null);    // region being drawn; null = not drawing
  const [leftOff, flipLeft] = usePanel('ilce.left');
  const [layersOpen, setLayersOpen] = useState(false);
  const [sources, setSources] = useState(false);
  const [mahOn, setMahOn] = useState(true);                 // neighbourhood borders are on here unless switched off
  const [pad] = useState(() => (wide() ? { top: 70, bottom: 70, left: 356, right: 260 } : { top: 20, bottom: 20, left: 20, right: 20 }));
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

  const cfg = [
    ['ilce', `${a?.name ?? ''}, Ankara`, ''],
    ['pencere', centre ? `${centre[1].toFixed(4)}, ${centre[0].toFixed(4)}` : '', ''],
    ['kare', `${s.cellM} m`, ''],
    ['k', String(s.k), t('ilce.src.user')],
    ['d_min', `${String(s.dmin).replace('.', ',')} km`, t('ilce.src.project')],
    ['eğim_sınırı', '%15', t('ilce.src.lit')],
  ];
  const checked = (l: string) => (l === 'neighbourhoods' ? mahOn : s.lay.includes(l));
  const toggle = (l: string, on: boolean) => {
    if (l === 'neighbourhoods') setMahOn(on);
    s.set({ lay: on && l !== 'neighbourhoods' ? [...s.lay, l] : s.lay.filter(x => x !== l) });
  };
  const nOpen = LAYERS.filter(checked).length;
  const rows: any[] = fr.data?.rows || [];

  return (
    <div className="vscreen ilce">
      <h1 className="sr-only">{t('ilce.title')}</h1>
      {ov.data && <MapView bbox={frame ?? ov.data.bbox} frame={frame} boundary={ov.data.boundary} grid={grid} showMask={false} gridLines busy={isFetching}
        layers={mahOn ? ['neighbourhoods'] : []} pins={pins} height="100%" pad={pad}
        cellLabel={i => grid ? `Kare ${cellName(i, grid.nx)}${grid.names[grid.mah[i] - 1] ? ' · ' + grid.names[grid.mah[i] - 1] : ''}` : ''}
        draft={draft ?? undefined} onClick={draft ? (ll => setDraft(d => [...(d || []), ll])) : move ? toPlace : undefined}
        floating={{
          screen: 'ilce', hideCards: sources,
          extra: <button type="button" className="fp-more" aria-expanded={layersOpen} onClick={() => setLayersOpen(!layersOpen)}>
            <span>{layersOpen ? '▾' : '▸'} {t('veri.layers')}</span><small>{t('veri.nOpen', { n: nOpen, t: LAYERS.length })}</small></button>,
          side: <button type="button" className="fp fp-datab" onClick={() => setSources(true)}>☰ {t('ilce.sources', { n: rows.length })}</button>,
        }} />}

      <div className="fp-top">
        <div className="fp" role="toolbar" aria-label={t('ilce.windowTools')}>
          <button className="btn sm" aria-pressed={move} onClick={() => setMove(!move)}>✥ {t('ilce.move')}</button>
          <button className="btn sm" aria-pressed={!!draft} onClick={() => (draft ? finish() : (setDraft([]), setMove(false)))}>✎ {draft ? t('ilce.drawDone') : t('ilce.draw')}</button>
          {draft && draft.length > 0 && <button className="btn sm" onClick={() => setDraft(draft.slice(0, -1))}>↶ {t('ilce.drawUndo')}</button>}
          {!draft && s.area.length > 0 && <button className="btn sm" onClick={() => s.set({ area: [] })}>{t('ilce.drawClear')}</button>}
          {move && <span className="hint">{t('ilce.moveHint')}</span>}
          {draft && <span className="hint">{t('ilce.drawHint')}</span>}
          {!draft && s.area.length > 2 && <span className="hint" role="status">{t('ilce.areaPicked', { a: fmtArea(areaM2(s.area)) })}</span>}
        </div>
      </div>

      {leftOff && <button className="fp fp-show" onClick={flipLeft}>{t('ilce.showPanel')}</button>}
      {!leftOff && <aside className="fp fp-left" aria-label={t('ilce.title')}>
        <div className="fp-head"><b>{t('ilce.title')}</b><button className="link" onClick={flipLeft}>{t('veri.hidePanel')}</button></div>
        <ErrorBox error={areas.error} />
        <label htmlFor="d">{t('ilce.pick')}</label>
        <select id="d" value={s.district} onChange={e => s.set({ district: +e.target.value, windowRank: 0, center: null, planId: null, locks: [], bans: [], area: [] })}>
          {(areas.data || []).map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        {a && <>
          <div className="fp-stats">
            <Stat v={nf(a.area_km2 || 0, 1)} l="km²" /><Stat v={nf(a.pop || 0)} l={t('ilce.people')} /><Stat v={a.mahalle} l={t('ilce.nMahalle')} />
            <Stat v={nf(a.sites || 0)} l={t('ilce.sites')} /><Stat v={nf(a.dc_sites || 0)} l={t('ilce.dcSites')} /><Stat v={nf(a.substations || 0)} l={t('ilce.substations')} />
          </div>
          <details className="acc"><summary>{t('ilce.details')}</summary>
            <p className="hint"><b>{a.name}</b>: {nf(a.area_km2 || 0, 1)} km²{a.hgm_km2 ? ` (OSM sınırı; HGM 2026 listesinde ${nf(a.hgm_km2)} km²)` : ''}, ≈ {nf(a.pop || 0)} kişi (WorldPop 2023)
              {a.seffaf_pop ? `, kayıtlı nüfus ${nf(a.seffaf_pop)} (Şeffaf Ankara)` : ''}, {a.mahalle} mahalle, EPDK’da {a.epdk_records} kayıt = {a.sites} yer, {a.dc_sites} tanesi halka açık DC, {a.substations} trafo (OSM)
              {a.ocm != null ? `, ${a.ocm} Open Charge Map kaydı` : ''}.</p>
          </details>
        </>}
        <label htmlFor="w">{t('ilce.window')}</label>
        <select id="w" value={s.center ? 'c' : s.windowRank} onChange={e => e.target.value !== 'c' && toWindow(+e.target.value)}>
          {(a?.windows || []).map((w: any) => <option key={w.rank} value={w.rank}>{w.rank + 1}. {w.label} (≈ {nf(w.pop || 0)} kişi)</option>)}
          {s.center && <option value="c">{t('ilce.picked')}</option>}
        </select>
        {ov.data && centre && <div className="mini">
          <MapView bbox={ov.data.bbox} boundary={ov.data.boundary} frame={grid?.bbox ?? frame} label={t('map.mini')} panel={false} controls={false} height={150}
            pins={[...(a?.windows || []).map((w: any) => ({ lonlat: w.center as [number, number], kind: 'ghost' as const, label: String(w.rank + 1) })),
              ...(s.center ? [{ lonlat: s.center, kind: 'cur' as const, label: '·' }] : [])]}
            onClick={toPlace} />
        </div>}
        <p className="hint">{t('ilce.miniHint')}</p>
        {grid && <>
          <h2 className="sub">{t('ilce.thisWindow')}</h2>
          <div className="fp-stats win">
            <Stat v={nf(grid.counts.eligible)} l={t('ilce.eligible')} /><Stat v={nf(grid.counts.people)} l={t('ilce.people')} /><Stat v={grid.counts.mahalle ?? 0} l={t('ilce.nMahalle')} />
          </div>
        </>}
        <label>{t('ilce.cell')}</label>
        <div className="fp-seg" role="radiogroup" aria-label={t('ilce.cell')}>
          {[50, 100, 250].map(m => <button key={m} role="radio" aria-checked={s.cellM === m} onClick={() => s.set({ cellM: m })}>{m} m</button>)}
        </div>
        <p className="hint" aria-live="polite">{isFetching ? t('app.loading') : grid ? t('ilce.cellHint', { n: nf(grid.counts.inside), e: nf(grid.counts.inside - grid.counts.eligible) }) : ''}</p>
        <label htmlFor="m">{t('ilce.mahSrc')}</label>
        <select id="m" value={s.mahSrc} onChange={e => s.set({ mahSrc: e.target.value as any })}>
          <option value="seffaf">{t('ilce.mahSeffaf')}</option><option value="osm">{t('ilce.mahOsm')}</option>
        </select>
        <details className="acc"><summary>{t('ilce.cfg')}</summary>
          <pre className="cfg">{cfg.map(([k, v, src]) => `${k}: ${v}${src ? '  [' + src + ']' : ''}`).join('\n')}</pre>
        </details>
        <a className="btn primary fp-go" href="#veri">{t('ilce.go')} →</a>
      </aside>}

      {layersOpen && <section className="fp fp-pop" aria-label={t('veri.layers')}>
        <div className="fp-head"><b>{t('veri.layers')}</b><button className="link" onClick={() => setLayersOpen(false)}>{t('veri.close')}</button></div>
        <LayerChecks checked={checked} toggle={toggle} />
        <p className="hint">{t('veri.layersHint')}</p>
      </section>}

      {sources && <section className="fp fp-drawer" aria-label={t('ilce.layers')}>
        <div className="fp-head"><b>{t('ilce.layers')}</b><button className="link" onClick={() => setSources(false)}>{t('veri.close')}</button></div>
        <ErrorBox error={fr.error} />
        <div className="tblwrap"><table className="tbl"><thead><tr><th>{t('veri.layer')}</th><th>{t('veri.licence')}</th><th>{t('veri.date')}</th><th>{t('veri.status')}</th></tr></thead>
          <tbody>{rows.map(r => <tr key={r.layer}><td>{r.layer}</td><td className="hint">{r.licence}</td><td>{r.date}</td>
            <td><span className={'st ' + r.status}>{t('veri.status.' + r.status)}</span>{r.approx && <span className="tag">≈ yaklaşık</span>}</td></tr>)}</tbody></table></div>
        <button className="btn sm" disabled={!adm || refresh.isPending} onClick={() => refresh.mutate()}>{t('ilce.epdk')}</button>
        <p className="hint">{adm ? t('ilce.epdkAdmin') : t('ilce.epdkNeedAdmin')}</p>
        {jq.data && jq.data.status !== 'done' && <Progress value={jq.data.progress} />}
        {jq.data?.status === 'done' && <pre className="small">{jq.data.result?.stdout}</pre>}
        <ErrorBox error={refresh.error} />
      </section>}

      <section className="fp fp-strip ilce-lg" aria-label="Lejant">
        <div className="ilce-keys">
          {(['dc', 'ac', 'private'] as const).map(k => <span key={k}><i style={{ background: LAYER_COLORS[k] }} />{t('legend.' + k)}</span>)}
          <span><i className="big" style={{ background: LAYER_COLORS.dc }} />{t('legend.cluster')}</span>
          {mahOn && <span><u style={{ background: NEIGH_COLOR[s.mahSrc] }} />{t('layers.neighbourhoods')}</span>}
          <span><u style={{ background: '#C0660F' }} />{t('ilce.windowKey')}</span>
        </div>
        <OtherFold id="ilce.other" layers={s.lay} skip={['stations', 'neighbourhoods']} />
      </section>
    </div>
  );
}
