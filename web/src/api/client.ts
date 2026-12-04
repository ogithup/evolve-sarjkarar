import { useApp } from '../store/app';

export const API = (import.meta.env.VITE_API_URL as string) || 'http://localhost:8000';

export async function api<T = any>(path: string, opt: { method?: string; body?: unknown; raw?: boolean } = {}): Promise<T> {
  const token = useApp.getState().token;
  const r = await fetch(API + path, {
    method: opt.method || (opt.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: opt.body ? JSON.stringify(opt.body) : undefined,
  });
  if (r.status === 401) { useApp.getState().logout(); throw new Error('Oturum süresi doldu'); }
  if (!r.ok) {
    let msg = r.statusText;
    try { const j = await r.json(); msg = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail); } catch { /* keep status text */ }
    throw new Error(msg);
  }
  return (opt.raw ? r : r.json()) as Promise<T>;
}

export async function download(path: string, name: string) {
  const r: Response = await api(path, { raw: true });
  const blob = await r.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
