import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { Card, ErrorBox } from '../components/ui';
import { OperatorView } from '../components/Recommend';
import { RentBox, SocioBox, sesOf, useDistrictName, useSes } from '../components/Socio';
import { t } from '../i18n';
import { CRITERIA, cellAreaLabel } from '../lib/criteria';
import { cellLonLat, cellName, effective, useCriteria, useGrid, useGroup, useScores } from '../lib/hooks';
import { LEVELS, MAX_COUNT, clampCount, levelWeights, levelsFromWeights, pct } from '../lib/levels';
import { keepsGrid } from '../lib/area';
import { useDebounced } from '../lib/useDebounced';
import { boxAround } from '../lib/geo';
import MapView, { SCORE_RAMP } from '../map/MapView';
import { useApp, type Level } from '../store/app';

const RADII = [500, 1000, 2000];
const km = (m: number) => (m >= 1000 ? `${m / 1000} km` : `${m} m`);

/** #75, #96: importance + suitability + plan on one screen. Levels recolour the map at once (browser);
 *  the suggestions follow every change through POST /yer-sec, which stores nothing; only
 *  "Planı kaydet" creates a plan (POST /plans { yer_sec }). */
export default function YerSec() {
  const s = useApp();
  const { color } = useCriteria();
  const qc = useQueryClient();
  const ys = s.ys;
  const setYs = (p: Partial<typeof ys>) => s.set({ ys: { ...useApp.getState().ys, ...p } });
  const { grid, error, isLoading } = useGrid();
  const { sc } = useScores(grid);
  const group = useGroup();
  const sesHere = sesOf(useSes().data, useDistrictName());
  const [q, setQ] = useState(ys.cellId);
  const [focus, setFocus] = useState<{ i: number; k: number } | undefined>();
  // a district, window or size change clears the cell (#91), so a new grid id here means only its data
  // changed (ignored stations, neighbourhood source): the chosen cell is the same place and stays (#90)
  const cell = ys.cell != null && grid && ys.gridId != null && ys.cell < grid.n ? ys.cell : null;
  useEffect(() => { if (grid && cell != null && ys.gridId !== grid.id) setYs({ gridId: grid.id }); }, [grid?.id, cell]);

  const search = useQuery({ queryKey: ['cellsearch', grid?.id, q], enabled: !!grid && q.trim().length >= 2 && q !== ys.cellId,
    queryFn: () => api(`/cells/search?grid_id=${encodeURIComponent(grid!.id)}&q=${encodeURIComponent(q.trim())}`) });

  const body = grid && cell != null ? { grid_id: grid.id, cell_id: String(cell), radius_m: ys.radius, count: ys.count,
    ...(ys.levels ? { levels: ys.levels } : { weights: effective(s.weights, grid.available) }) } : null;
  const key = body ? JSON.stringify(body) : '';
  const sent = useDebounced(key, 300);
  // the old list stays (dimmed) while the next one loads, but not one of another work window
  const runKey = ['yersec', s.district, s.windowRank, s.cellM, s.center, sent];
  const run = useQuery({ queryKey: runKey, enabled: !!body && !!sent, retry: false,
    queryFn: ({ signal }) => api('/yer-sec', { body: JSON.parse(sent), signal }),
    placeholderData: (prev: any, q) => (q && keepsGrid(q.queryKey, runKey) ? prev : undefined) });
  const busy = !!body && (sent !== key || run.isFetching);
  const [count, setCount] = useState(String(ys.count));
  const typeCount = (v: string) => { setCount(v); if (String(clampCount(v, ys.count)) === v) setYs({ count: +v }); };
  const fixCount = () => { const n = clampCount(count, ys.count); setCount(String(n)); setYs({ count: n }); };
  const save = useMutation({
    mutationFn: (k: string) => api('/plans', { body: { grid_id: grid!.id, weights: effective(s.weights, grid!.available), weight_src: ys.levels ? 'slider' : 'ahp', yer_sec: JSON.parse(k) } }),
    onSuccess: (r, k) => { s.set({ planId: r.id, selSeq: 0, trustJob: null }); setYs({ savedKey: k }); s.say(t('ys.saved', { code: r.code })); qc.invalidateQueries({ queryKey: ['plans'] }); },
  });
  const savedKey = ys.savedKey ?? '';
  const pickCell = (i: number) => {
    if (!grid || !grid.inside[i]) return;
    const m = grid.names[grid.mah[i] - 1] || '';
    setYs({ cell: i, cellId: cellName(i, grid.nx), mahalle: m, gridId: grid.id });
    setQ(cellName(i, grid.nx));
  };
  const setLevel = (k: string, v: Level) => {
    const base = ys.levels ?? levelsFromWeights(s.weights);
    const levels = { ...base, [k]: v };
    setYs({ levels });
    s.set({ weights: levelWeights(levels), weightSrc: 'levels' });
  };
  const reset = () => { setYs({ levels: null }); if (group.data) s.set({ weights: group.data.weights, weightSrc: 'ahp' }); };
  const r = body ? run.data : undefined;
  const S: any[] = r?.suggestions || [];
  const center = cell != null && grid ? cellLonLat(grid, cell) : null;
  const view = useMemo(() => (center ? boxAround(center, Math.max(1.2, ys.radius / 1000 * 1.35)) : grid?.bbox), [center?.join(','), ys.radius, grid?.bbox?.join(',')]);
  if (isLoading) return <p>{t('app.loading')}</p>;
  if (!grid || !sc) return <ErrorBox error={error} />;
  const w = s.weights;
  const shown = ys.levels ?? levelsFromWeights(w);
  const chips = cell == null ? [] : [
    [!!grid.el[cell], 'eligible', 'notEligible'], [grid.mask[cell] !== 3, 'slope', 'slopeBad'], [grid.mask[cell] === 0, 'excluded', 'excludedBad'],
  ] as [boolean, string, string][];
  return (
    <div className="y3">
      <Card className="ys-left" panel="yersec.left" name={t('panel.choices')}>
        <div className="headrow"><h2>{t('ys.title')}</h2><span className="hint">{t('ys.sub')}</span></div>
        <div className="headrow"><h3><span className="num">1</span>{t('ys.s1')}</h3>
          <button className="link" onClick={reset} disabled={!ys.levels}>{t('ys.default')}</button></div>
        <p className="hint">{ys.levels ? t('ys.s1hint') : t('ys.defaultHint')}</p>
        <table className="levels"><tbody>{CRITERIA.map((k, q) => <tr key={k}>
          <td><i className="dot" style={{ background: color[k] }} /> {t('crit.' + k)}</td>
          <td className="lvcell"><input type="range" className={ys.levels ? 'lv' : 'lv auto'} min={0} max={LEVELS.length - 1} step={1}
            value={LEVELS.indexOf(shown[k])} aria-label={t('crit.' + k)} aria-valuetext={`${t('crit.' + k)}: ${t('ys.lv.' + shown[k])}`}
            onChange={e => setLevel(k, LEVELS[+e.target.value])} />
            <div className="lvs" aria-hidden="true">{LEVELS.map(v => <span key={v} className={shown[k] === v ? 'on' : ''}>{t('ys.lv.' + v)}</span>)}</div></td>
          <td className="pct">{pct(w[q])}</td></tr>)}</tbody></table>

        <h3><span className="num">2</span>{t('ys.s2')}</h3>
        <label htmlFor="cellq" className="sr-only">{t('ys.search')}</label>
        <input id="cellq" type="search" placeholder={t('ys.searchPh')} value={q} onChange={e => setQ(e.target.value)} aria-describedby="cellqh" />
        <p className="hint" id="cellqh">{t('ys.orClick')}</p>
        {search.data && q !== ys.cellId && <ul className="hits">{search.data.length ? search.data.map((h: any) => (
          <li key={h.cell}><button className="link" onClick={() => { pickCell(h.cell); setFocus({ i: h.cell, k: Date.now() }); }}>{h.cell_id} · {h.mahalle}</button></li>))
          : <li className="hint">{t('ys.noHit')}</li>}</ul>}
        {cell != null && <div className="cellcard">
          <div className="headrow"><b>{t('ys.cellTitle', { m: ys.mahalle ? ys.mahalle + ' · ' : '', c: ys.cellId })}</b>
            <span className="score">{r?.cell?.index === cell ? r.cell.score : Math.max(0, Math.round(sc[cell]))}</span></div>
          <div className="headrow hint"><span>{cellAreaLabel(grid.cellM)}</span><span>{t('ys.scoreOf')}</span></div>
          {r?.cell?.index === cell && !r.cell.suitable && <p className="warn">{t('ys.unsuitable', { why: r.cell.reasons.join(' · ') })}</p>}
          <div className="chips">{chips.map(([ok, a, b]) => <span key={a} className={'ychip ' + (ok ? 'ok' : 'bad')}>{ok ? '✓ ' + t('ys.chip.' + a) : '✗ ' + t('ys.chip.' + b)}</span>)}</div>
        </div>}

        <details className="socioacc">
          <summary>{t('socio.summary')}{sesHere && <span className="hint"> · {t('socio.summaryOf', { d: sesHere.district, v: sesHere.score.toLocaleString('tr-TR', { maximumFractionDigits: 1 }) })}</span>}</summary>
          <div><p className="hint">{t('socio.whyNoSlider')}</p><SocioBox /><RentBox /></div>
        </details>

        <h3><span className="num">3</span>{t('ys.s3')}</h3>
        <div className="headrow"><span>{t('ys.radius')}</span>
          <label className="inline">{t('ys.count')} <input type="number" className="count" inputMode="numeric" min={1} max={MAX_COUNT} value={count}
            onChange={e => typeCount(e.target.value)} onBlur={fixCount} onKeyDown={e => { if (e.key === 'Enter') fixCount(); }} /></label></div>
        <div className="seg wide" role="radiogroup" aria-label={t('ys.radius')}>{RADII.map(m => (
          <button key={m} role="radio" aria-checked={ys.radius === m} onClick={() => setYs({ radius: m })}>{km(m)}</button>))}</div>
        <p className="hint">{t('ys.spacing', { m: 300 })}{r?.min_score != null && ' ' + t('ys.threshold', { m: r.min_score })}</p>
        <div className="foot">
          <a className="btn" href="#veri">← {t('nav.veri')}</a>
        </div>
        {cell == null && <p className="hint">{t('ys.pickFirst')}</p>}
      </Card>

      <div className="ys-map">
        <MapView bbox={view as any} grid={grid} values={sc} selected={cell} onCell={pickCell} focus={focus} layers={['stations']} height={680}
          cellLabel={i => grid.mask[i] ? t('uyg.cellMasked', { name: cellName(i, grid.nx), why: t('mask.' + grid.mask[i]) }) : t('uyg.cell', { name: cellName(i, grid.nx), score: Math.round(sc[i]) })}
          circles={center ? [{ lonlat: center, km: ys.radius / 1000 }] : []}
          rings={S.map(x => ({ lonlat: x.lonlat, km: 0.15 }))}
          lines={center ? S.map(x => [center, x.lonlat] as [[number, number], [number, number]]) : []}
          pins={S.map(x => ({ lonlat: x.lonlat, kind: 'sug' as const, label: String(x.rank) }))} />
        <div className="legend inline"><b>Puan 0–100</b><span className="ramp">{SCORE_RAMP.map(c => <i key={c} style={{ background: c }} />)}</span>
          <span className="sw"><i className="dot" style={{ background: '#1F3A8A' }} />{t('ys.legend.sug')}</span>
          <span className="sw"><i className="box" />{t('ys.legend.cell')}</span>
          <span className="sw"><i className="ring" />{t('ys.legend.ring')}</span></div>
      </div>

      <Card className="ys-right" panel="yersec.right" name={t('panel.suggestions')}>
        <div className="headrow"><h2>{t('ys.list', { n: S.length })}</h2><span className="hint">{t('ys.listSub')}</span></div>
        <ErrorBox error={run.error} />
        {r?.status === 'empty' && <p className="warn">{r.reason}</p>}
        {r && !r.cell.suitable && <p className="warn">{t('ys.pickOut', { c: r.cell.id, why: r.cell.reasons.join(' · ') })}</p>}
        {r?.status === 'ok' && r.notes?.map((n: string) => <p key={n} className="hint">{n}</p>)}
        <ol className={busy ? 'sugs busy' : 'sugs'} aria-busy={busy}>{S.map(x => <li key={x.rank}><button className="sug" onClick={() => setFocus({ i: x.cell, k: Date.now() })}>
          <span className="badge">{x.rank}</span>
          <span className="body"><b>{x.mahalle || x.cell_id}</b>{x.is_pick && <span className="pill pickb">{t('ys.pick')}</span>}<br />
            <span className="hint">{t('ys.row', { d: x.dist_m })} · <b className={x.charger.type === 'DC' ? 'dc' : 'ac'}>{x.charger.type} {x.charger.kw} kW</b> · {x.wait_place ? `${t('wait.' + x.wait_place.kind)} ${x.wait_place.dist_m} m` : t('ys.wait.none')}</span></span>
          <span className="score">{x.score}</span></button></li>)}</ol>
        {r?.operator_view && <OperatorView ov={r.operator_view} />}
        <div className="foot">
          <button className="btn" disabled={!S.length || busy || save.isPending || savedKey === key} onClick={() => save.mutate(key)}>{t('ys.save')}</button>
          <a className={'btn primary' + (savedKey === key ? '' : ' off')} aria-disabled={savedKey !== key} href="#gerekce"
            onClick={e => { if (savedKey !== key) e.preventDefault(); else s.set({ selSeq: 0 }); }}>{t('ys.toCard')}</a>
        </div>
        <ErrorBox error={save.error} />
      </Card>
    </div>
  );
}
