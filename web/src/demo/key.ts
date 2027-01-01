// Same rule as tools/demo-key.mjs (the recorder); tests/unit/demokey.test.ts checks that the two agree.
export const DROP_PARAMS = ['bbox', 'token', 'q_ts'];

export function canon(v: any): string {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  return JSON.stringify(v ?? null);
}

export function normPath(path: string): string {
  const [p, q = ''] = path.split('?');
  const ps = q.split('&').filter(Boolean).filter(x => !DROP_PARAMS.includes(x.split('=')[0])).sort();
  return ps.length ? p + '?' + ps.join('&') : p;
}

export function keyOf(role: string, method: string, path: string, body?: any): string {
  const b = body === undefined || body === null || body === '' ? '' : canon(typeof body === 'string' ? JSON.parse(body) : body);
  return `${role}|${method.toUpperCase()} ${normPath(path)}|${b}`;
}
