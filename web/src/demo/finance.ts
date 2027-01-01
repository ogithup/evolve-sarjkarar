// The money calculation of api/sarjkarar/core/finance.py, in the browser, so the single-file demo computes the money panel
// live (typed values, "Geri dönüşü hesapla", "how much is enough", the "5 yıl" / "3 yıl" button).
// tests/unit/demofinance.test.ts checks it against answers recorded from the real server.

export type Inp = {
  capex_per_kw_tl: number | null; grid_connection_tl: number | null; land_tl_per_m2: number | null; site_area_m2: number | null;
  rent_tl_per_m2_year: number | null; tariff_tl_per_kwh: number | null; energy_cost_tl_per_kwh: number | null;
  opex_share_of_capex: number | null; sessions_per_day: number | null; kwh_per_session: number | null; years: number; discount_rate: number | null;
};
export const EMPTY: Inp = { capex_per_kw_tl: null, grid_connection_tl: null, land_tl_per_m2: null, site_area_m2: null, rent_tl_per_m2_year: null,
  tariff_tl_per_kwh: null, energy_cost_tl_per_kwh: null, opex_share_of_capex: null, sessions_per_day: null, kwh_per_session: null, years: 10, discount_rate: null };
const DAYS = 365;
const nn = (v: unknown): v is number => typeof v === 'number' && !Number.isNaN(v);

export function fromDict(d: Record<string, any> | null | undefined): Inp {
  const o: any = { ...EMPTY };
  for (const k of Object.keys(EMPTY)) if (d && d[k] != null) o[k] = d[k];
  return o;
}

const npv = (rate: number, flows: number[]) => flows.reduce((s, f, t) => s + f / (1 + rate) ** t, 0);
function irr(flows: number[], lo = -0.99, hi = 10.0, tol = 1e-7): number | null {
  let fLo = npv(lo, flows);
  const fHi = npv(hi, flows);
  if (fLo * fHi > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2, fMid = npv(mid, flows);
    if (Math.abs(fMid) < tol) return mid;
    if (fLo * fMid <= 0) hi = mid; else { lo = mid; fLo = fMid; }
  }
  return (lo + hi) / 2;
}

export function evaluate(inp: Inp, kw: number): any {
  const missing: Record<string, string[]> = {};
  const out: any = { kw, years: inp.years, land_included: false };
  const need = (...names: (keyof Inp)[]) => names.filter(n => inp[n] == null);

  let m = need('capex_per_kw_tl', 'grid_connection_tl');
  let capex: number | null = null;
  if (m.length) missing.capex = m as string[];
  else {
    capex = inp.capex_per_kw_tl! * kw + inp.grid_connection_tl!;
    if (inp.land_tl_per_m2 != null && inp.site_area_m2 != null) { capex += inp.land_tl_per_m2 * inp.site_area_m2; out.land_included = true; }
  }
  out.capex_tl = capex;

  m = need('sessions_per_day', 'kwh_per_session');
  const kwh = m.length ? null : inp.sessions_per_day! * inp.kwh_per_session! * DAYS;
  if (m.length) missing.annual_kwh = m as string[];
  out.annual_kwh = kwh;

  m = need('sessions_per_day', 'kwh_per_session', 'tariff_tl_per_kwh');
  const revenue = m.length ? null : kwh! * inp.tariff_tl_per_kwh!;
  if (m.length) missing.revenue = m as string[];
  out.revenue_tl = revenue;

  let rent: number | null = null;
  if (inp.rent_tl_per_m2_year != null) {
    if (inp.site_area_m2 == null) missing.rent = ['site_area_m2'];
    else rent = inp.rent_tl_per_m2_year * inp.site_area_m2;
  }
  out.rent_year_tl = rent;

  m = need('sessions_per_day', 'kwh_per_session', 'tariff_tl_per_kwh', 'energy_cost_tl_per_kwh', 'opex_share_of_capex', 'capex_per_kw_tl', 'grid_connection_tl');
  if ('rent' in missing) m = [...m, 'site_area_m2'];
  let net: number | null = null;
  if (m.length) missing.net_year = m as string[];
  else net = revenue! - kwh! * inp.energy_cost_tl_per_kwh! - inp.opex_share_of_capex! * capex! - (rent ?? 0);
  out.net_year_tl = net;

  out.payback_years = net != null && net > 0 ? capex! / net : null;
  if (net != null && net <= 0) out.note = 'yıllık net nakit akışı ≤ 0: yatırım kendini geri ödemiyor';

  if (net == null) { out.npv_tl = null; out.irr = null; }
  else {
    const flows = [-capex!, ...Array(inp.years).fill(net)];
    out.irr = irr(flows);
    if (inp.discount_rate == null) { out.npv_tl = null; missing.npv = ['discount_rate']; }
    else out.npv_tl = npv(inp.discount_rate, flows);
  }
  out.missing = missing;
  out.status = !Object.keys(missing).length ? 'tam'
    : (['capex_tl', 'revenue_tl', 'net_year_tl'].every(k => out[k] == null) ? 'veri aranıyor' : 'kısmi');
  return out;
}

export const DRIVERS = ['tariff_tl_per_kwh', 'energy_cost_tl_per_kwh', 'sessions_per_day', 'kwh_per_session', 'capex_per_kw_tl',
  'grid_connection_tl', 'opex_share_of_capex', 'rent_tl_per_m2_year'] as const;

export function topDriver(inp: Inp, kw: number, step = 0.2): any | null {
  const base = evaluate(inp, kw).payback_years;
  if (base == null) return null;
  let best: any = null;
  for (const name of DRIVERS) {
    const v = inp[name];
    if (!v) continue;
    const lo = evaluate({ ...inp, [name]: v * (1 - step) }, kw).payback_years;
    const hi = evaluate({ ...inp, [name]: v * (1 + step) }, kw).payback_years;
    const move = Math.max(...[lo, hi].map(x => Math.abs((x ?? Infinity) - base)));
    if (best == null || move > best.move) best = { input: name, move, low: lo, high: hi };
  }
  if (best != null && !Number.isFinite(best.move)) best.move = null;
  return best;
}

export const MIN_INPUTS = ['tariff_tl_per_kwh', 'sessions_per_day', 'kwh_per_session'] as const;
export const MAX_INPUTS = ['capex_per_kw_tl', 'grid_connection_tl', 'energy_cost_tl_per_kwh', 'opex_share_of_capex', 'rent_tl_per_m2_year', 'site_area_m2'] as const;
const isMin = (n: string) => (MIN_INPUTS as readonly string[]).includes(n);
const isMax = (n: string) => (MAX_INPUTS as readonly string[]).includes(n);
export const FILL_INPUTS = [...MIN_INPUTS, ...MAX_INPUTS].filter(n => n !== 'site_area_m2');

const pays = (inp: Inp, kw: number, limit: number) => { const y = evaluate(inp, kw).payback_years; return y != null && y <= limit; };

function threshold(inp: Inp, kw: number, name: keyof Inp, limit: number): { kind: string; value: number | null } {
  const v = inp[name] as number;
  const ok = (x: number) => pays({ ...inp, [name]: x }, kw, limit);
  let lo: number, hi: number;
  if (isMax(name)) {
    if (!ok(0)) return { kind: 'never', value: null };
    hi = Math.max(Math.abs(v) * 2, 1);
    let grown = false;
    for (let i = 0; i < 60; i++) { if (!ok(hi)) { grown = true; break; } hi *= 2; }
    if (!grown) return { kind: 'any', value: null };
    lo = 0;
  } else {
    hi = Math.max(Math.abs(v) * 2, 1);
    let found = false;
    for (let i = 0; i < 60; i++) { if (ok(hi)) { found = true; break; } hi *= 2; }
    if (!found) return { kind: 'never', value: null };
    if (ok(0)) return { kind: 'any', value: null };
    lo = hi; hi = 0;
  }
  for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid; }
  return { kind: isMax(name) ? 'max' : 'min', value: lo };
}

export function thresholds(inp: Inp, kw: number, limits: number[]): Record<string, Record<string, any>> {
  const out: Record<string, Record<string, any>> = {};
  for (const name of [...MIN_INPUTS, ...MAX_INPUTS]) {
    if (inp[name] == null) continue;
    out[name] = Object.fromEntries(limits.map(y => [String(y), threshold(inp, kw, name, y)]));
  }
  return out;
}

export function fillAll(inp: Inp, kw: number, limit: number): Record<string, number> | null {
  const names = FILL_INPUTS.filter(n => (inp as any)[n] != null);
  if (!names.length) return null;
  const at = (lam: number) => Object.fromEntries(names.map(n => [n, (inp as any)[n] * (isMin(n) ? 1 + lam : Math.max(0, 1 - lam))]));
  const ok = (lam: number) => pays({ ...inp, ...at(lam) }, kw, limit);
  let lo = -0.95, hi = 1.0, grown = false;
  for (let i = 0; i < 60; i++) { if (ok(hi)) { grown = true; break; } hi *= 2; }
  if (!grown) return null;
  if (ok(lo)) return at(lo) as Record<string, number>;
  for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (ok(mid)) hi = mid; else lo = mid; }
  return at(hi) as Record<string, number>;
}

export const isNum = nn;
