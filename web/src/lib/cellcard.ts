import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { nf, t } from '../i18n';

export const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const KGM_T = ['', '0–2.999', '3.000–5.999', '6.000–9.999', '10.000–19.999', '20.000–49.999', '50.000 ve üstü'];

/** Facts about one cell from the server (opening hours, wheelchair access, the EPDK site on it, neighbourhood, KGM). */
export function useCellInfo(gridId: string | undefined, i: number | null | undefined) {
  return useQuery({ queryKey: ['cellinfo', gridId, i], enabled: !!gridId && i != null && i >= 0, staleTime: Infinity,
    queryFn: () => api(`/grid/${gridId}/cell/${i}`) });
}

/** The demo's "whereT": registered vs WorldPop population, the KGM road class and count, a link to the parcel search. */
export function contextHtml(c: any, lonlat: [number, number]): string {
  const L: string[] = [];
  if (c?.mahalle?.off) L.push(`${esc(c.mahalle.name)}: kayıtlı nüfus ${nf(c.mahalle.off)} (Şeffaf Ankara); aynı sınırda WorldPop 2023 ≈ ${nf(c.mahalle.pop)}.`);
  if (c?.kgm_line) L.push(`${c.kgm_line.m} m ötedeki ${c.kgm_line.motorway ? 'otoyol' : 'devlet yolu'} kesimi KGM’ye göre günde ${KGM_T[c.kgm_line.cls]} taşıt sınıfında (2025); puana girmez.`);
  if (c?.kgm) L.push(`En yakın KGM sayım noktası ${String(c.kgm.km).replace('.', ',')} km uzakta: ${nf(c.kgm.aadt)} taşıt/gün (2025${c.kgm.road ? ', ' + esc(c.kgm.road) : c.kgm.motorway ? ', otoyol' : ''}); puana girmez.`);
  L.push(`Koordinat: ${lonlat[1].toFixed(5)}, ${lonlat[0].toFixed(5)}. Parsel bilgisi için <a href="https://parselsorgu.tkgm.gov.tr/#ara/cografi/${lonlat[1].toFixed(6)}/${lonlat[0].toFixed(6)}" target="_blank" rel="noopener">TKGM Parsel Sorgu</a>’da bu koordinatı arayın.`);
  return L.join(' ');
}

/** One of five words for a 0-1 value (limits 0,20 / 0,40 / 0,60 / 0,80), from the layer's own word list. */
export function valueWord(key: string, v: number): string {
  const w = t('vk.words.' + key).split('|');
  if (w.length < 5) return '';
  return w[v < 0.2 ? 0 : v < 0.4 ? 1 : v < 0.6 ? 2 : v < 0.8 ? 3 : 4];
}

/** "650 m" below a kilometre, "1,3 km" above. */
export const distText = (m: number) => (m < 1000 ? `${nf(Math.round(m / 10) * 10)} m` : `${nf(m / 1000, 1)} km`);

/** Share of the scored cells whose value is lower than v: `sorted` holds those values in ascending order. */
export function rankOf(sorted: Float64Array, v: number): number {
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < v) lo = mid + 1; else hi = mid; }
  return sorted.length ? lo / sorted.length : 0;
}

export type CardIn = {
  name: string; mah?: string; layer?: string; layerLabel?: string; color?: string; value?: number; rank?: number; approx?: boolean;
  masked?: string; source?: string; info?: any;
};

/** The cell card of the data screen (see docs/design: Veri ekranı kart sadeleştirme): where, the value with a word and a bar,
 *  at most three plain sentences, the station on the cell, and a facility line only when something is known about it. */
export function cardHtml(c: CardIn): string {
  const d = c.info;
  const head = `<div class="vk-h"><strong>Kare ${esc(c.name)}</strong>${c.mah ? `<div class="vk-sub">${esc(c.mah)}</div>` : ''}</div>`;
  const site = d?.site;
  if (c.masked) {
    return head + `<div class="vk-elim">${t('vk.elim', { why: esc(c.masked) })}</div>`
      + (site ? `<div class="vk-site">${t('vk.siteElim', { name: esc(site.name) })}</div>` : '');
  }
  let out = head;
  if (c.layer && c.value != null) {
    const v = c.value, word = valueWord(c.layer, v), col = c.color || '#2456C8';
    out += `<div class="vk-main"><span class="vk-lab">${esc(c.layerLabel || '')}</span>${word ? `<span class="vk-word" style="color:${col};border-color:${col}">${esc(word)}</span>` : ''}`
      + `<span class="vk-val">${v.toFixed(2).replace('.', ',')}</span></div>`
      + `<div class="vk-bar"><i style="width:${Math.round(100 * Math.max(0, Math.min(1, v)))}%;background:${col}"></i></div>`;
  }
  const L: string[] = [];
  if (!d) L.push(`<span class="hint">${t('vk.loading')}</span>`);
  else {
    const k = c.layer;
    if (k === 'nufus' && d.people_400m != null) L.push(t('vk.people', { n: nf(d.people_400m) }));
    if (k === 'elektrik' && d.trafo_m != null) L.push(t('vk.trafo', { d: distText(d.trafo_m) }));
    if (k === 'rakip' && d.dc_m != null) L.push(t('vk.dc', { d: distText(d.dc_m) }));
    if (k === 'anayol' && d.road_m != null) L.push(t('vk.road', { d: distText(d.road_m) }));
    if (k === 'trafik' && d.context?.kgm) L.push(t('vk.kgm', { km: String(d.context.kgm.km).replace('.', ','), n: nf(d.context.kgm.aadt) }));
  }
  if (c.layer && c.rank != null && t('vk.rank.' + c.layer) !== 'vk.rank.' + c.layer) L.push(t('vk.rank.' + c.layer, { p: Math.round(100 * c.rank) }));
  const m = d?.context?.mahalle;
  if (c.layer === 'nufus' && m?.off) L.push(t('vk.mahPop', { mah: esc(m.name), n: nf(m.off) }));
  if (L.length) out += `<ul class="vk-ul">${L.slice(0, 3).map(x => `<li>${x}</li>`).join('')}</ul>`;
  if (c.approx && c.layer) out += `<div class="vk-approx">${t('vk.approx.' + c.layer)}</div>`;
  if (site) out += `<div class="vk-site">${t('vk.site', { name: esc(site.name), brand: site.brand ? ' (' + esc(site.brand) + ')' : '', dc: site.n_dc, ac: site.n_ac })}</div>`;
  const f = d?.facility, known = (x?: string) => !!x && !x.startsWith('bilinmiyor') && x !== 'yok';
  if (f && (known(f.hours) || known(f.wheelchair))) {
    out += `<div class="vk-fac">${[known(f.hours) ? t('vk.hours', { h: esc(f.hours) }) : '', known(f.wheelchair) ? t('vk.wheel', { w: esc(f.wheelchair) }) : ''].filter(Boolean).join(' · ')}</div>`;
  }
  if (c.source) out += `<div class="vk-f">${esc(c.source)}</div>`;
  return out;
}
