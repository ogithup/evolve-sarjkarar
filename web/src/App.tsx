import type React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from './api/client';
import { t } from './i18n';
import Admin from './screens/Admin';
import Gecmis from './screens/Gecmis';
import Gerekce from './screens/Gerekce';
import Ilce from './screens/Ilce';
import Login from './screens/Login';
import Onay from './screens/Onay';
import Onem from './screens/Onem';
import Plan from './screens/Plan';
import Saha from './screens/Saha';
import Senaryo from './screens/Senaryo';
import Testler from './screens/Testler';
import Uygunluk from './screens/Uygunluk';
import Veri from './screens/Veri';
import { cellOf, useGrid, useStartWeights } from './lib/hooks';
import { NOTES } from './lib/notes';
import { PERM, useApp } from './store/app';

const SCREENS: Record<string, () => React.ReactElement> = { ilce: Ilce, veri: Veri, onem: Onem, uygunluk: Uygunluk, plan: Plan, gerekce: Gerekce,
  test: Testler, senaryo: Senaryo, gecmis: Gecmis, onay: Onay, saha: Saha, admin: Admin };
const ORDER = ['ilce', 'veri', 'onem', 'uygunluk', 'plan', 'gerekce', 'test', 'senaryo', 'gecmis', 'onay', 'saha'];

function useHash() {
  const [h, setH] = useState(location.hash.slice(1));
  useEffect(() => { const f = () => setH(location.hash.slice(1)); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return h;
}

function Share({ token }: { token: string }) {
  const s = useApp();
  const q = useQuery({ queryKey: ['share', token], queryFn: () => api('/share/' + token) });
  useEffect(() => { if (q.data) { s.set({ planId: q.data.id, weights: q.data.weights, k: q.data.k, dmin: q.data.d_min, alpha: q.data.alpha, district: q.data.district_id ?? s.district }); location.hash = '#onay'; } }, [q.data]);
  return <p>{q.error ? String(q.error) : t('app.loading')}</p>;
}

const NOTE_KEY: Record<string, string> = { plan: 'plan:plan', gerekce: 'plan:gerekce', test: 'guven:test', senaryo: 'guven:senaryo', gecmis: 'guven:gecmis' };

/** Which district and window the screens are working on. */
function SelectedChip() {
  const district = useApp(s => s.district), rank = useApp(s => s.windowRank), center = useApp(s => s.center);
  const q = useQuery({ queryKey: ['areas'], queryFn: () => api('/areas') });
  const { grid } = useGrid();
  const area = q.data?.[district];
  // a listed window has its own name; a place picked on the map is named after its neighbourhood
  const mah = center && grid ? grid.names[grid.mah[cellOf(grid, center)] - 1] : '';
  const window = center ? (mah ? t('app.around', { m: mah }) : t('app.picked')) : area?.windows?.[rank]?.label;
  if (!area || !window) return null;
  return <a className="selchip" href="#ilce">{t('app.selected', { d: area.name, w: window })}</a>;
}

/** ONB-22: back and next between the steps the role can open. */
function StepNav(p: { allowed: string[]; view: string }) {
  const steps = ORDER.filter(v => p.allowed.includes(v));
  const i = steps.indexOf(p.view);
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
  if (!s.token || !s.role) return <Login />;
  const allowed = [...PERM[s.role], ...(s.role === 'yonetici' ? ['admin'] : [])];
  if (hash.startsWith('share/')) return <Share token={hash.slice(6)} />;
  const view = allowed.includes(hash) ? hash : allowed[0];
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
  const full = view === 'veri' || view === 'ilce';   // map-first screens: the page does not scroll, panels float over the map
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
        {full && <SelectedChip />}
        <label className="sr-only" htmlFor="roleSel">{t('app.role')}</label>
        <select id="roleSel" className="rolesel" value={s.role} onChange={e => switchRole(e.target.value)}>
          {Object.keys(PERM).map(r => <option key={r} value={r}>{t('roles.' + r)}</option>)}
        </select>
        <span className="who">{s.alias}</span>
        {full ? <details className="usermenu"><summary aria-label={t('app.menu')}>⋯</summary><div>{menu}</div></details> : menu}
      </header>
      <main><Screen /></main>
      <StepNav allowed={allowed} view={view} />
      {notes && <aside className="notepop" style={{ right: 12, top: 60, left: 'auto', maxHeight: '80vh', overflow: 'auto', width: 320 }} role="complementary" aria-label={t('app.notesTitle')}>
        <strong>{t('app.notesTitle')}</strong>
        {list.length === 0 && <p className="hint">{t('app.noNotes')}</p>}
        <ol style={{ paddingLeft: 18 }}>{list.map(n => <li key={n[0]} style={{ marginBottom: 8 }}><b>{n[1]}</b><br />{n[2]}<dl style={{ margin: '4px 0 0' }}><dt>Gereksinim</dt><dd>{n[3]}</dd><dt>Slayt</dt><dd>{n[4]}</dd></dl></li>)}</ol>
      </aside>}
      {s.toast && <div className="toast" role="status" aria-live="polite">{s.toast}</div>}
    </div>
  );
}
