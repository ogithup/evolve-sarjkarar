import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { t } from '../i18n';
import { areaM2, centroid, fmtArea, type LL } from '../lib/geo';
import { useApp, type Invest } from '../store/app';
import { Card, ErrorBox } from './ui';

function Seg<T extends string | number>(p: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <><h4>{p.label}</h4><div className="segbtn wrap" role="radiogroup" aria-label={p.label}>
    {p.options.map(([v, text]) => <button key={v} type="button" role="radio" aria-checked={p.value === v} className="btn sm" onClick={() => p.onChange(v)}>{text}</button>)}
  </div></>;
}

/** Screen 5: what the investor wants (ONB-07, 16, 18, 19) and the pinpoint suggestions of POST /advise (ONB-17). */
export function InvestCard(p: { gridId: string; center: LL; onResult: (r: any) => void }) {
  const s = useApp();
  const v = s.invest;
  const set = (x: Partial<Invest>) => s.set({ invest: { ...v, ...x } });
  const run = useMutation({
    mutationFn: () => api('/advise', { body: { grid_id: p.gridId, center: s.area.length > 2 ? centroid(s.area) : p.center,
      radius_m: s.radius || 5000,
      budget_min: v.budgetMin ? Number(v.budgetMin) : undefined,
      budget_max: v.budgetMax ? Number(v.budgetMax) : undefined,
      type: v.type, ...(s.area.length > 2 ? { polygon: s.area } : {}) } }),
    onSuccess: p.onResult,
  });
  const res = run.data;
  return <Card title={t('inv.title')}>
    <p className="hint">{t('inv.hint')}</p>
    <h4>{t('inv.region')}</h4>
    <p>{s.area.length > 2 ? t('inv.drawn', { a: fmtArea(areaM2(s.area)) }) : t('inv.window')} · <a href="#ilce">{t('inv.change')}</a></p>
    <Seg label={t('inv.site')} value={v.site} onChange={x => set({ site: x })} options={[['rent', t('inv.site.rent')], ['buy', t('inv.site.buy')], ['have', t('inv.site.have')]]} />
    <h4>{t('inv.budget')}</h4>
    <div className="row"><input type="number" min={0} aria-label={t('inv.budget') + ' ' + t('inv.min')} placeholder={t('inv.min')} value={v.budgetMin} onChange={e => set({ budgetMin: e.target.value })} />
      <input type="number" min={0} aria-label={t('inv.budget') + ' ' + t('inv.max')} placeholder={t('inv.max')} value={v.budgetMax} onChange={e => set({ budgetMax: e.target.value })} /></div>
    <Seg label={t('inv.count')} value={s.k <= 3 ? s.k : 10} onChange={x => s.set({ k: x, locks: s.locks.slice(0, x) })} options={[[1, '1'], [2, '2'], [3, '3'], [10, '5–20']]} />
    <Seg label={t('inv.type')} value={v.type} onChange={x => set({ type: x })} options={[['ac', t('inv.type.ac')], ['dc', t('inv.type.dc')], ['auto', t('inv.type.auto')]]} />
    <Seg label={t('adv.radius')} value={s.radius} onChange={x => s.set({ radius: x })} options={[[500, '500 m'], [1000, '1 km'], [2000, '2 km'], [0, t('adv.all')]]} />
    <button className="btn primary" disabled={run.isPending} onClick={() => run.mutate()}>{t('adv.run')}</button>
    <ErrorBox error={run.error} />
    {res && <div aria-live="polite">
      <h4>{t('adv.title')}</h4>
      {res.status === 'stub' && <p className="warn">{t('adv.stub')}</p>}
      {res.status !== 'stub' && !res.suggestions?.length && <p>{t('adv.none')}</p>}
      <ol>{(res.suggestions || []).map((q: any, i: number) => <li key={i}><b>{q.name || q.cell}</b>
        {q.distance_m != null && ` · ${q.distance_m} m`}{q.score != null && ` · ${Math.round(q.score)} puan`}</li>)}</ol>
      {res.better_outside && <div className="warn"><b>{t('adv.outside')}</b><br />{res.better_outside.why}</div>}
      {res.suggestions?.length > 0 && <a className="btn" href="#gerekce">{t('adv.openCard')}</a>}
    </div>}
  </Card>;
}

/** Candidate parking / parcel polygons for the map (empty until the data side loads them). */
export function useParking(bbox: [number, number, number, number] | undefined) {
  return useQuery({ queryKey: ['parking', bbox?.join(',')], enabled: !!bbox, queryFn: () => api('/layers/parking_sites?bbox=' + bbox!.join(',')) });
}
