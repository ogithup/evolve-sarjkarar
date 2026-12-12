import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const W0 = [0.28, 0.22, 0.16, 0.12, 0.07, 0.10, 0.05];
export type LonLat = [number, number];

// demo PERM (role 'paydas' -> 'uzman'); keep in step with api/sarjkarar/auth.py
export const PERM: Record<string, string[]> = {
  analist: ['ilce', 'veri', 'onem', 'uygunluk', 'plan', 'gerekce', 'test', 'senaryo', 'gecmis', 'onay'],
  karar: ['gerekce', 'senaryo', 'onay'],
  uzman: ['onem'],
  saha: ['saha'],
  yonetici: ['ilce', 'gecmis'],
};

type S = {
  token: string | null; role: string | null; alias: string | null;
  district: number; windowRank: number; cellM: number; mahSrc: 'seffaf' | 'osm';
  gridId: string | null;
  center: LonLat | null;                     // window centre picked on the map; null = the listed window
  lay: string[];                             // overlay layers chosen on any map (shared, as in the demo)
  toast: string;
  weights: number[]; weightSrc: 'ahp' | 'slider' | 'example';
  k: number; dmin: number; alpha: number; phased: boolean; power: number;
  locks: LonLat[]; bans: LonLat[]; reason: string;
  planId: number | null; selSeq: number; whyCell: number | null;
  area: LonLat[];                            // region drawn on screen 1, kept on every later map (ONB-18)
  stKinds: string[]; stTop: boolean;         // AC / DC / private rival filter; stations drawn above everything
  ignored: number[];                         // EPDK record numbers marked "do not count" on this device
  invest: Invest; radius: number;            // investor choices entered by the analyst; search radius in m (0 = district)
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
  locks: [], bans: [], reason: '', planId: null, selSeq: 0, whyCell: null,
  area: [], stKinds: ['dc', 'ac', 'private'], stTop: true, ignored: [],
  invest: { site: 'rent', budgetMin: '', budgetMax: '', type: 'auto' }, radius: 1000,
  say: (msg) => { set({ toast: msg }); setTimeout(() => useApp.getState().toast === msg && set({ toast: '' }), 4500); },
  login: (token, role, alias) => set({ token, role, alias }),
  logout: () => set({ token: null, role: null, alias: null }),
  set: (p) => set(p),
}), { name: 'sarjkarar' }));
