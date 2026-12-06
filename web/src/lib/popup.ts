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
const has = (v: unknown) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));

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
      add(p.epdk_no && `EPDK no: ${esc(p.epdk_no)}`);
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
    case 'osm_only_chargers':
      add(`<b>${esc(p.name || 'Şarj noktası')}</b>`);
      add('OpenStreetMap’te var, 150 m içinde EPDK kaydı yok.');
      break;
    default:
      return Object.entries(p).filter(([k]) => !k.startsWith('point')).map(([k, v]) => `<b>${esc(k)}</b>: ${esc(v)}`).join('<br>');
  }
  return L.join('<br>');
}
