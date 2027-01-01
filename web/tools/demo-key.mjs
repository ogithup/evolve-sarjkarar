// The key under which a recorded answer is stored and looked up. The recorder (tools/record-demo.mjs) and the
// in-browser demo engine (src/demo/engine.ts) must build the same key, so the rule is this one small function
// (engine.ts has a copy, tests/unit/demokey.test.ts checks that they agree).
export const DROP_PARAMS = ['bbox', 'token', 'q_ts'];

export function canon(v) {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  return JSON.stringify(v ?? null);
}

export function normPath(path) {
  const [p, q = ''] = path.split('?');
  const ps = q.split('&').filter(Boolean).filter(x => !DROP_PARAMS.includes(x.split('=')[0])).sort();
  return ps.length ? p + '?' + ps.join('&') : p;
}

export function keyOf(role, method, path, body) {
  const b = body === undefined || body === null || body === '' ? '' : canon(typeof body === 'string' ? JSON.parse(body) : body);
  return `${role}|${method.toUpperCase()} ${normPath(path)}|${b}`;
}
