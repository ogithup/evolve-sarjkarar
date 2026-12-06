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
import { useStartWeights } from './lib/hooks';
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

export default function App() {
  const s = useApp();
  const hash = useHash();
  useStartWeights();
  if (!s.token || !s.role) return <Login />;
  const allowed = [...PERM[s.role], ...(s.role === 'yonetici' ? ['admin'] : [])];
  if (hash.startsWith('share/')) return <Share token={hash.slice(6)} />;
  const view = allowed.includes(hash) ? hash : allowed[0];
  const Screen = SCREENS[view];
  const del = async () => { const r = await api('/me/data', { method: 'DELETE' }); alert(t('app.deleted', { n: r.deleted_answers })); };
  return (
    <div className="app">
      <header>
        <a className="brand" href="#ilce">⚡ {t('app.title')}</a>
        <nav aria-label="Ekranlar">{[...ORDER, 'admin'].filter(v => allowed.includes(v)).map(v => (
          <a key={v} href={'#' + v} aria-current={v === view ? 'page' : undefined}>{v === 'admin' ? t('admin.title') : t('nav.' + v)}</a>))}</nav>
        <span className="who">{s.alias} · {t('roles.' + s.role)}</span>
        <button className="btn ghost sm" onClick={del}>{t('app.deleteData')}</button>
        <button className="btn ghost sm" onClick={() => { s.logout(); location.hash = ''; }}>{t('app.logout')}</button>
      </header>
      <main><Screen /></main>
    </div>
  );
}
