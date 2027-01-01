// Analyst flow (#26, on the v2 screens #74-#77), clicked in a real browser:
// login -> Çankaya, draw an area -> Veri -> Yer seç (Az/Orta/Çok, cell search, 5 suggestions, save)
// -> Gerekçe kartı (all suggestions, setup, TKGM, money with and without inputs) -> Güven (one job)
// -> Güven ve onay (tests, first site, ready note, send, GeoJSON, PDF) -> decision maker (bell, last sent plan) sends back, then approves ;
// old links (#plan, #test) ; no Uzman role (24 Dec).
// Usage: node tests/e2e/flow.mjs [http://localhost:5173] [out-dir]
import { chromium } from 'playwright';
import fs from 'node:fs';
const base = process.argv[2] || 'http://localhost:5173';
const out = process.argv[3] || 'e2e-out';
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const p = await b.newPage({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
const errors = [];
const fail = m => { errors.push(m); console.error('FAIL', m); };
p.on('pageerror', e => errors.push(String(e)));
const shot = async n => p.screenshot({ path: `${out}/${n}.png` });
const check = (ok, m) => { if (!ok) fail(m); };

await p.goto(base);
await p.locator('#alias').fill('analist.e2e');
await p.getByRole('radio', { name: /Analist/ }).check();
await p.getByLabel(/KVKK aydınlatma/).check();
await p.getByLabel(/Ayrı rıza/).check();
await p.getByRole('button', { name: 'Giriş yap' }).click();
await p.getByRole('heading', { name: /İlçe ve çalışma penceresi/ }).waitFor();
await p.getByLabel('İlçe', { exact: true }).selectOption({ label: 'Çankaya' });
await p.waitForTimeout(1500);
await shot('01_ilce');

// #139: no drawing tool and no measuring on the İlçe map; "Pencereyi taşı" stays
check(await p.getByRole('button', { name: /Bölge çiz|Çizimi bitir/ }).count() === 0 && await p.getByText(/Seçilen bölge:/).count() === 0, 'the drawing tool is still there');
check(await p.getByRole('button', { name: /Pencereyi taşı/ }).count() === 1, 'the window move button is gone');
check(await p.getByRole('button', { name: /^Ölç$|Alan ölç/ }).count() === 0, 'measuring icons are still on the İlçe map');
// "Haritada göster" opens in the right panel under the station filter (as on Veri), without the socio-economic score
const ilBox = p.locator('.fp-right .fp-layers');
check(await ilBox.count() === 1 && await p.locator('.fp-left :text("Haritada göster")').count() === 0 && await p.locator('.fp-pop').count() === 0, 'İlçe: Haritada göster is not in the right panel');
check(await ilBox.getByText(/Sosyoekonomik skor/).count() === 0, 'İlçe: the socio-economic filter is still listed');
check(/^\d+ \/ 14 açık$/.test((await ilBox.locator('summary small').innerText()).trim()), 'İlçe: layer counter: ' + await ilBox.locator('summary small').innerText());
check(await p.locator('summary', { hasText: '⋯' }).count() === 1 && await p.getByText('Gereksinimler').count() === 0, 'the Gereksinimler button is still in the menu');
const nav = (await p.locator('header nav[aria-label="Ekranlar"] a').allInnerTexts()).map(s => s.trim());
check(JSON.stringify(nav) === JSON.stringify(['İlçe', 'Veri', 'Yer seç', 'Gerekçe kartı', 'Güven ve onay']), 'menu: ' + nav.join(' · '));
await p.getByRole('link', { name: 'Bu pencereyle devam et' }).click();
await p.getByRole('heading', { name: /Veri: tarih/ }).waitFor();
await p.waitForTimeout(1200);
await shot('02_veri');
// #139: Veri has no "Ek görünümler", no "Çelişkiler", no measuring; "Haritada göster" is in the right panel under the station filter
check(await p.getByText('Ek görünümler').count() === 0 && await p.getByText('Harita doluluğu').count() === 0 && await p.getByText(/^Talep \(POI\)/).count() === 0, 'Ek görünümler is still on Veri');
check(await p.getByText('Çelişkiler').count() === 0, 'Çelişkiler is still on Veri');
check(await p.getByRole('button', { name: /^Ölç$|Alan ölç/ }).count() === 0, 'measuring icons are still on Veri');
check(await p.locator('.fp-left .fp-layers, .fp-left summary:has-text("Haritada göster")').count() === 0, 'Haritada göster is still in the left panel');
const lbox = p.locator('.fp-right .fp-layers');
check(await lbox.count() === 1 && await p.locator('.fp-right .fph', { hasText: 'İstasyon süzgeci' }).count() === 1, 'Haritada göster is not in the right panel');
const nOpen = async () => (await lbox.locator('summary small').innerText()).trim();
const n0 = await nOpen();
await lbox.locator('input[type=checkbox]:not(:checked)').first().check();
check(await nOpen() !== n0, 'the open-layer counter does not change: ' + n0);
const lh = await lbox.locator('.layerlist').evaluate(e => ({ h: e.clientHeight, s: e.scrollHeight }));
check(lh.h <= 216 && lh.s > lh.h, 'the layer list does not scroll inside itself: ' + JSON.stringify(lh));
const rb = await p.locator('.fp-right').boundingBox(), zb = await p.locator('.fp-tools').boundingBox();
check(rb && zb && rb.y + rb.height <= zb.y + 1, 'the right panel covers the zoom buttons: ' + JSON.stringify([rb, zb]));
await shot('02b_veri_layers');

// Yer seç
await p.locator('header nav a', { hasText: 'Yer seç' }).click();
await p.getByRole('heading', { name: 'Yer seç', level: 2 }).waitFor();
const want = { Trafik: 'Çok', 'Nüfus': 'Çok', 'Market / AVM': 'Orta', 'Ana yola erişim': 'Orta', 'Rakip DC istasyon uzak': 'Orta', 'Arsa / otopark maliyeti': 'Az', 'Elektrik (trafo)': 'Az' };
// 24 Dec: grouped sliders; Müşteri opens by itself, Kurulum and Kazanç are opened here
for (const g of ['Kurulum', 'Kazanç']) await p.locator('.imp-gh', { hasText: g }).click();
const slide = (crit, lv) => p.getByRole('slider', { name: crit, exact: true }).fill(String(['Az', 'Orta', 'Çok'].indexOf(lv)));
for (const [crit, lv] of Object.entries(want)) await slide(crit, lv);
const pcts = await p.locator('.imp-c .pct').allInnerTexts();   // group order: Nüfus Trafik Market · Elektrik Ana yol · Rakip Arsa
check(JSON.stringify(pcts) === JSON.stringify(['%21', '%21', '%14', '%7', '%14', '%14', '%7']), 'level %: ' + pcts.join(','));
check(/Müşteri tarafı ağır basıyor/.test(await p.locator('.imp-say').innerText()), 'summary sentence against the balanced start');
// 24 Dec: no search box; with no kare the window's best places are listed, "Bu kareyi seç" picks one
check(await p.locator('#ysw option').count() >= 2, 'work windows in Yer seç');
check(await p.locator('.mapwrap.spotlit').count() === 0, 'the map is darkened before a kare is chosen');
await p.locator('.sugs .link', { hasText: 'Bu kareyi seç' }).nth(2).click();
await p.locator('.sug').first().waitFor({ timeout: 20000 });
await p.locator('.mapwrap.spotlit').waitFor({ timeout: 20000 }).catch(() => fail('the map is not darkened around the suggestions after choosing a kare'));
await p.getByRole('radio', { name: '1 km' }).click();
await p.waitForTimeout(1500);
// #96: no button; the list follows a slider move, one request per pause, and no plan is stored
check(await p.getByRole('button', { name: 'Önerileri yenile' }).count() === 0, 'the refresh button is still there');
const sent = [];
const watch = q => { if (q.method() === 'POST' && /\/(yer-sec|plans)$/.test(q.url())) sent.push(q); };
p.on('request', watch);
const before = await p.locator('ol.sugs').innerText();
// five fast moves inside one task, so the test checks the debounce and not how fast this machine draws the map
await p.evaluate(() => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  const move = (name, v) => { const el = document.querySelector(`input[type=range][aria-label="${name}"]`); set.call(el, String(v)); el.dispatchEvent(new Event('input', { bubbles: true })); };
  for (const v of [1, 0, 1, 0]) move('Trafik', v);
  move('Nüfus', 0);
});
await p.waitForTimeout(2000);
check(sent.length === 1 && sent[0].url().endsWith('/yer-sec') && sent[0].postDataJSON().levels.trafik === 'az', 'requests after fast moves: ' + sent.map(q => q.url().split('/').pop()).join(','));
check(await p.locator('ol.sugs').innerText() !== before, 'the list did not change after a slider move');
check(await p.getByRole('slider', { name: 'Trafik', exact: true }).getAttribute('aria-valuetext') === 'Trafik: Az', 'aria-valuetext');
await slide('Trafik', 'Çok'); await slide('Nüfus', 'Çok');
const box = p.getByRole('spinbutton', { name: 'Öneri sayısı' });
for (const [typed, kept] of [['20', '15'], ['0', '1'], ['', '1'], ['12', '12'], ['5', '5']]) {
  await box.fill(typed); await box.blur();
  check(await box.inputValue() === kept, `count "${typed}" became ${await box.inputValue()}`);
}
await p.waitForTimeout(1500);
p.off('request', watch);
check(sent.every(q => q.url().endsWith('/yer-sec')), 'a plan was stored while previewing');
const sugs = await p.locator('.sug').count();
check(sugs >= 1 && sugs <= 6, 'suggestions: ' + sugs);
// #94: a suitable picked cell is row 1 with its badge; otherwise the reason is shown
const picked = await p.locator('.sug').filter({ hasText: 'Senin seçimin' }).count();
if (picked) check((await p.locator('.sug').first().innerText()).includes('Senin seçimin'), 'the pick is row 1');
else check(await p.getByText(/listeye girmedi, çünkü/).count() === 1, 'no reason for the missing pick');
check(await p.getByText(/Puanı \d+ ve üstü olan kare uygun sayılır/).count() === 1, 'threshold sentence');
// 24 Dec: a sentence under every slider that left Orta (Trafik, Nüfus Çok; Elektrik, Arsa Az), a card with one sentence per check
check(await p.locator('.imp-c .chg').count() === 4, 'a sentence under each moved slider');
check(await p.locator('.ys-pop .cklist li').count() === 4, 'four checks on the kare card');
check(await p.getByText('Operatör bakışı').count() === 0, 'operator box is still on Yer seç');
// 24 Dec: a suggestion in the list opens its own card over the map
await p.locator('.ys-right .sugs li').nth(1).locator('button.sug').click();
await p.locator('.ys-pop .cap', { hasText: /^Öneri 2/ }).waitFor({ timeout: 5000 }).catch(() => fail('suggestion card does not open'));
await shot('03b_oneri_karti');
// the surroundings are sentences inside "Neden burası?": three plain lines, no label, a bar in the colour of the group, facts that show on the map
const env = p.locator('.ys-pop .whyhere .envl');
check(await env.count() === 3, 'three lines of surroundings in "Neden burası?": ' + await env.count());
const envText = await env.allInnerTexts();
check(envText.every(x => !/^(Müşteri|Kurulum|Kazanç)/.test(x)), 'the lines carry no label');
const bars = await env.evaluateAll(els => els.map(e => getComputedStyle(e).borderLeftColor));
check(bars.join('|') === 'rgb(124, 58, 237)|rgb(201, 154, 6)|rgb(138, 90, 43)', 'bar colours: ' + bars.join('|'));
check(await p.locator('.ys-pop .chipenv, .ys-pop .envbox').count() === 0, 'no separate surroundings box');
await env.first().locator('.placelink').first().click();
await p.locator('.ys-pop .placebar').waitFor({ timeout: 5000 }).catch(() => fail('a fact of the first line does not show on the map'));
await p.getByRole('button', { name: /Seçtiğim kareye dön/ }).click().catch(() => {});
const dists = (await p.locator('.sug .hint').allInnerTexts()).map(s => +(s.match(/kareye (\d+) m/) || [0, -1])[1]);
check(dists.every((d, i) => d >= 0 && (i === 0 || d >= dists[i - 1])), 'sorted by distance: ' + dists);
const chip = await p.locator('header .selchip').innerText();
check(/Seçili: Çankaya · .* · Kare [A-Z]+-\d+/.test(chip), 'selected pill: ' + chip);
await shot('03_yer_sec');
await p.getByRole('button', { name: 'Planı kaydet' }).click();
await p.getByText(/kaydedildi/).waitFor();
const saved = await p.getByText(/kaydedildi/).first().textContent();
await p.getByRole('link', { name: 'Gerekçe kartı →' }).click();

// Gerekçe kartı: every suggestion opens, every badge from the answer
await p.locator('.selchip', { hasText: 'Plan ' + saved.match(/P-\d+/)[0] }).waitFor({ timeout: 5000 }).catch(() => {});
check((await p.locator('.selchip').innerText()).includes('Plan ' + saved.match(/P-\d+/)[0]), 'chip names the plan on Gerekçe (#92)');
// the link is in the money panel's foot, which renders after the plan's money answer: wait for it, then count
await p.getByRole('link', { name: 'Güven ve onay →' }).first().waitFor({ timeout: 10000 }).catch(() => {});
check(await p.getByRole('link', { name: 'Güven ve onay →' }).count() === 1, 'link to Güven ve onay');
await p.getByRole('heading', { name: /Gerekçe kartı · Öneri 1/ }).waitFor();
await p.getByText('Operatör gözüyle kontrol').waitFor();
await p.waitForTimeout(1200);
await shot('04_gerekce');
// Puan nereden geldi: a criterion opens its sentence on a click, closed at first
await p.locator('.parts-g .imp-gh').first().click();
const partBtn = p.locator('.parts-g button.cn.link').first();
if (await partBtn.count()) {
  check(await p.locator('.parts-g .partline').count() === 0, 'part sentences start closed');
  await partBtn.click();
  check(await p.locator('.parts-g .partline').count() === 1, 'a criterion opens its sentence');
}
for (let r = 1; r <= sugs; r++) {
  await p.getByRole('radiogroup', { name: 'Öneri' }).getByRole('radio', { name: String(r), exact: true }).click();
  await p.getByRole('heading', { name: 'Gerekçe kartı · Öneri ' + r }).waitFor();
  await p.locator('ul.ops li').nth(4).waitFor();
  const rows = await p.locator('ul.ops li').count();
  check(rows === 5, `card ${r}: ${rows} operator rows`);
}
const card = await p.locator('.gk-card').innerText();
check(/sahada bakılmalı/.test(card) && /Başkent EDAŞ'a sorulmalı|trafo için henüz veri yok/.test(card), 'operator sentences');

// recommended setup and the TKGM parcel link
const setup = await p.locator('.gk-card .install').innerText();
check(/(DC|AC) \d+ kW/.test(setup) && /öneriliyor, çünkü/.test(setup) && /Ana yola \d/.test(setup), 'setup: ' + setup);
// 24 Dec: places named in sentences are links; a click draws a line to the place and labels it
await p.locator('.gk-card .placelink', { hasText: /trafo/i }).first().click();
await p.locator('.placetag').waitFor({ timeout: 5000 }).catch(() => fail('no place label on the map'));
check(/OSM/.test(await p.locator('.placetag').innerText()), 'trafo label names OSM');
check(/Eğim uygun\./.test(await p.locator('.gk-card').innerText()), 'Sert kurallar as sentences');
const tkgm = await p.getByRole('link', { name: /Parseli aç \(TKGM\)/ }).getAttribute('href');
check(/^https:\/\/.*tkgm/i.test(tkgm || ''), 'tkgm link: ' + tkgm);

// money panel: fields start empty, nothing is calculated while typing, the answer comes with "Geri dönüşü hesapla"
const money = p.locator('.gk-money');
check(await money.getByRole('radio').count() === 0 && await p.getByText('Haritada iğne').count() === 0 && await money.getByText('canlı').count() === 0, 'old scenario / pin buttons are still there');
check(await money.getByRole('button', { name: 'Geri dönüşü hesapla' }).count() === 1, 'no Geri dönüşü hesapla button');
await p.getByRole('radiogroup', { name: 'Öneri' }).getByRole('radio', { name: '1', exact: true }).click();
await p.waitForTimeout(1200);
check(await money.locator('.payback.res').count() === 0, 'an answer before the button');
check(/Boş bırakırsan tahmin: [\d,]+ araç\/gün/.test(await money.innerText()), 'automatic guess is not written under the sessions field');
check((await money.locator('input').evaluateAll(l => l.filter(i => i.value).length)) === 0, 'a field is filled by itself');
// "how much is enough": one paragraph on top and one sentence under each box, there before anything is typed
await p.waitForSelector('.mth-sum');
const sumText = await money.locator('.mth-sum p').first().innerText();
check(/^(Cazip sayılan|\d+ yıla inmesi)/.test(sumText) && !/Hazır fiyat listesiyle/.test(sumText), 'summary paragraph: ' + sumText);
check((await money.locator('.mth').count()) === 9 && (await money.locator('.mth').evaluateAll(l => l.map(e => e.textContent))).every(x => /yılda ödemesi için|Tek başına yetmez|yılın dışına/.test(x)), 'a sentence is missing under a box: ' + JSON.stringify(await money.locator('.mth').evaluateAll(l => l.map(e => e.textContent))));
// they follow the suggestion: another suggestion (its own cell and charger) gets its own numbers
await p.getByRole('radiogroup', { name: 'Öneri' }).getByRole('radio', { name: /^2/ }).click();
await p.waitForFunction(t => document.querySelector('.mth-sum p')?.textContent !== t, sumText, { timeout: 8000 }).catch(() => {});
const sumText2 = await money.locator('.mth-sum p').first().innerText();
check(/^(Cazip sayılan|\d+ yıla inmesi)/.test(sumText2), 'summary of suggestion 2: ' + sumText2);
await p.getByRole('radiogroup', { name: 'Öneri' }).getByRole('radio', { name: '1', exact: true }).click();
await p.waitForTimeout(800);
// a typed value is sent and colours its sentence
const thReq = p.waitForRequest(r => r.url().endsWith('/finance/thresholds') && (r.postDataJSON()?.inputs?.sessions_per_day === 1));
await money.getByLabel('Günde kaç araç gelir?', { exact: true }).fill('1');
await thReq;
await p.waitForSelector('.mth.x', { timeout: 8000 });
check(/Yazdığın değerlerle/.test(await money.locator('.mth-sum p').first().innerText()), 'summary says what it used');
await money.getByLabel('Günde kaç araç gelir?', { exact: true }).fill('');
await p.waitForTimeout(800);
// one "5 yıl" / "3 yıl" pair above the boxes: a click fills every box, the chosen one turns dark
const bar = money.locator('.mfillbar');
check(await bar.locator('.mfillb').count() === 2 && await money.locator('.mcell .mfillb').count() === 0, 'one 5 yıl / 3 yıl pair is expected above the boxes');
check(await bar.locator('.mfillb.on').count() === 0, 'a fill button is dark before anything is filled');
await bar.getByRole('button', { name: '5 yıl' }).click();
await p.waitForSelector('.mfillb.on');
check((await bar.locator('.mfillb.on').innerText()) === '5 yıl' && (await bar.getByRole('button', { name: '5 yıl' }).getAttribute('aria-pressed')) === 'true' && (await bar.getByRole('button', { name: '3 yıl' }).getAttribute('aria-pressed')) === 'false', 'the chosen button is not marked');
const filled5 = await money.locator('input').evaluateAll(l => l.filter(i => i.value).length);
check(filled5 >= 6, 'the 5 yıl button filled only ' + filled5 + ' boxes');
await p.waitForFunction(() => /yılda çıkarır/.test(document.querySelector('.mth-sum p')?.textContent || '') && /^Yazdığın değerlerle/.test(document.querySelector('.mth-sum p')?.textContent || '') && /\b[34],\d yılda/.test(document.querySelector('.mth-sum p')?.textContent || ''), null, { timeout: 10000 }).catch(async () => fail('summary after the 5 yıl fill: ' + await money.locator('.mth-sum p').first().innerText()));
await shot('04a_para_yil_dugmeleri');
const sesBox = money.getByLabel('Günde kaç araç gelir?', { exact: true });
await bar.getByRole('button', { name: '3 yıl' }).click();
await p.waitForFunction(() => document.querySelector('.mfillb.on')?.textContent === '3 yıl', null, { timeout: 5000 }).catch(() => fail('3 yıl is not dark after the click'));
await sesBox.fill('7');
await p.waitForTimeout(300);
check(await bar.locator('.mfillb.on').count() === 0, 'a button stays dark after a box is changed by hand');
await p.waitForTimeout(800);
for (const l of await money.locator('input').all()) await l.fill('');
await p.waitForTimeout(800);
await p.waitForTimeout(800);
// the pin marks carry "!" only: a round number on a pin is the suggestion number
const marks = await p.locator('.wmark b').allInnerTexts();
check(marks.every(x => x === '!'), 'warning marks: ' + marks);
const lbl = k => money.getByLabel(k, { exact: true });
const batch = () => p.waitForResponse(r => r.url().endsWith('/finance/evaluate-batch') && r.request().method() === 'POST');
const sentM = [];
const watchM = q => { if (q.url().endsWith('/finance/evaluate-batch')) sentM.push(q); };
p.on('request', watchM);
await lbl('Cihaz + montaj (₺/kW) (KDV hariç)').fill('16.700');
await lbl('Şebeke bağlantısı (₺) (KDV hariç)').fill('300.000');
await lbl('Satış fiyatı (₺/kWh) (KDV hariç)').fill('12,4');
await lbl('Elektrik alış (₺/kWh) (KDV hariç)').fill('6,1');
await lbl('Günde kaç araç gelir?').fill('5');
await lbl('Araç başına kaç kWh?').fill('18,3');
if (!(await lbl('Yıllık işletme gideri (kurulumun oranı)').isVisible())) await money.getByText('Yıllık giderler', { exact: true }).click();   // the fill button opens it
await lbl('Yıllık işletme gideri (kurulumun oranı)').fill('0,1');
await lbl('Kira (₺/m²/yıl) (KDV hariç)').fill('900');
await lbl('Alan (m²)').fill('20');
await lbl('İskonto oranı (0–1)').fill('0,1');
await p.waitForTimeout(1200);
check(sentM.length === 0 && await money.locator('.payback.res').count() === 0, 'something was calculated while typing: ' + sentM.length);
const title = await money.locator('h2').innerText();
let [res] = await Promise.all([batch(), money.getByRole('button', { name: 'Geri dönüşü hesapla' }).click()]);
const body = res.request().postDataJSON();
check(JSON.stringify(body.ranks) === '[1]' && body.per_rank['1'].capex_per_kw_tl === 16700 && body.per_rank['1'].grid_connection_tl === 300000, 'request: ' + JSON.stringify(body));
p.off('request', watchM);
const payText = await money.locator('.payback.res b').innerText();
check(/Bu yer parasını [\d,]+ yılda çıkarır|50 yıldan uzun|para geri dönmüyor/.test(payText), 'answer: ' + payText);
if (/AC 22 kW/.test(title)) check(payText === 'Bu yer parasını 5,3 yılda çıkarır.', 'AC 22 kW example: ' + payText);
// a changed value fades the answer and says so; Enter in a field calculates again
await lbl('Satış fiyatı (₺/kWh) (KDV hariç)').fill('14');
check(/Değer değişti, yeniden hesapla/.test(await money.innerText()) && await money.locator('.payback.res.stale').count() === 1, 'no stale note');
[res] = await Promise.all([batch(), lbl('Satış fiyatı (₺/kWh) (KDV hariç)').press('Enter')]);
await p.waitForTimeout(500);
check(await money.locator('.payback.res.stale').count() === 0, 'still stale after Enter');
// an empty box stands for the ready (Orta) list of the suggestion's charger type and is named under the answer (#120)
await lbl('Alan (m²)').fill('');
[res] = await Promise.all([batch(), money.getByRole('button', { name: 'Geri dönüşü hesapla' }).click()]);
await p.waitForTimeout(500);
check(!/Eksik/.test(await money.locator('.payback.res').innerText()), 'an empty box is reported as missing: ' + await money.locator('.payback.res').innerText());
check(/hazır \(Orta\) (AC|DC) fiyat listesinden alındı: Alan\./.test(await money.innerText()), 'the box taken from the ready list is not named');
await shot('04a_from_list');
await lbl('Alan (m²)').fill('20');
// the answer belongs to its suggestion
await p.getByRole('radiogroup', { name: 'Öneri' }).getByRole('radio', { name: /^2/ }).click();
await p.waitForTimeout(600);
check(await money.locator('.payback.res').count() === 0, 'suggestion 2 shows the answer of suggestion 1');
await p.getByRole('radiogroup', { name: 'Öneri' }).getByRole('radio', { name: /^1/ }).click();
await p.waitForTimeout(600);
check(await money.locator('.payback.res').count() === 1, 'suggestion 1 lost its answer');
await money.getByText('Ayrıntılar', { exact: true }).click();
check(/Kurulum|Yıllık net|NBD/.test(await money.innerText()), 'details');
// 24 Dec: every suggestion has its own values: copy to the others, save each one, then the app names the place to build
await money.getByRole('button', { name: 'Diğer önerilere kopyala' }).click();
for (let r = 1; r <= sugs; r++) {
  await p.getByRole('radiogroup', { name: 'Öneri' }).getByRole('radio', { name: new RegExp('^' + r) }).click();
  await money.getByRole('button', { name: `Kaydet · Öneri ${r}` }).click();
  await p.getByText(`Öneri ${r} için para değerleri kaydedildi.`).first().waitFor({ timeout: 10000 }).catch(() => fail('money not saved for ' + r));
}
const choice = await p.locator('.choice').innerText();
check(/Öneri \d+ kurulmalı/.test(choice) && !/kaydedilmedi/.test(choice), 'choice: ' + choice);
check(await p.getByText(/A mı B mi/).count() === 0, 'A mı B mi is still there');
// a suggestion with saved values shows its answer without pressing anything
await p.getByRole('radiogroup', { name: 'Öneri' }).getByRole('radio', { name: /^2/ }).click();
await money.locator('.payback.res').waitFor({ timeout: 10000 }).catch(() => fail('the saved answer is not shown'));
await shot('04b_para');

// Güven ve onay: one screen (24 Dec): eight checks, one job, the place to build first, a ready note, send for approval
await p.locator('header nav a', { hasText: 'Güven ve onay' }).click();
await p.getByRole('button', { name: 'Tüm testleri çalıştır' }).click();
await p.locator('.gochecks li').nth(7).waitFor();
check(await p.locator('.gochecks li').count() === 8, 'eight checks');
check(/durak|metro|enerji hattı|KGM|kaydı olmayan/.test(await p.locator('.gochecks').innerText()), 'the checks name the surroundings');
check(await p.getByText('Varsayımlar').count() === 0, 'Varsayımlar is still there');
await p.waitForFunction(() => !document.querySelector('.go-left [role=progressbar], .go-left progress'), null, { timeout: 120000 }).catch(() => {});
await p.getByText(/Dört denemenin|Bazı denemelerde/).waitFor({ timeout: 120000 }).catch(() => fail('robustness check did not fill'));
const summary = await p.locator('.go-left .say').innerText();
check(/^8 kontrolün sonucu: \d+ geçti/.test(summary), 'decision sentence: ' + summary);
await p.locator('.gofirst.on').waitFor({ timeout: 10000 }).catch(() => fail('no first site after the tests'));
const firstSite = await p.locator('.gofirst').innerText();
check(/Öneri \d+/.test(firstSite) && /Denemelerin %\d+'\S+ en iyi yer \d+ numara çıktı\./.test(firstSite), 'first site: ' + firstSite);
check(!/Geçici|Değerler değişti|Testleri çalıştırın/.test(firstSite), 'the money is saved for every suggestion: ' + firstSite);
// the percent of each suggestion: they add up to 100, the list goes from the highest, the first place is the top of the list
const wins = (await p.locator('.ys-right .sugs .winpct b').allInnerTexts()).map(x => +x.replace('%', ''));
check(wins.length === sugs && wins.reduce((a, b) => a + b, 0) === 100, 'percents: ' + wins);
check(wins.every((v, i) => i === 0 || wins[i - 1] >= v), 'list is not sorted by percent: ' + wins);
const topNo = await p.locator('.ys-right .sugs li').first().locator('.badge').innerText();
check(firstSite.includes(`en iyi yer ${topNo} numara`) && await p.locator('.ys-right .sugs li').first().getByText('İlk kurulacak yer').count() === 1, 'the top of the list is the first site');
check(!/güven %/i.test(await p.locator('.ys-right').innerText()), 'the old "güven %" text is still on the list');
const badgeTxt = (await p.locator('.rbadge').allInnerTexts()).map(x => x.replace(/\s+/g, ' ')).join('|');
check(wins.every(v => badgeTxt.includes('%' + v)), 'map badges: ' + badgeTxt);
await p.locator('.rbadge').first().waitFor({ timeout: 10000 }).catch(() => fail('no rate badge on the map'));
check(await p.locator('.rbadge').count() === sugs, 'rate badges on the map');
check(await p.locator('.ys-right .sugs li').count() === sugs, 'suggestion list');
await p.locator('.ys-right .sugs li').filter({ has: p.locator('.badge', { hasText: /^2$/ }) }).locator('button').click();
await p.getByRole('heading', { name: '8 kontrol · Öneri 2' }).waitFor();
// no layer switches on this screen: the percent is always on the map
check(await p.getByRole('switch').count() === 0 && await p.getByText('Haritada göster').count() === 0, 'layer switches are still there');
check(await p.getByRole('button', { name: 'Onayla' }).count() === 0, 'analyst must not be able to approve');
const ready = await p.locator('#gonote').inputValue();
check(/kurulmasını öneriyorum/.test(ready) && ready.split(/(?<=\.) (?=[A-ZÇĞİÖŞÜ])/).length === 3, 'ready note: ' + ready);
await p.locator('#gonote').fill('e2e: analist notu');
await p.getByRole('button', { name: 'Onaya gönder' }).click();
await p.getByText('Plan onaya gönderildi.').first().waitFor({ timeout: 10000 }).catch(() => fail('submit gives no answer'));
await shot('05_guven_onay');
const [dl] = await Promise.all([p.waitForEvent('download'), (async () => { await p.locator('summary', { hasText: 'Diğer biçimler' }).click(); await p.getByRole('button', { name: 'GEOJSON' }).click(); })()]);
await dl.saveAs(`${out}/plan.geojson`);
const gj = JSON.parse(fs.readFileSync(`${out}/plan.geojson`, 'utf8'));
check(gj.features.length === sugs, 'geojson features ' + gj.features.length);
// without a PDF engine on the server the report opens in the print window (or as HTML) and the screen says so
const pdfDl = p.waitForEvent('download', { timeout: 60000 }).catch(() => null);
await p.getByRole('button', { name: 'PDF rapor' }).click();
const pdf = await Promise.race([pdfDl, p.getByText(/Sunucuda PDF motoru yok/).waitFor({ timeout: 60000 }).then(() => null)]);
if (pdf) { await pdf.saveAs(`${out}/plan.pdf`); check(fs.readFileSync(`${out}/plan.pdf`).subarray(0, 5).toString() === '%PDF-', 'pdf export is not a PDF'); }
else console.log('PDF: no engine on this server, print/HTML fallback shown');
await p.getByText(/Aynı veriyle yeniden hesaplandı/).waitFor({ timeout: 30000 }).catch(() => fail('replay line missing'));

// the decision maker sends it back once, the analyst re-sends, then it is approved
const code = saved.match(/P-\d+/)[0];
await p.locator('#roleSel').selectOption('karar');
await p.getByText('Rol değişti').first().waitFor();
// the bell names the waiting plan with the analyst's note; Güven ve onay opens the plan sent last
await p.locator('.bellbtn').click();
check((await p.locator('.bellpop').innerText()).includes('e2e: analist notu'), 'bell shows the note');
await shot('05b_bildirim');
await p.locator('.bellpop').getByRole('button', { name: 'Planı aç' }).first().click();
await p.locator('.gochecks li').nth(7).waitFor();
check((await p.locator('.go-left .hint').first().innerText()).includes(code), 'decision maker opens the plan sent last');
check(await p.getByRole('button', { name: 'Tüm testleri çalıştır' }).count() === 0, 'decision maker cannot run tests');
check(/analist tarafından çalıştırıldı/i.test(await p.locator('.go-left').innerText()), 'who ran the tests');
check((await p.locator('.ys-right').innerText()).includes('e2e: analist notu'), 'analyst note shown');
await p.locator('#goreason').fill('e2e: trafo için EDAŞ yanıtı bekleniyor');
await p.getByRole('button', { name: 'Geri gönder' }).click();
await p.getByText('Plan analiste geri gönderildi.').first().waitFor({ timeout: 10000 }).catch(() => fail('send back gives no answer'));
await p.locator('#roleSel').selectOption('analist');
await p.getByText('Rol değişti').first().waitFor();
await p.goto(base + '/#guven');
await p.locator('.gostrip').waitFor({ timeout: 10000 }).catch(() => fail('red strip for the returned plan'));
await shot('06_geri_gonderildi');
await p.getByRole('button', { name: 'Düzelttim, yeniden gönder' }).click();
await p.getByText('Plan onaya gönderildi.').first().waitFor({ timeout: 10000 });
await p.locator('#roleSel').selectOption('karar');
await p.getByText('Rol değişti').first().waitFor();
await p.goto(base + '/#onay');                          // old link opens the merged screen
await p.locator('#goreason').waitFor();
await p.locator('#goreason').fill('e2e: karar verici onayı');
const approveBtn = p.getByRole('button', { name: 'Onayla' });
if (await approveBtn.isDisabled()) console.log('approve closed: a check failed for this plan');
else {
  await approveBtn.click();
  await p.getByText(/Onaylandı \(Karar verici\)/).waitFor({ timeout: 10000 }).catch(() => fail('approval is not shown'));
}
await shot('06b_karar_onayi');
await p.locator('#roleSel').selectOption('analist');
await p.getByRole('heading', { name: /İlçe ve çalışma penceresi/ }).waitFor();

// #48: panels hide, stay hidden per screen, and come back (desktop and phone width)
const panels = [['ilce', ['İlçe ve çalışma penceresi', 'Alt harita']], ['veri', ['Katmanlar', 'Alt harita', 'Lejant']],
  ['yersec', ['Seçimler', 'Öneriler']], ['gerekce', ['Gerekçe kartı', 'Para hesabı']], ['guven', ['Güven ve onay', 'Öneriler']]];
const hideButtons = () => p.locator('main button', { hasText: /« gizle|gizle »/ }).filter({ visible: true });
for (const width of [1440, 390]) {
  await p.setViewportSize({ width, height: 900 });
  for (const [view, names] of panels) {
    await p.goto(base + '/#' + view);
    await hideButtons().first().waitFor({ timeout: 20000 }).catch(() => fail(`${view} @${width}: nothing to hide`));
    await p.waitForTimeout(800);
    const n = await hideButtons().count();
    check(n === names.length, `${view} @${width}: ${n} panels can be hidden, expected ${names.length}`);
    for (let i = 0; i < n; i++) await hideButtons().first().click();
    await p.goto(base + '/#saha');
    await p.goto(base + '/#' + view);
    await p.waitForTimeout(800);
    check(await hideButtons().count() === 0, `${view} @${width}: hidden state is not kept`);
    await shot(`08_${view}_${width}`);
    const show = p.locator('main button.fp-show, main button.panel-show').filter({ visible: true });
    for (let left = await show.count(); left > 0; left--) await show.first().click();
    check(await hideButtons().count() === names.length, `${view} @${width}: panels do not come back`);
  }
}
await p.setViewportSize({ width: 1600, height: 1000 });

// #94: a suitable picked cell is suggestion 1. Take one the answer itself calls suitable
const answered = () => p.waitForResponse(r => r.url().endsWith('/yer-sec') && r.request().method() === 'POST');
await p.goto(base + '/#yersec');
await p.getByRole('heading', { name: 'Yer seç', level: 2 }).waitFor();
if (await p.getByRole('button', { name: 'Kare seçimini kaldır' }).count()) await p.getByRole('button', { name: 'Kare seçimini kaldır' }).click();
const answer = answered().then(r => r.json());   // read the body at once: a later navigation drops it
await p.locator('.sugs .link', { hasText: 'Bu kareyi seç' }).first().click();
const good = (await answer).suggestions[0].cell_id;
// switching the work window clears the kare and its suggestions
await p.locator('.sug', { hasText: 'Senin seçimin' }).waitFor({ timeout: 20000 });
const w0 = await p.locator('#ysw').inputValue();
await p.locator('#ysw').selectOption(w0 === '1' ? '0' : '1');
await p.getByText(/Henüz kare seçmedin|uygun kare yok/).waitFor({ timeout: 20000 }).catch(() => fail('window switch keeps the old kare'));
await p.locator('#ysw').selectOption(w0);
await p.getByText(/Henüz kare seçmedin|uygun kare yok/).waitFor({ timeout: 20000 });
const again = answered();
await p.locator('.sugs .link', { hasText: 'Bu kareyi seç' }).first().click();
await again;
await p.locator('.sug', { hasText: 'Senin seçimin' }).waitFor({ timeout: 20000 });
const first = await p.locator('.sug').first().innerText();
check(first.includes('Senin seçimin') && first.includes('kareye 0 m'), good + ' is row 1 as your pick: ' + first);
check(await p.locator('.sug', { hasText: 'Senin seçimin' }).count() === 1, 'one pick row');
await shot('94_pick');

// #91: another district clears the chosen cell
await p.goto(base + '/#ilce');
await p.getByLabel('İlçe', { exact: true }).selectOption({ label: 'Keçiören' });
await p.goto(base + '/#yersec');
await p.getByRole('heading', { name: 'Yer seç', level: 2 }).waitFor();
check(!(await p.locator('.selchip').innerText()).includes('Kare '), 'the old cell stays in the chip after a district change');
check(await p.getByText(/Henüz kare seçmedin|uygun kare yok/).count() === 1, 'the window list does not come back after a district change');
await p.goto(base + '/#ilce');
await p.getByLabel('İlçe', { exact: true }).selectOption({ label: 'Çankaya' });

// old links
await p.goto(base + '/#plan');
await p.getByRole('heading', { name: 'Yer seç', level: 2 }).waitFor();
await p.goto(base + '/#test');
await p.getByRole('button', { name: 'Tüm testleri çalıştır' }).waitFor();

// the Uzman role was taken out (24 Dec): the role list has no Uzman
const roles = await p.locator('#roleSel option').allInnerTexts();
check(!roles.some(r => r.startsWith('Uzman')), 'uzman role still listed: ' + roles.join(','));

console.log(JSON.stringify({ nav, pcts, sugs, dists, chip, setup, tkgm, saved, summary: summary.slice(0, 300), features: gj.features.length, errors }, null, 1));
await b.close();
if (errors.length) process.exit(1);
