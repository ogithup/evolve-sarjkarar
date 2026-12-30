import type React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from './api/client';
import { t } from './i18n';
import Admin from './screens/Admin';
import Gerekce from './screens/Gerekce';
import Guven from './screens/Guven';
import Ilce from './screens/Ilce';
import Login from './screens/Login';
import Saha from './screens/Saha';
import Veri from './screens/Veri';
import YerSec from './screens/YerSec';
import { FieldBell } from './components/FieldReports';
import { PlansButton, PlansDrawer } from './components/PlansDrawer';
import { cellOf, useGrid, useStartWeights } from './lib/hooks';
import { NOTES } from './lib/notes';
import { pickPlan } from './lib/plans';
import { PERM, useApp, viewFor } from './store/app';

// Five steps for the analyst (24 Dec): İlçe · Veri · Yer seç · Gerekçe kartı · Güven ve onay. The Uzman role and its
// Önemler screen were taken out on 24 Dec; old #onem links open Yer seç.
const SCREENS: Record<string, () => React.ReactElement> = { ilce: Ilce, veri: Veri, yersec: YerSec, gerekce: Gerekce,
  guven: Guven, saha: Saha, admin: Admin };
const ORDER = ['ilce', 'veri', 'yersec', 'gerekce', 'guven', 'saha'];
const OWN_NAV = new Set(['yersec', 'gerekce', 'guven']);


function useHash() {
  const [h, setH] = useState(location.hash.slice(1));
  useEffect(() => { const f = () => setH(location.hash.slice(1)); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return h;
}

function Share({ token }: { token: string }) {
  const s = useApp();
  const q = useQuery({ queryKey: ['share', token], queryFn: () => api('/share/' + token) });
  useEffect(() => { if (q.data) { s.set({ planId: q.data.id, weights: q.data.weights, district: q.data.district_id ?? s.district }); location.hash = '#guven'; } }, [q.data]);
  return <p>{q.error ? String(q.error) : t('app.loading')}</p>;
}

const NOTE_KEY: Record<string, string> = { yersec: 'plan:plan', gerekce: 'plan:gerekce', guven: 'guven:test' };

/** Which district and window the screens are working on; on the Yer seç steps also the chosen cell. */
/** On Gerekçe, Güven and Onay the screen shows a saved plan, so the chip names that plan's cell (#92),
 *  not the choice on Yer seç, which may be a different, unsaved one. */
function PlanChip(p: { view: string }) {
  const planId = useApp(s => s.planId), picked = useApp(s => s.ys.cellId), role = useApp(s => s.role), karPlanId = useApp(s => s.karPlanId);
  const viewPlanId = useApp(s => s.viewPlanId);
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api('/plans') });
  // Gerekçe and Güven ve onay open only plans made on Yer seç (the same choice as the screens make)
  const plan: any = pickPlan(plans.data || [], { role, planId, viewPlanId, karPlanId });
  if (!plan) return null;
  const cell = plan.yer_sec?.cell_id;
  return <a className="selchip" href="#yersec">{t('app.planChip', { p: plan.code, d: plan.district_name })}
    {cell && ' · ' + t('app.planCell', { c: cell })}
    {p.view === 'guven' && <> · {t('gv.s1n', { n: plan.picks.length })}</>}
    {cell && picked && picked !== cell && plan.id !== viewPlanId && <> · {t('app.unsaved')}</>}</a>;
}

function SelectedChip(p: { view: string }) {
  const district = useApp(s => s.district), rank = useApp(s => s.windowRank), center = useApp(s => s.center);
  const ys = useApp(s => s.ys);
  const q = useQuery({ queryKey: ['areas'], queryFn: () => api('/areas') });
  const { grid } = useGrid();
  const area = q.data?.[district];
  // a listed window has its own name; a place picked on the map is named after its neighbourhood
  const mah = center && grid ? grid.names[grid.mah[cellOf(grid, center)] - 1] : '';
  const window = center ? (mah ? t('app.around', { m: mah }) : t('app.picked')) : area?.windows?.[rank]?.label;
  if (!area || !window) return null;
  if (ys.cellId && p.view === 'yersec')
    return <a className="selchip" href="#yersec">{t('app.selectedCell', { d: area.name, m: ys.mahalle ? ys.mahalle + ' · ' : '', c: ys.cellId })}</a>;
  return <a className="selchip" href="#ilce">{t('app.selected', { d: area.name, w: window })}</a>;
}

const when = (d?: string) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)} ${d.slice(11, 16)}` : '');

/** Decision maker (24 Dec): a bell with the plans waiting for a decision; each one shows the analyst's note and opens
 *  the plan on Güven ve onay. */
function Bell() {
  const s = useApp();
  const [open, setOpen] = useState(false);
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api('/plans'), refetchInterval: 30000 });
  const list: any[] = (plans.data || []).filter((q: any) => q.yer_sec && q.review?.state === 'gonderildi')
    .sort((a: any, b: any) => String(b.review.at).localeCompare(String(a.review.at)));
  const go = (id: number) => { s.set({ karPlanId: id, planId: id, selSeq: 0 }); setOpen(false); location.hash = '#guven'; };
  return <div className="bell">
    <button className="bellbtn" aria-expanded={open} aria-label={t('go.bell') + (list.length ? ': ' + t('go.bellN', { n: list.length }) : '')}
      onClick={() => setOpen(!open)}>🔔{list.length > 0 && <span className="bellnum">{list.length}</span>}</button>
    {open && <div className="bellpop" role="dialog" aria-label={t('go.bell')}>
      <strong>{list.length ? t('go.bellN', { n: list.length }) : t('go.bellNone')}</strong>
      <ul>{list.map(q => <li key={q.id}>
        <div className="headrow"><b>{q.code} · {q.district_name}</b><span className="hint">{when(q.review.at)}</span></div>
        <span className="cap">{t('go.bellNote')}</span>
        <p>{q.review.note || <span className="hint">{t('go.bellNoNote')}</span>}</p>
        <button className="btn primary sm" onClick={() => go(q.id)}>{t('go.bellOpen')}</button></li>)}</ul>
    </div>}
  </div>;
}

/** ONB-22: back and next between the steps the role can open. */
function StepNav(p: { allowed: string[]; view: string }) {
  const steps = ORDER.filter(v => p.allowed.includes(v));
  const i = steps.indexOf(p.view);
  if (OWN_NAV.has(p.view)) return null;      // these screens carry their own back / next buttons (mockups v2)
  if (i < 0 || steps.length < 2) return null;
  const name = (v: string) => t('nav.' + v).replace(/^\d+\s*/, '');
  return <nav className="stepnav" aria-label="Adımlar">
    {i > 0 ? <a className="btn" href={'#' + steps[i - 1]}>{t('nav.back', { s: name(steps[i - 1]) })}</a> : <span />}
    {i < steps.length - 1 ? <a className="btn primary" href={'#' + steps[i + 1]}>{t('nav.next', { s: name(steps[i + 1]) })}</a> : <span />}
  </nav>;
}

export default function App() {
  const s = useApp();
  const [notes, setNotes] = useState(false);
  const hash = useHash();
  useStartWeights();
  if (!s.token || !s.role || !PERM[s.role]) return <Login />;   // a role that no longer exists (uzman) logs in again
  const allowed = [...PERM[s.role], ...(s.role === 'yonetici' ? ['admin'] : [])];
  if (hash.startsWith('share/')) return <Share token={hash.slice(6)} />;
  const view = viewFor(hash, allowed);
  const Screen = SCREENS[view];
  const switchRole = async (role: string) => {
    try {
      const r = await api('/auth/login', { body: { pseudonym: s.alias, role, consent_read: true, consent_store: false } });
      s.login(r.token, r.user.role, r.user.pseudonym);
      location.hash = '#' + (PERM[role][0] || 'ilce');
      s.say(t('app.roleSwitched', { role: t('roles.' + role) }));
    } catch (x) { s.say(String((x as Error).message || x)); }
  };
  const list = NOTES[NOTE_KEY[view] || view] || [];
  const del = async () => { const r = await api('/me/data', { method: 'DELETE' }); alert(t('app.deleted', { n: r.deleted_answers })); };
  const full = ['veri', 'ilce', 'yersec', 'gerekce'].includes(view) || (view === 'guven' && s.role !== 'yonetici');   // map-first screens: the page does not scroll, panels float over the map
  const menu = <>
    <button className="chip" aria-pressed={notes} onClick={() => setNotes(!notes)}>{t('app.notes')}</button>
    <button className="btn ghost sm" onClick={del}>{t('app.deleteData')}</button>
    <button className="btn ghost sm" onClick={() => { s.logout(); location.hash = ''; }}>{t('app.logout')}</button>
  </>;
  return (
    <div className={'app' + (full ? ' vfull' : '')}>
      <header>
        <a className="brand" href="#ilce">⚡ {t('app.title')}</a>
        <nav aria-label="Ekranlar">{[...ORDER, 'admin'].filter(v => allowed.includes(v)).map(v => (
          <a key={v} href={'#' + v} aria-current={v === view ? 'page' : undefined}>{v === 'admin' ? t('admin.title') : t('nav.' + v)}</a>))}</nav>
        {(s.role === 'analist' || s.role === 'karar') && <PlansButton />}
        {['gerekce', 'guven'].includes(view) && s.role !== 'yonetici' ? <PlanChip view={view} /> : <SelectedChip view={view} />}
        <label className="sr-only" htmlFor="roleSel">{t('app.role')}</label>
        <select id="roleSel" className="rolesel" value={s.role} onChange={e => switchRole(e.target.value)}>
          {Object.keys(PERM).map(r => <option key={r} value={r}>{t('roles.' + r)}</option>)}
        </select>
        {s.role === 'karar' && <Bell />}
        {s.role === 'analist' && <FieldBell />}
        <span className="who">{s.alias}</span>
        {full ? <details className="usermenu"><summary aria-label={t('app.menu')}>⋯</summary><div>{menu}</div></details> : menu}
      </header>
      <main>{!full && <h1 className="sr-only">{view === 'admin' ? t('admin.title') : t('nav.' + view)}</h1>}<Screen /></main>
      <StepNav allowed={allowed} view={view} />
      {(s.role === 'analist' || s.role === 'karar') && <PlansDrawer />}
      {notes && <aside className="notepop" style={{ right: 12, top: 60, left: 'auto', maxHeight: '80vh', overflow: 'auto', width: 320 }} role="complementary" aria-label={t('app.notesTitle')}>
        <strong>{t('app.notesTitle')}</strong>
        {list.length === 0 && <p className="hint">{t('app.noNotes')}</p>}
        <ol style={{ paddingLeft: 18 }}>{list.map(n => <li key={n[0]} style={{ marginBottom: 8 }}><b>{n[1]}</b><br />{n[2]}<dl style={{ margin: '4px 0 0' }}><dt>Gereksinim</dt><dd>{n[3]}</dd><dt>Slayt</dt><dd>{n[4]}</dd></dl></li>)}</ol>
      </aside>}
      {s.toast && <div className="toast" role="status" aria-live="polite">{s.toast}</div>}
    </div>
  );
}
