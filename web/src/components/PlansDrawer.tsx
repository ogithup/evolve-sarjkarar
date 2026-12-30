import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import { t } from '../i18n';
import { STATES, firstText, inTab, isNew, newCount, openSaved, radiusText, stateCounts, stateOf, tiltText, usePlansDrawer, when, yerSecPatch,
  type PlanCard, type PlanState, type Tab } from '../lib/plans';
import { useDebounced } from '../lib/useDebounced';
import { useApp } from '../store/app';
import { ErrorBox } from './ui';

const usePlans = () => useQuery<PlanCard[]>({ queryKey: ['plans'], queryFn: () => api('/plans') });
const ysOnly = (list: PlanCard[] | undefined) => (list || []).filter(p => p.yer_sec);

/** ★ of one plan for the caller: PUT / DELETE /plans/{id}/mark. */
export function useStar() {
  const qc = useQueryClient(), say = useApp(s => s.say);
  return useMutation({
    mutationFn: (p: { id: number; code: string; saved: boolean }) => api(`/plans/${p.id}/mark`, { method: p.saved ? 'DELETE' : 'PUT' }),
    onSuccess: (r: any, p) => {
      qc.setQueryData(['plan', p.id], (old: any) => (old ? { ...old, saved: r.saved } : old));
      qc.invalidateQueries({ queryKey: ['plans'] });
      say(t(r.saved ? 'pl.starred' : 'pl.unstarred', { c: p.code }));
    },
  });
}

/** The button in the top bar: "Planlarım 4" for the analyst, "Planlar · 1 yeni" for the decision maker (#121). */
export function PlansButton() {
  const role = useApp(s => s.role);
  const { open, set } = usePlansDrawer();
  const list = ysOnly(usePlans().data);
  const fresh = newCount(list);
  return <button className="plansbtn" aria-expanded={open} onClick={() => set(!open)}>
    <span aria-hidden="true">🗂</span> {t(role === 'karar' ? 'pl.btnKarar' : 'pl.btn')}
    {role === 'karar' ? fresh > 0 && <span className="plansnew">{t('pl.newN', { n: fresh })}</span> : <span className="plansnum">{list.length}</span>}
  </button>;
}

function First({ p }: { p: PlanCard }) {
  if (!p.first_site) return null;
  const f = firstText(p.first_site);
  return <p className="plfirst">{t('pl.first')} {f.head} <b className={p.first_site.type === 'DC' ? 'dc' : 'ac'}>{p.first_site.type} {p.first_site.kw} kW</b>{f.tail && ' · ' + f.tail}</p>;
}

const where = (p: PlanCard) => [p.district_name, p.yer_sec?.mahalle, p.yer_sec && t('app.planCell', { c: p.yer_sec.cell_id })].filter(Boolean).join(' · ');

/** The list that opens from the right on every screen. Analyst: own plans, search and state filter, "Aç" (read only)
 *  and "Yer seç'te bu ayarlarla aç". Decision maker: Gelenler · Kaydettiklerim · Karar verdiklerim, ☆ Kaydet. */
export function PlansDrawer() {
  const s = useApp();
  const karar = s.role === 'karar';
  const { open, set } = usePlansDrawer();
  const [text, setText] = useState('');
  const [state, setState] = useState<PlanState | null>(null);
  const [tab, setTab] = useState<Tab>('gelen');
  const q = useDebounced(text.trim(), 300);
  const all = ysOnly(usePlans().data);
  const found = useQuery<PlanCard[]>({ queryKey: ['plans', 'find', q], enabled: open && !!q, placeholderData: keepPreviousData,
    queryFn: () => api('/plans?q=' + encodeURIComponent(q)) });
  const areas = useQuery<any[]>({ queryKey: ['areas'], queryFn: () => api('/areas'), enabled: open && !karar });
  const star = useStar();
  if (!open) return null;
  const base = q ? ysOnly(found.data) : all;
  const shown = karar ? base.filter(p => inTab(p, tab)) : state ? base.filter(p => stateOf(p) === state) : base;
  const cnt = stateCounts(base);
  const close = () => set(false);
  const openPlan = (p: PlanCard) => {
    s.set(karar ? { karPlanId: p.id, planId: p.id, selSeq: 0 } : openSaved(p.id));
    close();
    location.hash = '#guven';
  };
  const again = (p: PlanCard) => { s.set(yerSecPatch(p, areas.data)); close(); location.hash = '#yersec'; s.say(t('pl.againDone', { c: p.code })); };
  return <aside className="plans" role="dialog" aria-label={t(karar ? 'pl.titleKarar' : 'pl.title')}>
    <div className="headrow"><h2>{t(karar ? 'pl.titleKarar' : 'pl.title')}</h2><button className="link" onClick={close}>{t('pl.close')} ×</button></div>
    {karar && <div className="pltabs" role="tablist">{(['gelen', 'kayit', 'karar'] as const).map(k =>
      <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{t('pl.tab.' + k)}
        <span className={'n' + (k === 'gelen' && newCount(base) ? ' new' : '')}>{base.filter(p => inTab(p, k)).length}</span></button>)}</div>}
    <p className="hint">{t(karar ? 'pl.hint.' + tab : 'pl.hint')}</p>
    <label className="sr-only" htmlFor="plq">{t('pl.search')}</label>
    <input id="plq" className="plq" type="search" value={text} placeholder={t(karar ? 'pl.searchKarar' : 'pl.search')} onChange={e => setText(e.target.value)} />
    {!karar && <div className="plchips" role="radiogroup" aria-label={t('pl.state')}>
      <button role="radio" aria-checked={state == null} onClick={() => setState(null)}>{t('pl.all')} {base.length}</button>
      {STATES.map(k => <button key={k} role="radio" aria-checked={state === k} onClick={() => setState(k)}>{t('pl.st.' + k)} {cnt[k]}</button>)}</div>}
    <ErrorBox error={found.error || star.error} />
    {shown.length === 0 && <p className="hint">{t(q ? 'pl.none.q' : karar ? 'pl.none.' + tab : 'pl.none')}</p>}
    <ul className="plist">{shown.map(p => { const st = stateOf(p), rv = p.review || {}; return <li key={p.id} className={karar && isNew(p) ? 'new' : ''}>
      <div className="headrow"><span><b className="code">{p.code}</b> <span className="hint">· {karar && rv.at ? t('pl.sentAt', { at: when(rv.at) }) : when(p.created_at)}</span></span>
        {karar && st === 'gonderildi' ? <span className={'pill ' + (isNew(p) ? 'plnew' : 'plseen')}>{t(isNew(p) ? 'pl.new' : 'pl.seen')}</span>
          : <span className={'pill plst ' + st}>{t(karar && st === 'onaylandi' ? 'pl.youOk' : karar && st === 'geri_gonderildi' ? 'pl.youBack' : 'go.status.' + st)}</span>}</div>
      <p className="hint">{where(p)}{karar && p.created_by_alias && <> · <b>{p.created_by_alias}</b></>}</p>
      {p.yer_sec && <p className="hint">{t('pl.radius', { r: radiusText(p.yer_sec.radius_m) })} · {t('gv.s1n', { n: p.picks.length })}{!karar && p.tilt && ' · ' + t('pl.tilt', { v: tiltText(p.tilt) })}</p>}
      <First p={p} />
      {!karar && st === 'gonderildi' && rv.at && <p className="hint">{t('pl.waiting', { at: when(rv.at) })}</p>}
      {!karar && p.data_changed && <p className="hint">{t('pl.changed')}</p>}
      {st === 'geri_gonderildi' && rv.reason && <p className="plreason">{t(karar ? 'pl.yourReason' : 'pl.reason')} {rv.reason}</p>}
      {karar && st === 'onaylandi' && rv.reason && <p className="plnote">{t('pl.yourReason')} {rv.reason}</p>}
      {karar && st === 'gonderildi' && <p className="plnote clamp">{t('pl.analystNote')} {rv.note || t('go.bellNoNote')}</p>}
      {karar && p.my_note && <p className="plmine">{t('pl.myNote')} {p.my_note}</p>}
      <div className="row wrap">
        <button className="btn green sm" onClick={() => openPlan(p)}>{t('pl.open')}</button>
        {!karar && <button className="btn sm" onClick={() => again(p)}>{t('pl.again')}</button>}
        {karar && <button className={'btn sm star' + (p.saved ? ' on' : '')} aria-pressed={!!p.saved} disabled={star.isPending}
          onClick={() => star.mutate({ id: p.id, code: p.code, saved: !!p.saved })}>{t(p.saved ? (tab === 'kayit' ? 'pl.unstar' : 'pl.starOn') : 'pl.star')}</button>}
      </div></li>; })}</ul>
  </aside>;
}

/** Analyst: the yellow strip over the map while a saved plan from Planlarım is open (read only). The Yer seç work
 *  stays as it is; the three buttons lead back to the list, to Yer seç with the plan's settings, or to that work. */
export function SavedStrip({ plan }: { plan: PlanCard | null }) {
  const s = useApp();
  const { set } = usePlansDrawer();
  const areas = useQuery<any[]>({ queryKey: ['areas'], queryFn: () => api('/areas'), enabled: !!plan });
  if (s.role !== 'analist' || !plan || s.viewPlanId !== plan.id) return null;
  return <div className="fp plstrip" role="status">
    <p><b>📂 {t('pl.strip', { c: plan.code })}</b> · {t('pl.stripSaved', { at: when(plan.created_at) })} · {t('go.status.' + stateOf(plan))}</p>
    <p className="hint">{t('pl.stripKeep')} {t(plan.data_changed ? 'pl.stripChanged' : 'pl.stripSame')}</p>
    <div className="row wrap">
      <button className="btn sm" onClick={() => set(true)}>← {t('pl.backList')}</button>
      <button className="btn sm" onClick={() => { s.set(yerSecPatch(plan, areas.data)); location.hash = '#yersec'; s.say(t('pl.againDone', { c: plan.code })); }}>{t('pl.again')}</button>
      <button className="btn sm" onClick={() => { s.set({ viewPlanId: null, selSeq: 0 }); location.hash = '#yersec'; }}>{t('pl.backWork')}</button>
    </div></div>;
}
