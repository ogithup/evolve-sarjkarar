import { exportName, isHtml, printTitle, printable } from '../lib/files';
import { useApp } from '../store/app';

export const API = (import.meta.env.VITE_API_URL as string) || 'http://localhost:8000';

export async function api<T = any>(path: string, opt: { method?: string; body?: unknown; raw?: boolean; signal?: AbortSignal } = {}): Promise<T> {
  const token = useApp.getState().token;
  // the single-file demo (vite --mode demo) has no server: its own engine answers from recorded data
  const send: (u: string, i: RequestInit) => Promise<Response> = import.meta.env.VITE_DEMO === '1'
    ? (u, i) => import('../demo/routes').then(m => m.demoFetch(u.slice(API.length), i))
    : fetch;
  const r = await send(API + path, {
    method: opt.method || (opt.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: opt.body ? JSON.stringify(opt.body) : undefined,
    signal: opt.signal,
  });
  if (r.status === 401) { useApp.getState().logout(); throw new Error('Oturum süresi doldu'); }
  if (!r.ok) {
    let msg = r.statusText;
    try { const j = await r.json(); msg = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail); } catch { /* keep status text */ }
    throw new Error(msg);
  }
  return (opt.raw ? r : r.json()) as Promise<T>;
}

function save(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

// Prints an HTML document from a hidden frame in which scripts cannot run. For that moment the tab takes
// the given title, which the browser's save window proposes as the file name.
function printHtml(html: string, title: string): Promise<boolean> {
  return new Promise(done => {
    document.getElementById('print-frame')?.remove();
    const f = document.createElement('iframe');
    f.id = 'print-frame';
    f.setAttribute('sandbox', 'allow-same-origin allow-modals');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    // print() inside onload would run after the title is restored, so wait one tick
    f.onload = () => setTimeout(() => {
      // a newer request has replaced this frame and prints instead
      if (!f.isConnected) return done(true);
      const old = document.title;
      document.title = title;
      try { f.contentWindow!.print(); done(true); } catch { done(false); } finally { document.title = old; }
    });
    f.srcdoc = printable(html);
    document.body.appendChild(f);
  });
}

// Downloads one export of a plan. A server without a PDF engine answers the PDF request with the HTML report:
// that report goes to the browser's print window, which saves it as a PDF, or is saved as .html if it cannot be printed.
// Returns what happened: 'file' (saved as asked), 'print' (print window) or 'html' (saved as .html).
export async function downloadExport(path: string, code: string, format: string): Promise<'file' | 'print' | 'html'> {
  const r: Response = await api(path, { raw: true });
  const type = r.headers.get('Content-Type');
  const blob = await r.blob();
  if (format === 'pdf' && isHtml(type)) {
    if (await printHtml(await blob.text(), printTitle(code))) return 'print';
    save(blob, exportName(code, format, type));
    return 'html';
  }
  save(blob, exportName(code, format, type));
  return 'file';
}
