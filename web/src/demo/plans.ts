// Plans, review steps, money values and field work of the demo: kept in memory, shaped like the server's answers
// (shapes seen in the recorded answers of a scratch plan that went through every step).
import { cellName } from '../lib/hooks';
import { batchObj, blobOf, clone, fail, json, ok, plans, rec, requests, say, nextRequestId, windowOf, nearestCell, nearestPreset, type PlanSt } from './engine';

type Who = { role: string; alias: string };
const iso = () => new Date().toISOString();

// ------------------------------------------------------------------ plan cards
const LIVE = ['review', 'approvals', 'approved', 'trust_job', 'field_request', 'money_saved', 'share_token'];
function card(ps: PlanSt) {
  const c: any = { ...ps.card };
  for (const k of LIVE) c[k] = clone(ps.obj[k]);
  c.saved = ps.marked; c.seen = ps.seen; c.my_note = ps.myNote; c.saved_at = ps.savedAt;
  if (!ps.trustRan) c.first_site = null;
  return c;
}
const fold = (s: string) => s.toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');

function pickPlan(d: any, body: any): PlanSt | null {
  const w = windowOf(body.grid_id);
  if (!w) return null;
  const preset = nearestPreset(body.yer_sec?.levels).name;
  const mine = d.meta.plans.filter((p: any) => String(p.window) === w[0]);
  const same = mine.filter((p: any) => p.preset === preset);
  const pool = same.length ? same : mine;
  const nx = w[1].nx as number, c = Number(body.yer_sec?.cell_id ?? body.yer_sec?.cell);
  const x = c % nx, y = Math.floor(c / nx);
  let best: any = null, bd = 1e18;
  for (const p of pool) { const dd = (p.cell % nx - x) ** 2 + (Math.floor(p.cell / nx) - y) ** 2; if (dd < bd) { bd = dd; best = p; } }
  void nearestCell;
  return best ? plans.get(best.id) ?? null : null;
}

// ------------------------------------------------------------------ money (GET /plans/{id}/money, PUT)
function choose(items: any[], saved: Set<number>, tie: number): any {
  const rows = items.filter(x => saved.has(x.rank) && x.result.payback_years != null);
  const never = items.filter(x => saved.has(x.rank) && x.result.payback_years == null && x.result.net_year_tl != null).map(x => x.rank);
  const missing = items.filter(x => !saved.has(x.rank) || (x.result.payback_years == null && x.result.net_year_tl == null)).map(x => x.rank).sort((a, b) => a - b);
  rows.sort((a, b) => a.result.payback_years - b.result.payback_years);
  const order: any[] = [];
  let rest = rows;
  while (rest.length) {
    const head = rest[0].result.payback_years;
    const grp = rest.filter(x => x.result.payback_years - head <= tie);
    rest = rest.filter(x => !grp.includes(x));
    grp.sort((a, b) => (b.result.npv_tl ?? -Infinity) - (a.result.npv_tl ?? -Infinity) || (b.score ?? 0) - (a.score ?? 0));
    order.push(...grp);
  }
  const best = order[0], runner = order[1];
  return { rank: best ? best.rank : null, final: !!best && !missing.length, missing, never, ranking: [...order.map(x => x.rank), ...never],
    payback_years: best ? best.result.payback_years : null, npv_tl: best ? best.result.npv_tl ?? null : null,
    runner_up: runner ? { rank: runner.rank, payback_years: runner.result.payback_years } : null,
    tie: !!runner && runner.result.payback_years - best.result.payback_years <= tie, rule: { tie_years: tie } };
}
function moneyOf(ps: PlanSt): any {
  const per = Object.fromEntries(Object.entries(ps.saved).map(([k, v]) => [k, v.inputs]));
  const out = batchObj({ plan_id: ps.obj.id, inputs: {}, per_rank: per, ranks: [] });
  if (!out) return null;
  out.saved = clone(ps.saved);
  out.choice = choose(out.items, new Set(Object.keys(ps.saved).map(Number)), 0.5);
  return out;
}
const syncMoney = (ps: PlanSt) => { ps.obj.money_saved = Object.keys(ps.saved).map(Number).sort((a, b) => a - b); };

// ------------------------------------------------------------------ field work
function cellOf(ps: PlanSt, cell: number): string {
  const w = Object.values<any>(ps.win ?? {})[0];
  return cellName(cell, w?.nx ?? 64);
}
function taskOf(ps: PlanSt, pk: any, req: any | null, sent: any[]): any {
  const last = sent.filter(r => r.plan_id === ps.obj.id && r.seq === pk.seq).slice(-1)[0];
  return { plan_id: ps.obj.id, plan: ps.obj.code, seq: pk.seq, lonlat: pk.lonlat, neighbourhood: pk.neighbourhood, district_name: ps.obj.district_name,
    cell: cellOf(ps, pk.cell), charger: pk.charger, kw: pk.kw, stability: null, checked: !!last, mine: !!last,
    requested: !!req, requested_at: req?.requested_at ?? null, request_id: req?.id ?? null, request_note: req?.note ?? null,
    last: last ? { checked_at: last.checked_at, kind: last.kind, sentence: last.sentence, status: last.status, status_at: last.status_at, status_by: last.status_by } : null };
}
const reports: any[] = [];
const seenMine = new Set<number>();
let nextReport = 7000;
const OPEN = ['istendi', 'acildi'];

async function fieldRoutes(d: any, method: string, p: string, body: any, who: Who): Promise<Response | null> {
  const tasksTpl = json('saha', 'GET', '/field/tasks') ?? { checklist: [], issue_kinds: {} };
  const openReqs = () => requests.filter(r => OPEN.includes(r.status));
  const reqView = (r: any) => {
    const ps = plans.get(r.plan_id)!;
    const pk = ps?.obj.picks.find((q: any) => q.seq === r.seq);
    return { ...r, plan: ps?.obj.code, lonlat: pk?.lonlat, neighbourhood: pk?.neighbourhood, district_idx: ps?.obj.district_id, district_name: ps?.obj.district_name,
      cell: pk ? cellOf(ps, pk.cell) : null, charger: pk?.charger, kw: pk?.kw };
  };
  if (method === 'GET' && p === '/field/tasks') {
    const latest = [...plans.values()].sort((a, b) => b.obj.id - a.obj.id).slice(0, 3);
    // plans with an open request and plans this field worker checked stay listed, however old
    const ids = new Set([...openReqs().map(r => r.plan_id), ...reports.filter(r => r.by === who.alias).map(r => r.plan_id)]);
    const asked = [...ids].map(i => plans.get(i)!).filter(x => x && !latest.includes(x));
    const out: any[] = [];
    for (const ps of [...latest, ...new Set(asked)]) for (const pk of ps.obj.picks) out.push(taskOf(ps, pk, openReqs().find(r => r.plan_id === ps.obj.id && r.seq === pk.seq) ?? null, reports));
    out.sort((a, b) => Number(b.requested) - Number(a.requested));
    return ok({ ...tasksTpl, tasks: out });
  }
  if (method === 'GET' && p === '/field/requests') return ok({ requests: openReqs().map(reqView), unopened: openReqs().filter(r => r.status === 'istendi').length });
  let mm: RegExpMatchArray | null;
  if (method === 'POST' && (mm = p.match(/^\/field\/requests\/(\d+)\/opened$/))) {
    const r = requests.find(x => x.id === +mm![1]);
    if (r && r.status === 'istendi') { r.status = 'acildi'; r.opened_at = iso(); }
    return ok(r ? reqView(r) : { ok: true });
  }
  if (method === 'PATCH' && (mm = p.match(/^\/field\/requests\/(\d+)$/))) {
    const r = requests.find(x => x.id === +mm![1]);
    if (!r) return fail(404, 'istek bulunamadı');
    if (body?.cancel) { r.status = 'geri_cekildi'; r.done_at = iso(); } else if (body?.note !== undefined) r.note = body.note;
    const ps = plans.get(r.plan_id);
    if (ps && body?.cancel) ps.obj.field_request = ps.obj.field_request.filter((s: number) => s !== r.seq);
    return ok(reqView(r));
  }
  if (method === 'POST' && p === '/field/checks') {
    const ps = plans.get(body.plan_id);
    const pk = ps?.obj.picks.find((q: any) => q.seq === body.seq);
    if (!ps || !pk) return fail(404, 'plan ya da öneri bulunamadı');
    const kinds = tasksTpl.issue_kinds || {};
    const issues: string[] = body.issues || [];
    const answers = { site_ok: body.site_ok ?? null, open_24_7: body.open_24_7 ?? null, accessible_parking: body.accessible_parking ?? null, panel_near: body.panel_near ?? null };
    const bad = issues.length > 0 || Object.values(answers).some(v => v === false);
    const sentence = issues.length ? issues.map(i => kinds[i] || i).join(', ') + '.' : bad ? 'Bazı maddeler uygun değil.' : 'Sorun yok.';
    const rep = { id: nextReport++, plan_id: ps.obj.id, plan: ps.obj.code, seq: pk.seq, lonlat: pk.lonlat, district_idx: ps.obj.district_id, district_name: ps.obj.district_name,
      neighbourhood: pk.neighbourhood, cell: cellOf(ps, pk.cell), answers, issues, issue_labels: issues.map(i => kinds[i] || i), note: body.note ?? null, has_photo: !!body.photo_b64,
      checked_at: body.checked_at || iso(), by: who.alias, status: 'yeni', status_by: null, status_at: null, kind: bad ? 'sorun' : 'ok', sentence };
    if (!reports.some(r => r.client === body.client_uuid)) reports.unshift({ ...rep, client: body.client_uuid });
    const rq = requests.find(r => r.id === body.request_id) ?? openReqs().find(r => r.plan_id === ps.obj.id && r.seq === pk.seq);
    if (rq) { rq.status = 'yapildi'; rq.done_at = iso(); rq.field_check_id = rep.id; }
    return ok({ ok: true, id: rep.id });
  }
  if (method === 'GET' && p === '/field/reports') {
    const list = reports.map(({ client: _c, ...r }) => r);
    return ok({ reports: list, unseen: list.filter(r => r.status === 'yeni').length, days: 30 });
  }
  if (method === 'PATCH' && (mm = p.match(/^\/field\/reports\/(\d+)$/))) {
    const r = reports.find(x => x.id === +mm![1]);
    if (!r) return fail(404, 'rapor bulunamadı');
    r.status = body.status; r.status_by = who.alias; r.status_at = iso(); seenMine.delete(r.id);
    const { client: _c, ...out } = r;
    return ok(out);
  }
  if (method === 'GET' && p === '/field/my-reports') {
    const mine = reports.filter(r => r.by === who.alias && r.status !== 'yeni').map(({ client: _c, ...r }) => ({ ...r, unread: !seenMine.has(r.id) }));
    return ok({ reports: mine, unread: mine.filter(r => r.unread).length });
  }
  if (method === 'POST' && p === '/field/my-reports/seen') { for (const r of reports) if (r.by === who.alias && r.status !== 'yeni') seenMine.add(r.id); return ok({ ok: true }); }
  if (method === 'GET' && /^\/field\/reports\/\d+\/photo$/.test(p)) return fail(404, 'fotoğraf yok');
  return null;
}

// ------------------------------------------------------------------ plan routes
export async function planRoutes(d: any, method: string, p: string, q: URLSearchParams, body: any, who: Who): Promise<Response | null> {
  if (p.startsWith('/field/')) return fieldRoutes(d, method, p, body, who);

  if (method === 'POST' && p === '/plans') {
    const ps = pickPlan(d, body);
    if (!ps) return fail(404, 'Bu pencere için demoda plan yok');
    const w = windowOf(body.grid_id)!;
    const asked = Number(body.yer_sec?.cell_id ?? body.yer_sec?.cell);
    if (ps.obj.yer_sec?.cell !== asked) say('Demo: plan, seçtiğin kareye en yakın hazır örnek plana bağlandı (' + ps.obj.code + ').');
    void w;
    return ok(clone(ps.obj));
  }

  if (method === 'GET' && p === '/plans') {
    let list = [...plans.values()].sort((a, b) => b.obj.id - a.obj.id);
    if (who.role === 'karar') list = list.filter(x => x.ever);
    let out = list.map(card);
    const st = q.get('state');
    if (st) out = out.filter(x => st.split(',').includes(x.review.state));
    const qq = q.get('q');
    if (qq?.trim()) {
      const needle = fold(qq.trim());
      out = out.filter(x => fold([x.code, x.district_name, x.created_by_alias, x.my_note, x.yer_sec?.mahalle, x.yer_sec?.cell_id, ...(x.picks || []).map((k: any) => k.neighbourhood)].filter(Boolean).join(' ')).includes(needle));
    }
    return ok(out);
  }

  let mm = p.match(/^\/plans\/(\d+)(?:\/([a-z-]+))?$/);
  if (!mm) {
    if (method === 'POST' && p === '/trust') {
      const ps = plans.get(body?.plan_id);
      if (ps) { ps.trustRan = true; const e = rec(who.role, 'POST', '/trust', { plan_id: ps.obj.id }); if (e) { ps.obj.trust_job = { at: iso(), id: ps.jobId, role: who.role }; return blobOf(e); } }
    }
    return null;
  }
  const id = +mm[1], act = mm[2];
  const ps = plans.get(id);
  if (!ps) return null;

  if (method === 'GET' && !act) {
    const o = clone(ps.obj);
    o.field_requests = requests.filter(r => r.plan_id === id);
    o.field = reports.filter(r => r.plan_id === id).map(({ client: _c, answers, ...r }) => ({ ...r, ...answers })).reverse();
    return ok(o);
  }
  if (method === 'GET' && act === 'money') { const m = moneyOf(ps); return m ? ok(m) : fail(404, 'para değerleri demoda kayıtlı değil'); }
  if (method === 'PUT' && act === 'money') {
    const vals = Object.fromEntries(Object.entries(body.inputs || {}).filter(([, v]) => v != null));
    if (Object.keys(vals).length) ps.saved[body.seq] = { inputs: vals, scenario: body.scenario, by: who.role, at: iso() }; else delete ps.saved[body.seq];
    syncMoney(ps);
    return ok(moneyOf(ps));
  }
  if (method === 'POST' && act === 'seen') { ps.seen = true; return ok({ plan_id: id, saved: ps.marked, seen: true, my_note: ps.myNote, saved_at: ps.savedAt }); }
  if (method === 'PUT' && act === 'mark') { ps.marked = true; ps.savedAt = iso(); return ok({ plan_id: id, saved: true, seen: ps.seen, my_note: ps.myNote, saved_at: ps.savedAt }); }
  if (method === 'DELETE' && act === 'mark') { ps.marked = false; ps.savedAt = null; return ok({ plan_id: id, saved: false, seen: ps.seen, my_note: ps.myNote, saved_at: null }); }
  if (method === 'PUT' && act === 'my-note') { ps.myNote = (body?.note ?? '').trim() || null; return ok({ plan_id: id, saved: ps.marked, seen: ps.seen, my_note: ps.myNote, saved_at: ps.savedAt }); }

  const rv = ps.obj.review;
  const push = (h: any) => { rv.history = [...(rv.history || []), h]; };
  if (method === 'POST' && act === 'submit') {
    if (who.role !== 'analist') return fail(403, "role '" + who.role + "' cannot use this");
    const at = iso(), note = (body?.note ?? '').trim() || null;
    ps.obj.review = { ...rv, state: 'gonderildi', note, reason: null, at, by: who.role };
    push({ at, by: who.role, note, state: 'gonderildi', reason: null });
    ps.ever = true;
    if (ps.trustRan) ps.obj.trust_job = { at, id: ps.jobId, role: who.role };
    return ok(clone(ps.obj));
  }
  if (method === 'POST' && (act === 'return' || act === 'approve')) {
    if (who.role !== 'karar') return fail(403, act === 'approve' ? 'only the decision maker role approves' : "role '" + who.role + "' cannot use this");
    const at = iso(), reason = (body?.reason ?? '').trim() || null, state = act === 'approve' ? 'onaylandi' : 'geri_gonderildi';
    ps.obj.review = { ...rv, state, reason, at, by: who.role };
    push({ at, by: who.role, state, reason });
    if (act === 'approve') { ps.obj.approvals = [...(ps.obj.approvals || []), { role: who.role, reason, approved_at: at, snapshot_id: ps.obj.snapshot_id }]; ps.obj.approved = true; }
    return ok(clone(ps.obj));
  }
  if (method === 'POST' && act === 'field-request') {
    const seq = body?.seq;
    if (!ps.obj.picks.some((k: any) => k.seq === seq)) return fail(404, 'öneri bulunamadı');
    let r = requests.find(x => x.plan_id === id && x.seq === seq && OPEN.includes(x.status));
    if (!r) {
      r = { id: nextRequestId(), plan_id: id, seq, note: (body?.note ?? '').trim() || null, status: 'istendi', by: who.alias, requested_at: iso(), opened_at: null, done_at: null, field_check_id: null };
      requests.push(r);
    }
    ps.obj.field_request = [...new Set([...(ps.obj.field_request || []), seq])].sort((a: number, b: number) => a - b);
    return ok({ plan_id: id, field_request: ps.obj.field_request, request: r });
  }
  return null;
}
