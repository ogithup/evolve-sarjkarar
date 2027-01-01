// The server of the single-file demo (demo/sarjkarar-demo.html). It answers the screens' requests in the browser:
//  - from answers recorded on the real server (tools/record-demo.mjs) for the Çankaya demo windows,
//  - with the money panel calculated live (src/demo/finance.ts, the same formulas as the server),
//  - with the review steps (save, send, send back, approve, notes, marks, field requests) kept in memory.
// What was not recorded is not invented: the screen gets the nearest recorded answer and says so in a message.
import { useApp } from '../store/app';
import * as F from './finance';
import { keyOf } from './key';

type E = [number, string, number, boolean?];               // status, content type, blob index, binary
type Data = { meta: any; e: Record<string, E>; b: string[] };

let data: Data | null = null;
let loading: Promise<Data> | null = null;
async function load(): Promise<Data> {
  if (data) return data;
  loading ||= (async () => {
    const el = document.getElementById('demo-data');
    if (!el) throw new Error('demo data is missing');
    const bin = Uint8Array.from(atob((el.textContent || '').trim()), c => c.charCodeAt(0));
    const txt = await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    data = JSON.parse(txt) as Data;
    init(data);
    return data;
  })();
  return loading;
}

const H = { 'Content-Type': 'application/json' };
const ok = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: H });
const fail = (s: number, detail: string) => ok({ detail }, s);
const say = (m: string) => useApp.getState().say(m);
const ROLES = ['analist', 'karar', 'saha', 'yonetici', 'anon'];
const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
const nowIso = () => new Date().toISOString();

function blobOf(e: E): Response {
  const t = data!.b[e[2]];
  if (!e[3]) return new Response(t, { status: e[0], headers: { 'Content-Type': e[1] || 'application/octet-stream' } });
  const bin = atob(t), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Response(u, { status: e[0], headers: { 'Content-Type': e[1] || 'application/octet-stream' } });
}

/** A recorded answer for this request: the asking role first, then the others (plan answers do not depend on the role). */
function rec(role: string, method: string, path: string, body?: any): E | undefined {
  for (const r of [role, ...ROLES.filter(x => x !== role)]) {
    const e = data!.e[keyOf(r, method, path, body)];
    if (e) return e;
  }
  return undefined;
}
function json(role: string, method: string, path: string, body?: any): any {
  const e = rec(role, method, path, body);
  return e && !e[3] ? JSON.parse(data!.b[e[2]]) : undefined;
}
/** Any recorded answer of this method and path, whatever the body was (for the shape of an answer). */
const loose = new Map<string, string[]>();
function tpl(method: string, pathRe: RegExp): any {
  for (const [k, e] of Object.entries(data!.e)) {
    const [, rest] = k.split('|');
    const sp = rest.indexOf(' ');
    if (rest.slice(0, sp) === method && pathRe.test(rest.slice(sp + 1)) && !e[3]) return JSON.parse(data!.b[e[2]]);
  }
  return undefined;
}

// ---------------------------------------------------------------- session state
export type PlanSt = { obj: any; card: any; ever: boolean; marked: boolean; myNote: string | null; seen: boolean; jobId: string | null;
  saved: Record<string, any>; savedAt: string | null; trustRan: boolean; win: any };
const plans = new Map<number, PlanSt>();
const requests: any[] = [];                                   // field requests made in this session
let nextReq = 9000;

function init(d: Data) {
  const m = d.meta;
  const cards: Record<number, any> = {};
  for (const x of json('analist', 'GET', '/plans?mine=0') ?? []) cards[x.id] = x;
  for (const p of m.plans as any[]) {
    const obj = json('analist', 'GET', `/plans/${p.id}`);
    if (!obj) continue;
    const job = json('analist', 'POST', '/trust', { plan_id: p.id });
    plans.set(p.id, { obj, card: cards[p.id] ? { ...cards[p.id], ...obj } : { ...obj }, ever: false, marked: false, myNote: null, seen: false, jobId: job?.job_id ?? null,
      saved: {}, savedAt: null, trustRan: false, win: { [p.window]: m.windows[p.window] } });
  }
}

// ---------------------------------------------------------------- helpers on the recorded grid / windows
const lv2n = (l: string) => (l === 'az' ? 0 : l === 'cok' ? 2 : 1);
const CRIT = ['trafik', 'nufus', 'market', 'anayol', 'elektrik', 'rakip', 'arsa'];
function nearestPreset(levels: Record<string, string> | undefined): { name: string; exact: boolean } {
  const P = data!.meta.presets as Record<string, Record<string, string>>;
  if (!levels) return { name: 'dengeli', exact: false };
  let best = 'dengeli', bd = 1e9;
  for (const [n, lv] of Object.entries(P)) {
    const dist = CRIT.reduce((s, k) => s + Math.abs(lv2n(lv[k]) - lv2n(levels[k] ?? 'orta')), 0);
    if (dist < bd) { bd = dist; best = n; }
  }
  return { name: best, exact: bd === 0 };
}
const windowOf = (gridId: string) => Object.entries<any>(data!.meta.windows).find(([, w]) => w.grid_id === gridId);
function nearestCell(w: any, cell: number): number {
  const nx = w.nx as number, x = cell % nx, y = Math.floor(cell / nx);
  let best = w.cells[0], bd = 1e18;
  for (const c of w.cells as number[]) { const d = (c % nx - x) ** 2 + (Math.floor(c / nx) - y) ** 2; if (d < bd) { bd = d; best = c; } }
  return best;
}
/** Picked cell of Yer seç -> the nearest cell whose answers were recorded (the screen calls this when a kare is picked). */
export function snapCell(gridId: string, cell: number): number {
  if (!data) return cell;
  const w = windowOf(gridId);
  if (!w) return cell;
  const c = nearestCell(w[1], cell);
  if (c !== cell) say('Demo: seçtiğin kareye en yakın kayıtlı örnek kare açıldı (' + Math.round(Math.hypot((c % w[1].nx) - (cell % w[1].nx), Math.floor(c / w[1].nx) - Math.floor(cell / w[1].nx)) * 100) + ' m ötede).');
  return c;
}

// ---------------------------------------------------------------- money: the same answers as the server, from the recorded empty case
const SCEN = ['kotu', 'orta', 'iyi'];
function baseBatch(planId: number, rank: number): any {
  return json('analist', 'POST', '/finance/evaluate-batch', { inputs: {}, per_rank: { [rank]: {} }, plan_id: planId, ranks: [rank] });
}
const orta = (ctx: any, typ: string) => {
  const pre = ctx.scenarios.orta;
  return { ...Object.fromEntries(Object.entries(pre).filter(([k]) => !['base_scale', 'AC', 'DC'].includes(k))), ...(pre[typ] || {}) };
};
function evalItem(ctx: any, base: any, given: Record<string, number>): any {
  const typ = base.type, kw = base.kw;
  const own = Object.keys(given).length > 0;
  const autoSes = given.sessions_per_day == null, autoRent = given.rent_tl_per_m2_year == null;
  const d = base.demand;
  const cfg = { years: base.used_inputs.years, land_tl_per_m2: base.used_inputs.land_tl_per_m2 };
  const run = (over: Record<string, number>, scale = 1) => {
    const vals: any = { ...cfg, ...over };
    if (autoSes) vals.sessions_per_day = d.sessions_per_day * scale;
    if (autoRent && ctx.rent) vals.rent_tl_per_m2_year = ctx.rent.tl_per_m2_year;
    const inp = F.fromDict(vals);
    return { inp, res: F.evaluate(inp, kw) };
  };
  const ref = orta(ctx, typ);
  const { inp, res } = run({ ...ref, ...given });
  const range: Record<string, number | null> = {};
  for (const sc of SCEN) {
    const pre = ctx.scenarios[sc];
    const vals = { ...Object.fromEntries(Object.entries(pre).filter(([k]) => !['base_scale', 'AC', 'DC'].includes(k))), ...(pre[typ] || {}) };
    range[sc] = run(vals as any, pre.base_scale ?? 1).res.payback_years;
  }
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return { ...base, own_inputs: own, auto_sessions: autoSes, from_list: Object.keys(ref).filter(k => !(k in given)).sort(),
    demand: { ...d, used: inp.sessions_per_day != null ? r2(inp.sessions_per_day) : null, mode: autoSes ? 'otomatik' : 'elle' },
    result: res, range, top_driver: F.topDriver(inp, kw), used_inputs: { ...inp } };
}
const numbers = (o: any): Record<string, number> => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => typeof v === 'number' && !Number.isNaN(v))) as any;

export function batchObj(body: any): any | null {
  const planId = body.plan_id as number;
  const picks: any[] = plans.get(planId)?.obj?.picks ?? json('analist', 'GET', `/plans/${planId}`)?.picks ?? [];
  const wanted: number[] = body.ranks?.length ? body.ranks : picks.map(p => p.seq);
  const per: Record<string, any> = body.per_rank || {};
  const common = numbers(body.inputs);
  const items: any[] = [];
  let ctx: any = null;
  for (const r of wanted) {
    const one = baseBatch(planId, r);
    if (!one) return null;
    ctx ||= one;
    const given = r in per || String(r) in per ? numbers(per[r] ?? per[String(r)]) : common;
    items.push(evalItem(ctx, one.items[0], given));
  }
  return { ...ctx, items, auto_sessions: common.sessions_per_day == null, auto_rent: common.rent_tl_per_m2_year == null };
}
function financeBatch(body: any): Response {
  const o = batchObj(body);
  return o ? ok(o) : fail(404, 'Bu öneri demoda kayıtlı değil');
}

function financeThresholds(body: any): Response {
  const planId = body.plan_id as number, rank = body.rank as number;
  const one = baseBatch(planId, rank);
  const tpl0 = json('analist', 'POST', '/finance/thresholds', { inputs: {}, plan_id: planId, rank });
  if (!one || !tpl0) return fail(404, 'Bu öneri demoda kayıtlı değil');
  const given = numbers(body.inputs);
  const item = evalItem(one, one.items[0], given);
  const inp = F.fromDict(item.used_inputs), base = F.fromDict(one.items[0].used_inputs);
  const { good, great } = tpl0.limits;
  const ref = orta(one, item.type);
  return ok({ ...tpl0, payback_years: item.result.payback_years, demand: { estimate: one.items[0].demand.sessions_per_day, used: item.demand.used },
    reference: Object.fromEntries(Object.entries(ref).filter(([k]) => !(k in given))), used: item.used_inputs,
    thresholds: F.thresholds(inp, item.kw, [good, great]),
    fill: { [String(good)]: F.fillAll(base, item.kw, good), [String(great)]: F.fillAll(base, item.kw, great) } });
}

// ---------------------------------------------------------------- entry point
export async function demoFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const d = await load();
  const method = (init.method || 'GET').toUpperCase();
  const body = init.body ? JSON.parse(init.body as string) : undefined;
  const auth = String((init.headers as any)?.Authorization || '');
  const [, role = 'anon', alias = ''] = auth.replace('Bearer ', '').split('.');
  const who = { role, alias: alias ? atob(alias.replace(/-/g, '+').replace(/_/g, '/')) : '' };
  try {
    const r = await route(d, method, path, body, who);
    if (r) return r;
  } catch (e) { console.error('demo', method, path, e); return fail(500, 'Demo: bu istek işlenemedi'); }
  const e = rec(role, method, path, body);
  if (e) return blobOf(e);
  console.warn('demo-missing', method, path.split('?')[0]);
  return fail(404, 'Bu istek demoda kayıtlı değil: ' + method + ' ' + path.split('?')[0]);
}

// filled in below
let route: (d: Data, method: string, path: string, body: any, who: { role: string; alias: string }) => Promise<Response | null> = async () => null;
export const __setRoute = (f: typeof route) => { route = f; };
export const _data = () => data;
export { blobOf, clone, ok, fail, nowIso, say, json, rec, tpl, plans, requests, financeBatch, financeThresholds, windowOf, nearestCell, nearestPreset, load };
export const nextRequestId = () => nextReq++;
void loose;
