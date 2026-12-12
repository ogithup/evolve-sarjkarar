/** Station card v2 (ONB-02, 04, 08) and the DC/AC cluster ring (ONB-13): HTML only, no map code. */
const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The extra part under the station popup: sockets, price, "count / do not count". `id` is the EPDK record number. */
export function stationExtraHtml(p: Record<string, any>, ignored: boolean): string {
  const chips: string[] = [];
  if (p.n_dc > 0) chips.push(`<span class="chipst dc">${esc(p.n_dc)} × DC${p.kw > 0 ? ' · en çok ' + esc(p.kw) + ' kW' : ''}</span>`);
  if (p.n_ac > 0) chips.push(`<span class="chipst ac">${esc(p.n_ac)} × AC</span>`);
  let h = chips.length ? `<div class="chips">${chips.join(' ')}</div>` : '';
  h += '<div class="hint">₺/kWh: veri aranıyor (saha ziyaretiyle girilecek)</div>';
  if (!(p.seq > 0)) return h;
  h += '<div class="rival"><b>Rakip hesabında</b>';
  h += ignored
    ? ' <span class="bad">göz ardı edildi</span><div class="acts"><button class="btn sm" data-act="count">Yeniden say</button></div>'
    : ' sayılıyor<input class="reason" aria-label="Göz ardı gerekçesi" placeholder="Gerekçe (zorunlu)" maxlength="300">'
      + '<div class="acts"><button class="btn sm" data-act="ignore">Göz ardı et</button></div>';
  return h + '<div class="hint">İşaret kaydedilir; puan hesabı bunu henüz okumuyor.</div></div>';
}

/** Ring of a station cluster: blue = DC share, green = AC, grey = private. */
export function donutHtml(n: number, dc: number, ac: number): string {
  const total = Math.max(1, n), a = (360 * dc) / total, b = a + (360 * ac) / total;
  return `<span class="donut" style="background:conic-gradient(#2456C8 0 ${a}deg,#27907B ${a}deg ${b}deg,#8a8f99 ${b}deg 360deg)"><span>${n}</span></span>`;
}
