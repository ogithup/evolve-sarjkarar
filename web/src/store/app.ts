import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { clearsCell } from '../lib/area';

export const W0 = [0.28, 0.22, 0.16, 0.12, 0.07, 0.10, 0.05];
export type LonLat = [number, number];

// Screens per role (#74). The keys of api/sarjkarar/auth.py stay as they are and map to screens:
// Yer seç = plan:plan, Gerekçe kartı = plan:gerekce, Güven = any guven:*. The Uzman role was taken out on 24 Dec 2026.
// Güven and Onay are one screen 'guven' since 24 Dec ("Güven ve onay"); old #onay links open it.
export const PERM: Record<string, string[]> = {
  analist: ['ilce', 'veri', 'yersec', 'gerekce', 'guven'],
  karar: ['gerekce', 'guven'],
  saha: ['saha'],
  yonetici: ['ilce', 'guven'],
};

/** Old links of the ten-step menu and the screen that replaced them. */
export const OLD_VIEW: Record<string, string> = { onem: 'yersec', uygunluk: 'yersec', plan: 'yersec', test: 'guven', senaryo: 'guven', gecmis: 'guven', onay: 'guven' };

/** The screen a link opens: its own name, or the new screen that replaced an old link (#onem, #plan, #test, ...). */
export function viewFor(hash: string, allowed: string[]): string {
  if (allowed.includes(hash)) return hash;
  const now = OLD_VIEW[hash];
  return now && allowed.includes(now) ? now : allowed[0];
}

export type Level = 'az' | 'orta' | 'cok';
/** The Yer seç choice: the cell, the radius and the levels (null = the group AHP weights). */
export type YerSec = { cell: number | null; cellId: string; mahalle: string; radius: number; count: number;
  levels: Record<string, Level> | null; gridId: string | null; savedKey?: string };

type S = {
  token: string | null; role: string | null; alias: string | null;
  district: number; windowRank: number; cellM: number; mahSrc: 'seffaf' | 'osm';
  gridId: string | null;
  center: LonLat | null;                     // window centre picked on the map; null = the listed window
  lay: string[];                             // overlay layers chosen on any map (shared, as in the demo)
  toast: string;
  weights: number[]; weightSrc: 'ahp' | 'slider' | 'example' | 'levels';
  ys: YerSec;                                // Yer seç screen (#75)
  trustJob: { planId: number; id: string } | null;   // last Güven run (#77)
  // unsaved money values typed on Gerekçe kartı, per plan id and suggestion (24 Dec: every suggestion has its own);
  // saved ones live on the server (PUT /plans/{id}/money)
  money: Record<string, { forms?: Record<string, Record<string, string>>; scen?: Record<string, string | null> }>;
  k: number; dmin: number; alpha: number; phased: boolean; power: number;
  locks: LonLat[]; bans: LonLat[]; reason: string;
  planId: number | null; selSeq: number; whyCell: number | null;
  karPlanId: number | null;                  // decision maker: plan opened from the bell; null = the one sent last
  viewPlanId: number | null;                 // analyst: saved plan opened from Planlarım to look at (#121); the Yer seç work stays
  area: LonLat[];                            // region drawn on screen 1, kept on every later map (ONB-18)
  stKinds: string[]; stTop: boolean;         // AC / DC / private rival filter; stations drawn above everything
  ignored: number[];                         // EPDK record numbers marked "do not count" on this device
  invest: Invest; radius: number;            // investor choices entered by the analyst; search radius in m (0 = district)
  hidden: string[];                          // floating panels hidden with "« gizle", as "screen.panel" (#48)
  say: (msg: string) => void;
  login: (token: string, role: string, alias: string) => void;
  logout: () => void;
  set: (p: Partial<S>) => void;
};

export type Invest = { site: 'rent' | 'buy' | 'have'; budgetMin: string; budgetMax: string; type: 'ac' | 'dc' | 'auto' };

export const useApp = create<S>()(persist((set) => ({
  token: null, role: null, alias: null,
  district: 6, windowRank: 0, cellM: 100, mahSrc: 'seffaf', gridId: null, center: null, lay: ['stations', 'substations'], toast: '',
  weights: W0, weightSrc: 'ahp', k: 10, dmin: 1, alpha: 0.6, phased: true, power: 1,
  locks: [], bans: [], reason: '', planId: null, selSeq: 0, whyCell: null, karPlanId: null, viewPlanId: null,
  hidden: [],
  area: [], stKinds: ['dc', 'ac', 'private'], stTop: true, ignored: [],
  invest: { site: 'rent', budgetMin: '', budgetMax: '', type: 'auto' }, radius: 1000,
  ys: { cell: null, cellId: '', mahalle: '', radius: 1000, count: 5, levels: null, gridId: null }, trustJob: null, money: {},
  say: (msg) => { set({ toast: msg }); setTimeout(() => useApp.getState().toast === msg && set({ toast: '' }), 4500); },
  login: (token, role, alias) => set({ token, role, alias, karPlanId: null, viewPlanId: null }),
  logout: () => set({ token: null, role: null, alias: null }),
  set: (p) => set(s => (clearsCell(s, p) && !p.ys ? { ...p, ys: { ...s.ys, cell: null, cellId: '', mahalle: '', gridId: null, savedKey: undefined } } : p)),
}), { name: 'sarjkarar' }));
