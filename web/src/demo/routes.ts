// Which request the demo answers how (see engine.ts). Everything not handled here is answered from the recorded data as is.
import { __setRoute, _data as dataRef, blobOf, clone, fail, financeBatch, financeThresholds, json, nearestCell, nearestPreset, ok, rec, say, windowOf } from './engine';
import { planRoutes } from './plans';

export { demoFetch } from './engine';
type Who = { role: string; alias: string };
const b64 = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const RADII = [500, 1000, 2000];
const near = (v: number, xs: number[]) => xs.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a), xs[0]);
const shownNote = new Set<string>();
const noteOnce = (m: string) => { if (!shownNote.has(m)) { shownNote.add(m); say(m); setTimeout(() => shownNote.delete(m), 15000); } };

function loginTpl(role: string): any {
  const d = dataRef()!;
  for (const [k, e] of Object.entries(d.e)) {
    if (!k.includes('POST /auth/login')) continue;
    const j = JSON.parse(d.b[e[2]]);
    if (j?.user?.role === role) return j;
  }
  return undefined;
}

export const DEMO_TEXT = 'Demo: kayıtlı Çankaya verisiyle çalışır';

async function route(d: any, method: string, path: string, body: any, who: Who): Promise<Response | null> {
  const [p, qs = ''] = path.split('?');
  const q = new URLSearchParams(qs);
  const m = d.meta;
  const role = who.role || 'anon';

  if (method === 'POST' && p === '/auth/login') {
    const t = loginTpl(body?.role);
    if (!t) return fail(422, 'unknown role');
    const alias = String(body?.pseudonym || 'demo');
    return ok({ token: `demo.${body.role}.${b64(alias)}`, user: { ...t.user, pseudonym: alias, role: body.role, consent_store: !!body.consent_store }, views: t.views });
  }

  if (method === 'GET' && p === '/areas') {
    // the list keeps its places (screens read areas[districtId]); only Çankaya keeps windows, the others are hidden by the İlçe list
    const all: any[] = clone(json(role, 'GET', '/areas'));
    const ranks = Object.keys(m.windows).map(Number);
    return ok(all.map(x => (x.id === m.did ? { ...x, windows: x.windows.filter((w: any) => ranks.includes(w.rank)) } : { ...x, windows: [] })));
  }

  if (method === 'POST' && p === '/grid' && !body?.plan_id) {
    const ranks = Object.keys(m.windows).map(Number);
    let rank = body?.window_rank;
    if (rank == null || !ranks.includes(rank)) {
      const areas = (json(role, 'GET', '/areas') as any[]).find(x => x.id === m.did).windows as any[];
      const c: number[] | undefined = body?.center;
      const cand = areas.filter(w => ranks.includes(w.rank));
      rank = c ? cand.reduce((a, b) => (Math.hypot(b.center[0] - c[0], b.center[1] - c[1]) < Math.hypot(a.center[0] - c[0], a.center[1] - c[1]) ? b : a)).rank : ranks[0];
      noteOnce('Demo: yalnızca hazır çalışma pencereleri kayıtlı; en yakın hazır pencere açıldı.');
    }
    if ((body?.cell_m ?? 100) !== 100 || (body?.neighbourhood_src ?? 'seffaf') !== 'seffaf') noteOnce('Demo: yalnızca 100 m kareli ve Şeffaf Ankara mahalleli pencereler kayıtlı.');
    const e = rec(role, 'POST', '/grid', { cell_m: 100, district_id: m.did, neighbourhood_src: 'seffaf', window_rank: rank });
    return e ? blobOf(e) : fail(404, 'Bu pencere demoda kayıtlı değil');
  }

  if (method === 'POST' && p === '/yer-sec') {
    const w = windowOf(body.grid_id);
    if (!w) return fail(404, 'Bu pencere demoda kayıtlı değil');
    const preset = nearestPreset(body.levels);
    const cell = nearestCell(w[1], Number(body.cell_id));
    const radius = preset.name === 'dengeli' ? near(body.radius_m, RADII) : 1000;
    if (!preset.exact && body.levels) noteOnce('Demo: bu özel önem ayarı için öneri listesi kayıtlı değil; en yakın hazır ayar (' + ({ dengeli: 'Dengeli', mus: 'Müşteri', kur: 'Kurulum', kaz: 'Kazanç' } as any)[preset.name] + ') gösteriliyor.');
    else if (radius !== body.radius_m) noteOnce('Demo: bu yarıçap yalnızca Dengeli ayarda kayıtlı; ' + radius + ' m gösteriliyor.');
    if (body.count !== 5) noteOnce('Demo: öneri sayısı 5 için kayıtlı; 5 öneri gösteriliyor.');
    const e = rec(role, 'POST', '/yer-sec', { cell_id: String(cell), count: 5, grid_id: body.grid_id, levels: d.meta.presets[preset.name], radius_m: radius });
    return e ? blobOf(e) : fail(404, 'Bu kare demoda kayıtlı değil');
  }

  let mm: RegExpMatchArray | null;
  if (method === 'GET' && (mm = p.match(/^\/layers\/([a-z_]+)$/))) {
    const name = mm[1];
    const bb = q.get('bbox')?.split(',').map(Number);
    const cand: any[] = (m.layers || []).filter((x: any) => x.name === name);
    if (bb && cand.length) {
      const c = [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2];
      const best = cand.reduce((a, b) => (Math.hypot((b.bbox[0] + b.bbox[2]) / 2 - c[0], (b.bbox[1] + b.bbox[3]) / 2 - c[1]) < Math.hypot((a.bbox[0] + a.bbox[2]) / 2 - c[0], (a.bbox[1] + a.bbox[3]) / 2 - c[1]) ? b : a));
      const e = d.e[best.key];
      if (e) return blobOf(e);
    }
    return null;
  }

  if (method === 'GET' && (mm = p.match(/^\/grid\/([^/]+)\/cell\/(\d+)$/))) {
    const w = windowOf(decodeURIComponent(mm[1]));
    if (w) {
      const c = nearestCell(w[1], Number(mm[2]));
      const e = rec(role, 'GET', `/grid/${mm[1]}/cell/${c}`);
      if (e) return blobOf(e);
    }
    return null;
  }

  if (method === 'POST' && p === '/finance/evaluate-batch') return financeBatch(body);
  if (method === 'POST' && p === '/finance/thresholds') return financeThresholds(body);

  const pr = await planRoutes(d, method, p, q, body, who);
  if (pr) return pr;
  return null;
}

__setRoute(route);
