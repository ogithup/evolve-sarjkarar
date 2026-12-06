// Export downloads. The server answers a PDF request with the HTML report when it has no PDF engine
// (services/exporting.py pdf_bytes), so the file name follows what really arrived.

export function isHtml(contentType: string | null): boolean {
  return !!contentType && contentType.toLowerCase().startsWith('text/html');
}

export function exportName(code: string, format: string, contentType: string | null): string {
  const ext = format === 'pdf' && isHtml(contentType) ? 'html' : format;
  return `sarjkarar_${code}.${ext}`;
}

// Page setup of the server's own PDF (A4 and the margins of pdf_bytes) for a report that the browser prints.
// The two empty margin boxes keep Chromium's date and address lines off the page.
const PRINT_RULES = '@page{size:A4;margin:18mm 16mm;@top-left{content:""}@bottom-left{content:""}}'
  + 'html{-webkit-print-color-adjust:exact;print-color-adjust:exact}';

export function printable(html: string): string {
  const style = `<style>${PRINT_RULES}</style>`;
  const end = html.search(/<\/head>/i);
  return end < 0 ? style + html : html.slice(0, end) + style + html.slice(end);
}

// Tab title while the report is printed: the browser's save window proposes it as the file name.
export function printTitle(code: string): string {
  return `sarjkarar_${code}`;
}
