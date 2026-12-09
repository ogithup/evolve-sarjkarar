import { describe, expect, it } from 'vitest';
import { exportName, isHtml, printTitle, printable } from '../../src/lib/files';

describe('name of a downloaded export file', () => {
  it('uses the format as the extension', () => {
    expect(exportName('P-01', 'geojson', 'application/geo+json')).toBe('sarjkarar_P-01.geojson');
    expect(exportName('P-01', 'gpkg', 'application/geopackage+sqlite3')).toBe('sarjkarar_P-01.gpkg');
    expect(exportName('P-01', 'csv', 'text/csv; charset=utf-8')).toBe('sarjkarar_P-01.csv');
  });
  it('keeps .pdf when the server really sent a PDF', () => {
    expect(exportName('P-01', 'pdf', 'application/pdf')).toBe('sarjkarar_P-01.pdf');
  });
  it('names the file .html when the server answered the PDF request with the HTML report', () => {
    expect(exportName('P-01', 'pdf', 'text/html; charset=utf-8')).toBe('sarjkarar_P-01.html');
  });
  it('falls back to the format when the content type is unknown', () => {
    expect(exportName('P-01', 'pdf', null)).toBe('sarjkarar_P-01.pdf');
  });
});

describe('HTML answer check', () => {
  it('recognises an HTML content type', () => {
    expect(isHtml('text/html; charset=utf-8')).toBe(true);
    expect(isHtml('TEXT/HTML')).toBe(true);
  });
  it('does not take other types for HTML', () => {
    expect(isHtml('application/pdf')).toBe(false);
    expect(isHtml(null)).toBe(false);
  });
});

describe('HTML report prepared for the print window', () => {
  const head = '<!DOCTYPE html>\n<html lang="tr"><head><meta charset="utf-8"><title>Rapor P-01</title>\n<style>th{background:#eef2fb}</style>';
  const body = '<body>\n<h1>Rapor · P-01</h1><table><tr><th>Sıra</th></tr></table>\n</body></html>';
  const added = (out: string, before: string, after: string) => out.slice(before.length, out.length - after.length);

  it('adds one style element at the end of the head and leaves the report as it is', () => {
    const out = printable(head + '</head>' + body);
    expect(out.startsWith(head)).toBe(true);
    expect(out.endsWith('</head>' + body)).toBe(true);
    expect(added(out, head, '</head>' + body)).toMatch(/^<style>[^<]+<\/style>$/);
  });
  it('finds the end of the head in upper case too', () => {
    const out = printable(head + '</HEAD>' + body);
    expect(out.endsWith('</HEAD>' + body)).toBe(true);
    expect(added(out, head, '</HEAD>' + body)).toMatch(/^<style>[^<]+<\/style>$/);
  });
  it('puts the rules first when the document has no head', () => {
    expect(printable('<p>Rapor</p>')).toMatch(/^<style>[^<]+<\/style><p>Rapor<\/p>$/);
  });
  it('asks for the paper size and the margins of the server\'s own PDF', () => {
    expect(printable(head + '</head>' + body)).toContain('@page{size:A4;margin:18mm 16mm;');
  });
  it('claims the top and the bottom page margin, so that Chromium prints no date or address line there', () => {
    const out = printable(head + '</head>' + body);
    expect(out).toContain('@top-left{content:""}');
    expect(out).toContain('@bottom-left{content:""}');
  });
  it('keeps background colours such as the tint of the table headings', () => {
    expect(printable(head + '</head>' + body)).toContain('print-color-adjust:exact');
  });
});

describe('tab title while the report is printed', () => {
  it('is the name of the other export files without an extension, which the save window completes with .pdf', () => {
    expect(printTitle('P-01')).toBe('sarjkarar_P-01');
  });
});
