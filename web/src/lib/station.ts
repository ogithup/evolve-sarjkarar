/** Station card (ONB-02, 04, 08) and the DC/AC cluster ring (ONB-13): HTML only, no map code. */
import { popupHtml } from './popup';
const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export type Sockets = { cur: 'DC' | 'AC'; type: string; count: number; kw: string[] };

/** "1 × DC CCS 30 kW · 1 × AC Type 2 22 kW · 1 × AC Type 2 20 kW" -> one entry per current and plug type. */
export function parseSockets(text: unknown): Sockets[] {
  const out: Sockets[] = [];
  for (const part of String(text ?? '').split('·')) {
    const m = /(\d+)\s*×\s*(DC|AC)\s+(.*?)\s*([\d.,]+)\s*kW/.exec(part);
    if (!m) continue;
    const cur = m[2] as 'DC' | 'AC', type = m[3].trim();
    let row = out.find(x => x.cur === cur && x.type === type);
    if (!row) out.push(row = { cur, type, count: 0, kw: [] });
    row.count += +m[1];
    if (!row.kw.includes(m[4])) row.kw.push(m[4]);
  }
  return out.sort((x, y) => (x.cur === y.cur ? 0 : x.cur === 'DC' ? -1 : 1));
}

/** Station card of the sprint plan mock-up (ONB-02, 04, 08): socket boxes, price boxes, count / do not count.
 *  Prices and field notes have no source yet and say so. `p.seq` is the EPDK record number. */
export function stationCardHtml(p: Record<string, any>, ignored: boolean, rival: boolean): string {
  let socks = parseSockets(p.sockets);
  if (!socks.length) {                                    // no socket text: only the counts are known
    if (p.n_dc > 0) socks.push({ cur: 'DC', type: '', count: p.n_dc, kw: p.kw > 0 ? [String(p.kw)] : [] });
    if (p.n_ac > 0) socks.push({ cur: 'AC', type: '', count: p.n_ac, kw: [] });
  }
  const curs = (['DC', 'AC'] as const).filter(c => socks.some(x => x.cur === c));
  const sub = [p.brand, p.epdk_no && 'EPDK ' + p.epdk_no, p.address].filter(Boolean).map(esc).join(' · ');
  let h = `<div class="st-head"><b>${esc(p.name || 'Şarj istasyonu')}</b><div class="hint">${sub}</div></div>`;
  if (p.kind === 'private') h += '<div class="hint">Özel (halka açık değil)</div>';
  if (p.odd) h += '<div class="bad">Dikkat: bu yerdeki bir EPDK kaydının adresi Ankara dışını gösteriyor.</div>';
  if (socks.length) {
    h += '<div class="st-grid">' + socks.map(x => `<div class="st-box ${x.cur.toLowerCase()}"><b>${esc(x.count)} × ${x.cur}${x.type ? ' ' + esc(x.type) : ''}</b>`
      + `<span>${x.kw.length ? esc(x.kw.join(' / ')) + ' kW' : 'güç bilinmiyor'}</span></div>`).join('') + '</div>';
    h += '<div class="st-grid">' + curs.map(c => `<div class="st-price ${c.toLowerCase()}"><span>${c} fiyat</span><b>… ₺/kWh</b><span>veri aranıyor</span></div>`).join('') + '</div>';
  }
  h += '<div class="hint">Saha notu: veri aranıyor (saha ziyaretiyle girilecek)</div>';
  if (rival && p.seq > 0) {
    h += '<div class="rival"><h6>Rakip hesabında</h6><div class="st-seg" role="group">'
      + `<button data-act="count" aria-pressed="${!ignored}">Say</button>`
      + `<button data-act="${ignored ? 'none' : 'show'}" aria-pressed="${ignored}">Göz ardı et</button></div>`
      + (ignored ? '' : '<div class="reasonbox" hidden><input class="reason" aria-label="Göz ardı gerekçesi" placeholder="Gerekçe (zorunlu)" maxlength="300">'
        + '<button class="btn sm" data-act="ignore">Gerekçeyle göz ardı et</button></div>')
      + '<div class="hint">“Göz ardı et” gerekçe ister. İşaretli istasyon rakip puanına katılmaz.</div></div>';
  }
  return h + `<details class="st-more"><summary>Tüm kayıt bilgileri</summary>${popupHtml('stations', p)}</details>`;
}

/** Ring of a station cluster: orange = DC share, green = AC, grey = private. */
export function donutHtml(n: number, dc: number, ac: number): string {
  const total = Math.max(1, n), a = (360 * dc) / total, b = a + (360 * ac) / total;
  return `<span class="donut" style="background:conic-gradient(#E4600F 0 ${a}deg,#27907B ${a}deg ${b}deg,#8a8f99 ${b}deg 360deg)"><span>${n}</span></span>`;
}
