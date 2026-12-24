// Text of the card that opens when a mark of a map layer is clicked: plain Turkish instead of the
// field names of /layers/{name}. Class limits, names and codes follow the demo and its build scripts
// (KGM 2025 maps; OSM land use, places and power lines).

export const KGM_CLASSES = ['0–2.999', '3.000–5.999', '6.000–9.999', '10.000–19.999', '20.000–49.999', '50.000 ve üstü'];
export const LAND_KINDS = ['', 'Konut alanı', 'Sanayi alanı', 'Ticaret alanı'];
const STATION_KIND: Record<string, string> = { dc: 'Halka açık DC', ac: 'Halka açık AC', private: 'Özel (halka açık değil)' };
const POWER_KIND = ['İletim hattı', 'Dağıtım hattı', 'Kablo hattı'];   // OSM power = line, minor_line, cable
// place categories 1..9 as the demo's build script names them
const POI_CAT = ['', 'AVM', 'Süpermarket', 'Diğer mağaza', 'Yeme-içme', 'Diğer hizmet', 'Otopark', 'Akaryakıt istasyonu', 'Ulaşım durağı', 'Otoyol tesisi'];
const OPENING = ['bilinmiyor', '7/24', 'belirli saatler'];             // OSM opening_hours: none, round the clock, anything else
const WHEELCHAIR = ['bilinmiyor', 'var', 'yok'];

const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const nf = (v: unknown) => Number(v).toLocaleString('tr-TR');
const coords = (lat: number, lon: number, z = 16) => `Koordinat: ${Number(lat).toFixed(5)}, ${Number(lon).toFixed(5)} · <a href="https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=${z}/${lat}/${lon}" target="_blank" rel="noopener">haritada aç</a>`;
const obj = (v: unknown): any => (typeof v === 'string' ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v);   // MapLibre turns nested objects into JSON text
const one = (v: unknown) => Number(v).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
const RENT_KIND: Record<string, string> = { kira: 'Kira ilanı', satis: 'Arsa satış ilanı' };
const has = (v: unknown) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));

/** One short line for the pointer tooltip of a mark (the card with the details opens on click). */
export function hoverHtml(layer: string, p: Record<string, any>): string {
  switch (layer) {
    case 'stations': return `<b>${esc(p.name || 'Şarj istasyonu')}</b><br>${STATION_KIND[p.kind] ?? ''}${p.kw > 0 ? ' · ' + esc(p.kw) + ' kW' : ''}`;
    case 'substations': return `<b>Trafo merkezi ≈</b> ${p.kv > 0 ? esc(p.kv) + ' kV' : ''}`;
    case 'poi': return `<b>${POI_CAT[p.cat] ?? 'Yer'}</b>`;
    case 'bus': return '<b>Otobüs durağı</b>';
    case 'metro': return '<b>Metro girişi</b>';
    case 'kgm': return `<b>KGM sayımı</b> ${has(p.aadt) ? nf(p.aadt) + ' taşıt/gün' : ''}`;
    case 'kgm_lines': return `<b>KGM hacim sınıfı</b> ${KGM_CLASSES[p.cls - 1] ?? ''}`;
    case 'lanes': return `${esc(p.lanes)} şerit`;
    case 'landuse': return `<b>${LAND_KINDS[p.kind] ?? 'Arazi kullanımı'}</b>`;
    case 'ses': return `<b>${esc(p.district)}</b> · TÜİK SES skoru ${one(p.score)}`;
    case 'land_prices': return `<b>${RENT_KIND[p.kind] ?? 'İlan'}</b> ${one(p.tl_per_m2)} ${p.kind === 'kira' ? '₺/m²/yıl' : '₺/m²'}`;
    case 'power': return `<b>${POWER_KIND[p.kind] ?? 'Enerji hattı'}</b>`;
    case 'ocm': return '<b>Open Charge Map kaydı</b>';
    case 'osm_only_chargers': return `<b>${esc(p.name || 'Şarj noktası')}</b><br>EPDK’da karşılığı yok`;
    default: return '';
  }
}

export function popupHtml(layer: string, p: Record<string, any>): string {
  const L: string[] = [];
  const add = (s: string | false | null | undefined | 0) => { if (s) L.push(s); };
  switch (layer) {
    case 'stations':
      add(`<b>${esc(p.name || 'Şarj istasyonu')}</b>`);
      add(p.brand && esc(p.brand));
      add(STATION_KIND[p.kind]);
      add(p.sockets && esc(p.sockets));
      add(p.kw > 0 && `En yüksek güç: ${esc(p.kw)} kW`);
      add(p.address && esc(p.address));
      add(p.epdk_no && `EPDK no: ${esc(p.epdk_no)}${p.n_rec > 1 ? ` (${p.n_rec} kayıt, 50 m içinde tek yer)` : ''}`);
      add(p.green && 'Yeşil şarj istasyonu');
      add(p.odd && '<span style="color:#8C1D18">Dikkat: bu yerdeki bir EPDK kaydının adresi Ankara dışını gösteriyor. Adres ya da koordinat hatalı olabilir.</span>');
      add(has(p.seq) && p.seq > 0 && has(p.seq_cut) && `Kayıt sırası: no ${nf(p.seq)}, ${p.seq <= p.seq_cut ? 'yaklaşık 2023 sonu ya da öncesi' : 'yaklaşık 2024 ya da sonrası'} (tahmin)`);
      add(has(p.dist_year) && `Dağıtım şirketi belgesinde yazan yıl: ${esc(p.dist_year)}`);
      add(has(p.ocm_year) ? `Open Charge Map’te bu yerde ${esc(p.ocm_year)} yılında eklenmiş bir kayıt var.` : has(p.seq_cut) && 'Open Charge Map’te bu yerde kayıt yok.');
      add(has(p.c_lat) && has(p.c_lon) && coords(p.c_lat, p.c_lon, 18));
      break;
    case 'substations':
      add('<b>Trafo merkezi ≈</b>');
      add(p.kv > 0 ? `${esc(p.kv)} kV` : 'gerilim bilinmiyor');
      add('OpenStreetMap');
      break;
    case 'poi':
      add(`<b>${POI_CAT[p.cat] ?? 'Yer'}</b>`);
      add(`Açılış: ${OPENING[p.opening] ?? OPENING[0]}`);
      add(`Engelli erişimi: ${WHEELCHAIR[p.wheelchair] ?? WHEELCHAIR[0]}`);
      add('OpenStreetMap');
      break;
    case 'bus':
      add('<b>Otobüs durağı</b>');
      add('OpenStreetMap');
      break;
    case 'metro':
      add('<b>Metro girişi</b>');
      add('OpenStreetMap');
      break;
    case 'kgm':
      add('<b>KGM trafik sayımı 2025</b>');
      add(has(p.aadt) && `${nf(p.aadt)} taşıt/gün`);
      add(p.motorway ? 'Otoyol' : 'Devlet yolu');
      add(p.road && esc(p.road));
      add(p.suspect && 'Sayım değeri, KGM haritasındaki yol sınıfıyla uyuşmuyor.');
      break;
    case 'kgm_lines':
      add('<b>KGM trafik hacmi sınıfı 2025</b>');
      add(KGM_CLASSES[p.cls - 1] && `${KGM_CLASSES[p.cls - 1]} taşıt/gün`);
      add(p.motorway ? 'Otoyol' : 'Devlet yolu');
      break;
    case 'lanes':
      add(`${esc(p.lanes)} şerit`);
      add('OpenStreetMap lanes etiketi');
      break;
    case 'landuse':
      add(`<b>${LAND_KINDS[p.kind] ?? 'Arazi kullanımı'}</b>`);
      add('OpenStreetMap, 2 hektar ve üstü');
      break;
    case 'power':
      add(`<b>${POWER_KIND[p.kind] ?? 'Enerji hattı'}</b>`);
      add(p.kv > 0 ? `${esc(p.kv)} kV` : 'gerilim bilinmiyor');
      break;
    case 'ocm':
      add('<b>Open Charge Map kaydı</b>');
      add(p.year && `Open Charge Map’e eklenme yılı: ${esc(p.year)}`);
      add(p.dc ? 'DC soket var' : 'DC soket yok');
      break;
    case 'neighbourhoods':
      add(`<b>${esc(p.name)}</b>`);
      add(has(p.off) && p.off > 0 && `Kayıtlı nüfus: ${nf(p.off)}`);
      add(has(p.pop) && `WorldPop 2023 ≈ ${nf(p.pop)}`);
      break;
    case 'ses': {
      const lv = obj(p.levels) || {}, sg = obj(p.sege_2022);
      add(`<b>${esc(p.district)}</b> · sosyoekonomik (ilçe)`);
      add(`TÜİK SES ${esc(p.year)} skoru: <b>${one(p.score)}</b>`);
      add(`A %${one(lv.upper_a ?? 0)} · B %${one(lv.lower_upper_b ?? 0)} · C %${one(lv.middle_c ?? 0)} · D %${one(lv.lower_d ?? 0)} · E %${one(lv.lowest_e ?? 0)}`);
      add(sg && `SEGE-2022: ${esc(sg.of)} ilçe içinde ${esc(sg.rank)}. (kademe ${esc(sg.level)})`);
      add('Puana girmez; mahalle düzeyi: veri aranıyor');
      add(String(p.url || '').startsWith('https://') && `<a href="${esc(p.url)}" target="_blank" rel="noopener">TÜİK kaynağı</a>`);
      break;
    }
    case 'land_prices':
      add(`<b>${RENT_KIND[p.kind] ?? 'İlan'}</b> · ${esc(p.district)}${p.neighbourhood ? ', ' + esc(p.neighbourhood) : ''}`);
      add(`${esc(p.place)}${p.use ? ' (' + esc(p.use) + ')' : ''}`);
      add(`${nf(p.area_m2)} m² · ${nf(p.price_tl)} ₺${p.kind === 'kira' ? '/yıl' : ''} → <b>${one(p.tl_per_m2)} ${p.kind === 'kira' ? '₺/m²/yıl' : '₺/m²'}</b>`);
      add(p.term_years && `Kira süresi: ${esc(p.term_years)} yıl`);
      add(`İlan: ${esc(p.notice_date)} · tahmini bedel, KDV hariç; puana girmez`);
      add(String(p.url || '').startsWith('https://') && `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.source || 'ilan')}</a>`);
      break;
    case 'osm_only_chargers':
      add(`<b>${esc(p.name || 'Şarj noktası')}</b>`);
      add('OpenStreetMap’te var, 150 m içinde EPDK kaydı yok.');
      break;
    default:
      return Object.entries(p).filter(([k]) => !k.startsWith('point')).map(([k, v]) => `<b>${esc(k)}</b>: ${esc(v)}`).join('<br>');
  }
  return L.join('<br>');
}
