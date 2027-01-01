// Records the answers of a running ŞarjKarar server for the single-file demo (demo/sarjkarar-demo.html).
// It drives the real screens in a browser (so the requests are exactly the ones the UI makes), then adds sweeps
// that call the API directly (Yer seç answers for many kares and the four preset importance sets).
// Usage (stack running, web :5173, api :8002):
//   CHROMIUM_PATH="C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" node tools/record-demo.mjs [out.json]
// Writes a JSON object { key: { s: status, ct: content-type, b: body text | base64, bin: true|undefined } }.
// It creates a few plans in the database it talks to (that is how a plan gets its money, tests and exports).
import { chromium } from 'playwright';
import fs from 'node:fs';
import { keyOf } from './demo-key.mjs';
import { PRE } from './demo-presets.mjs';

const WEB = process.env.WEB || 'http://localhost:5173';
const API = process.env.API || 'http://localhost:8002';
const OUT = process.argv[2] || 'demo/recorded.json';
const PICKS = (process.env.PICKS || '2,5,8').split(',').map(Number);      // which "Bu kareyi seç" rows become plans
const rec = {};
const put = (role, method, path, body, s, ct, buf) => {
  const text = /json|text|html|csv|xml|geo/i.test(ct || '');
  rec[keyOf(role, method, path, body)] = text ? { s, ct, b: buf.toString('utf8') } : { s, ct, b: buf.toString('base64'), bin: true };
};
const roleOf = auth => { try { return JSON.parse(Buffer.from(auth.slice(7).split('.')[1], 'base64url').toString()).role; } catch { return 'anon'; } };

const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
ctx.on('response', async r => {
  const q = r.request();
  if (!r.url().startsWith(API) || q.method() === 'OPTIONS') return;
  try {
    const buf = await r.body();
    const u = new URL(r.url());
    const auth = q.headers()['authorization'];
    put(auth ? roleOf(auth) : 'anon', q.method(), u.pathname + u.search, q.postData() || undefined, r.status(), r.headers()['content-type'], buf);
  } catch { /* redirects and aborted requests carry no body */ }
});
const errors = [];
const note = m => console.log(m);
const newPage = async () => { const p = await ctx.newPage(); p.on('pageerror', e => errors.push(String(e))); return p; };

async function login(p, alias, role) {
  await p.goto(WEB);
  await p.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await p.goto(WEB);
  await p.locator('#alias').fill(alias);
  await p.getByRole('radio', { name: new RegExp(role) }).check();
  await p.getByLabel(/KVKK aydınlatma/).check();
  await p.getByLabel(/Ayrı rıza/).check();
  await p.getByRole('button', { name: 'Giriş yap' }).click();
}

// ---------- analyst: İlçe, Veri, Yer seç, Gerekçe kartı, Güven ve onay (one plan per pick) ----------
async function analystTour(p, pick, first) {
  await p.getByRole('heading', { name: /İlçe ve çalışma penceresi/ }).waitFor();
  await p.getByLabel('İlçe', { exact: true }).selectOption({ label: 'Çankaya' });
  await p.waitForTimeout(1500);
  if (first) {
    // every list of the İlçe screen and every layer of Veri
    await p.getByRole('link', { name: 'Bu pencereyle devam et' }).click();
    await p.getByRole('heading', { name: /Veri: tarih/ }).waitFor();
    await p.waitForTimeout(1500);
    const lbox = p.locator('.fp-right .fp-layers');
    const boxes = lbox.locator('input[type=checkbox]');
    for (let i = 0, n = await boxes.count(); i < n; i++) {
      const c = boxes.nth(i);
      if (!(await c.isChecked())) { await c.check().catch(() => {}); await p.waitForTimeout(500); }
    }
    await p.waitForTimeout(2500);
  }
  await p.locator('header nav a', { hasText: 'Yer seç' }).click();
  await p.getByRole('heading', { name: 'Yer seç', level: 2 }).waitFor();
  await p.locator('.sugs .link', { hasText: 'Bu kareyi seç' }).nth(pick).click();
  await p.locator('.sug').first().waitFor({ timeout: 30000 });
  await p.getByRole('radio', { name: '1 km' }).click();
  await p.waitForTimeout(1500);
  const sugs = await p.locator('.sug').count();
  await p.getByRole('button', { name: 'Planı kaydet' }).click();
  await p.getByText(/kaydedildi/).waitFor();
  const code = (await p.getByText(/kaydedildi/).first().textContent()).match(/P-\d+/)[0];
  note('plan ' + code + ' (' + sugs + ' suggestions)');
  await p.getByRole('link', { name: 'Gerekçe kartı →' }).click();
  await p.getByRole('heading', { name: /Gerekçe kartı · Öneri 1/ }).waitFor();
  await p.getByText('Operatör gözüyle kontrol').waitFor();
  for (let r = 1; r <= sugs; r++) {
    await p.getByRole('radiogroup', { name: 'Öneri' }).getByRole('radio', { name: String(r), exact: true }).click();
    await p.getByRole('heading', { name: 'Gerekçe kartı · Öneri ' + r }).waitFor();
    await p.locator('ul.ops li').nth(4).waitFor();
    await p.waitForTimeout(900);
    await p.getByRole('button', { name: 'Geri dönüşü hesapla' }).click().catch(() => {});
    await p.waitForTimeout(500);
  }
  // one save per suggestion gives the money screen its "saved" answers
  for (let r = 1; r <= sugs; r++) {
    await p.getByRole('radiogroup', { name: 'Öneri' }).getByRole('radio', { name: String(r), exact: true }).click();
    await p.waitForTimeout(600);
    const k = p.getByRole('button', { name: new RegExp('^Kaydet · Öneri ' + r) });
    if (await k.count()) { await k.click().catch(() => {}); await p.waitForTimeout(700); }
  }
  await p.locator('header nav a', { hasText: 'Güven ve onay' }).click();
  await p.getByRole('button', { name: 'Tüm testleri çalıştır' }).click();
  await p.locator('.gochecks li').nth(7).waitFor();
  await p.getByText(/Dört denemenin|Bazı denemelerde/).waitFor({ timeout: 180000 }).catch(() => note('robustness text missing'));
  await p.locator('.gofirst.on').waitFor({ timeout: 20000 }).catch(() => {});
  await p.locator('#gonote').fill('Demo: ilk kurulacak yer için saha doğrulaması yapıldı.');
  await p.getByRole('button', { name: 'Onaya gönder' }).click();
  await p.getByText('Plan onaya gönderildi.').first().waitFor({ timeout: 15000 }).catch(() => note('submit text missing'));
  await p.locator('summary', { hasText: 'Diğer biçimler' }).click().catch(() => {});
  for (const f of await p.locator('details:has(summary:has-text("Diğer biçimler")) button').allInnerTexts()) {
    const dl = p.waitForEvent('download', { timeout: 20000 }).catch(() => null);
    await p.getByRole('button', { name: f.trim(), exact: true }).click().catch(() => {});
    await dl;
  }
  const pdf = p.waitForEvent('download', { timeout: 40000 }).catch(() => null);
  await p.getByRole('button', { name: 'PDF rapor' }).click().catch(() => {});
  await pdf;
  await p.waitForTimeout(1500);
  return code;
}

// ---------- decision maker: bell, open, send back / approve ----------
async function kararTour(p, approve) {
  await p.goto(WEB + '/#guven');
  await p.waitForTimeout(2000);
  await p.locator('.bellbtn').click().catch(() => {});
  await p.waitForTimeout(800);
  await p.locator('.bellpop').getByRole('button', { name: 'Planı aç' }).first().click().catch(() => {});
  await p.locator('.gochecks li').nth(7).waitFor({ timeout: 20000 }).catch(() => note('karar: no plan opened'));
  await p.locator('#goreason').fill(approve ? 'Demo: uygun, onaylıyorum.' : 'Demo: trafo için EDAŞ yanıtı bekleniyor.').catch(() => {});
  const btn = p.getByRole('button', { name: approve ? 'Onayla' : 'Geri gönder' });
  if (await btn.isEnabled().catch(() => false)) { await btn.click(); await p.waitForTimeout(1500); } else note('karar: button not enabled');
}

// ---------- field worker ----------
async function sahaTour(p) {
  await p.waitForTimeout(2500);
  for (const chip of await p.locator('.chip, .chips button').all().catch(() => [])) await chip.click().catch(() => {});
  await p.waitForTimeout(1000);
}

// ---------- admin ----------
async function adminTour(p) {
  await p.goto(WEB + '/#admin');
  await p.waitForTimeout(2500);
}

const p1 = await newPage();
await login(p1, 'demo.analist', 'Analist');
const codes = [];
for (let i = 0; i < PICKS.length; i++) {
  try { codes.push(await analystTour(p1, PICKS[i], i === 0)); await p1.locator('header nav a', { hasText: 'Yer seç' }).click(); } catch (e) { note('analyst tour ' + i + ' failed: ' + String(e).split('\n')[0]); await p1.goto(WEB + '/#ilce'); }
}
await p1.goto(WEB + '/#ilce'); await p1.waitForTimeout(1000);
await p1.locator('.plansbtn, header button', { hasText: /Planlarım/ }).first().click().catch(() => {});
await p1.waitForTimeout(1500);

const p2 = await newPage();
await login(p2, 'demo.karar', 'Karar');
await p2.waitForTimeout(1500);
await kararTour(p2, false).catch(e => note('karar tour: ' + String(e).split('\n')[0]));
const p3 = await newPage();
await login(p3, 'demo.saha', 'Saha');
await sahaTour(p3).catch(e => note('saha tour: ' + String(e).split('\n')[0]));
const p4 = await newPage();
await login(p4, 'demo.yonetici', 'Yönetici');
await adminTour(p4).catch(e => note('admin tour: ' + String(e).split('\n')[0]));

// ---------- direct calls (no UI): Yer seç answers for many kares and the four preset importance sets, plans with all their answers ----------
const tok = {};
const login2 = async role => {
  const r = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pseudonym: 'demo.' + role, role, consent_read: true, consent_store: true }) });
  tok[role] = (await r.json()).token;
};
await login2('analist'); await login2('karar');
const call = async (role, method, path, body) => {
  const r = await fetch(API + path, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok[role] }, body: body ? JSON.stringify(body) : undefined });
  const buf = Buffer.from(await r.arrayBuffer());
  put(role, method, path, body, r.status, r.headers.get('content-type'), buf);
  return r.status < 300 && /json/.test(r.headers.get('content-type') || '') ? JSON.parse(buf.toString()) : null;
};
const areas = await call('analist', 'GET', '/areas');
const did = +Object.entries(areas).find(([, v]) => v.name === 'Çankaya')[0];
const u8 = b64 => Uint8Array.from(Buffer.from(b64, 'base64'));
const f32 = b64 => { const b = Buffer.from(b64, 'base64'); return new Float32Array(b.buffer, b.byteOffset, b.length / 4); };
// spaced best kares of a window (equal weights): the places a visitor is shown first, and the ones clicked after
function sampleCells(g, k, spaceCells) {
  const n = g.nx * g.ny, inside = u8(g.inside_b64), el = u8(g.el_b64), crit = f32(g.crit_b64);
  const sc = new Float32Array(n).fill(-1);
  for (let i = 0; i < n; i++) if (inside[i] && el[i]) { let s = 0; for (let q = 0; q < 7; q++) s += crit[q * n + i]; sc[i] = s / 7; }
  const open = Array.from({ length: n }, (_, i) => sc[i] >= 0), out = [];
  while (out.length < k) {
    let bi = -1, bv = -1; for (let i = 0; i < n; i++) if (open[i] && sc[i] > bv) { bv = sc[i]; bi = i; }
    if (bi < 0) break; out.push(bi);
    const x = bi % g.nx, y = Math.floor(bi / g.nx);
    for (let dy = -spaceCells; dy <= spaceCells; dy++) for (let dx = -spaceCells; dx <= spaceCells; dx++)
      if (dx * dx + dy * dy <= spaceCells * spaceCells) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < g.nx && yy < g.ny) open[yy * g.nx + xx] = false; }
  }
  return out;
}
const WINDOWS = (process.env.WINDOWS || '0,1').split(',').map(Number);
const NCELLS = +(process.env.NCELLS || 30), NPLANS = +(process.env.NPLANS || 8);
const meta = { did, windows: {}, plans: [], presets: PRE };

async function makePlan(role, g, ys, ysRes) {
  const plan = await call(role, 'POST', '/plans', { grid_id: g.grid_id, weights: ysRes.weights_list, weight_src: 'slider', yer_sec: ys });
  if (!plan) return null;
  const id = plan.id, n = plan.picks.length;
  await call(role, 'GET', '/plans/' + id);
  await call(role, 'POST', '/grid', { cell_m: 100, center: plan.center, district_id: did, plan_id: id });
  await call(role, 'GET', `/plans/${id}/money`);
  await call(role, 'GET', `/yer-sec/${id}/warnings`);
  await call(role, 'POST', '/finance/thresholds', { inputs: {}, plan_id: id, rank: 1 });
  for (let r = 1; r <= n; r++) {
    await call(role, 'GET', `/yer-sec/${id}/suggestions/${r}/checks`);
    await call(role, 'POST', '/finance/thresholds', { inputs: {}, plan_id: id, rank: r });
    await call(role, 'POST', '/finance/evaluate-batch', { inputs: {}, per_rank: { [r]: {} }, plan_id: id, ranks: [r] });
  }
  await call(role, 'POST', '/finance/evaluate-batch', { inputs: {}, per_rank: {}, plan_id: id, ranks: plan.picks.map(q => q.seq) });
  await call(role, 'POST', `/plans/${id}/replay`);
  const job = await call(role, 'POST', '/trust', { plan_id: id });
  for (let i = 0; i < 120; i++) { const j = await call(role, 'GET', '/jobs/' + job.job_id); if (j?.status === 'done' || j?.status === 'error') break; await new Promise(r => setTimeout(r, 1500)); }
  for (const f of ['geojson', 'csv', 'gpkg', 'pdf']) await call(role, 'GET', `/plans/${id}/export?format=${f}`);
  return { id, code: plan.code, window: ys.__w, cell: ys.cell_id, preset: ys.__preset };
}

for (const w of WINDOWS) {
  const gbody = { cell_m: 100, district_id: did, neighbourhood_src: 'seffaf', window_rank: w };
  const g = await call('analist', 'POST', '/grid', gbody);
  const cells = sampleCells(g, NCELLS, 5);
  meta.windows[w] = { grid_id: g.grid_id, nx: g.nx, cells };
  note(`window ${w}: ${cells.length} sample cells`);
  const ask = async (cell, preset, radius) => {
    const ys = { cell_id: String(cell), count: 5, grid_id: g.grid_id, levels: PRE[preset], radius_m: radius };
    return { ys, res: await call('analist', 'POST', '/yer-sec', ys) };
  };
  let done = 0;
  for (const c of cells) {
    for (const radius of [500, 1000, 2000]) await ask(c, 'dengeli', radius);
    for (const pre of ['mus', 'kur', 'kaz']) await ask(c, pre, 1000);
    if (++done % 10 === 0) note(`  ${done} cells answered`);
  }
  for (let i = 0; i < Math.min(NPLANS, cells.length); i++) {
    for (const pre of i === 0 ? ['dengeli', 'mus', 'kur', 'kaz'] : ['dengeli']) {
      const { ys, res } = await ask(cells[i], pre, 1000);
      if (res?.suggestions?.length) {
        const m = await makePlan('analist', g, ys, res);
        if (m) { m.window = w; m.preset = pre; m.cell = cells[i]; meta.plans.push(m); note('  plan ' + m.code + ' window ' + w + ' cell ' + cells[i] + ' ' + pre); }
      }
    }
  }
}
// a scratch plan goes through every review step so the demo knows what each answer looks like; it is not one of the demo plans
const w0 = WINDOWS[0], g0 = await call('analist', 'POST', '/grid', { cell_m: 100, district_id: did, neighbourhood_src: 'seffaf', window_rank: w0 });
const c0 = meta.windows[w0].cells[meta.windows[w0].cells.length - 1];
const ys0 = { cell_id: String(c0), count: 5, grid_id: g0.grid_id, levels: PRE.dengeli, radius_m: 1000 };
const yr0 = await call('analist', 'POST', '/yer-sec', ys0);
const scratch = await call('analist', 'POST', '/plans', { grid_id: g0.grid_id, weights: yr0.weights_list, weight_src: 'slider', yer_sec: ys0 });
if (scratch) {
  const id = scratch.id;
  meta.scratch = id;
  await call('analist', 'GET', `/plans/${id}`);
  await call('analist', 'GET', `/plans/${id}/money`);
  await call('analist', 'POST', '/finance/evaluate-batch', { inputs: {}, per_rank: {}, plan_id: id, ranks: scratch.picks.map(q => q.seq) });
  await call('analist', 'PUT', `/plans/${id}/money`, { seq: 1, inputs: { capex_per_kw_tl: 16000, tariff_tl_per_kwh: 13 }, scenario: 'elle' });
  await call('analist', 'GET', `/plans/${id}/money`);
  await call('analist', 'GET', `/plans/${id}`);
  await call('analist', 'PUT', `/plans/${id}/my-note`, { note: 'Demo notu' });
  await call('analist', 'PUT', `/plans/${id}/mark`);
  await call('analist', 'GET', '/plans');
  await call('analist', 'DELETE', `/plans/${id}/mark`);
  await call('analist', 'POST', `/plans/${id}/field-request`, { seq: 1, note: 'Demo: yer boş mu, pano yakın mı?' });
  await call('analist', 'GET', `/plans/${id}`);
  await call('analist', 'POST', `/plans/${id}/submit`, { note: 'Demo notu' });
  await call('karar', 'POST', `/plans/${id}/seen`);
  await call('karar', 'GET', '/plans');
  await call('karar', 'POST', `/plans/${id}/return`, { reason: 'Demo gerekçesi' });
  await call('analist', 'POST', `/plans/${id}/submit`, { note: 'Demo notu' });
  await call('karar', 'POST', `/plans/${id}/approve`, { reason: 'Demo gerekçesi' });
  await call('karar', 'GET', `/plans/${id}`);
  await call('analist', 'GET', '/plans?mine=0');
  await call('analist', 'GET', '/plans');
}
// the map layers of each window (the screens ask for the window box widened by 0.02°): kept by box, the demo takes the nearest
meta.layers = [];
const layerNames = ['stations', 'substations', 'poi', 'masks', 'bus', 'metro', 'power', 'kgm', 'kgm_lines', 'landuse', 'lanes', 'osm_only_chargers', 'neighbourhoods', 'ocm', 'ses', 'land_prices'];
for (const w of WINDOWS) {
  const g = await call('analist', 'POST', '/grid', { cell_m: 100, district_id: did, neighbourhood_src: 'seffaf', window_rank: w });
  const bb = g.bbox.map((v, q) => v + (q < 2 ? -0.02 : 0.02));
  for (const name of layerNames) {
    const path = `/layers/${name}?bbox=${bb.join(',')}` + (name === 'neighbourhoods' ? '&src=seffaf' : '');
    const r = await fetch(API + path, { headers: { Authorization: 'Bearer ' + tok.analist } });
    if (r.status !== 200) continue;
    const buf = Buffer.from(await r.arrayBuffer());
    const key = `layer|${name}|${w}`;
    rec[key] = { s: 200, ct: r.headers.get('content-type'), b: buf.toString('utf8') };
    meta.layers.push({ name, w, key, bbox: bb });
  }
}
fs.mkdirSync('demo', { recursive: true });
rec['__meta__'] = { s: 200, ct: 'application/json', b: JSON.stringify(meta) };
fs.writeFileSync(OUT, JSON.stringify(rec));
await b.close();
note('written ' + OUT + ' (' + (fs.statSync(OUT).size / 1e6).toFixed(1) + ' MB, ' + Object.keys(rec).length + ' answers); page errors: ' + errors.length);
if (errors.length) console.log(errors.slice(0, 5));
