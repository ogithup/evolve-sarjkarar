// Analyst flow (#26, on the v2 screens #74-#77), clicked in a real browser:
// login -> Çankaya, draw an area -> Veri -> Yer seç (Az/Orta/Çok, cell search, 5 suggestions, save)
// -> Gerekçe kartı (all suggestions, setup, TKGM, money with and without inputs) -> Güven (one job)
// -> Onay (GeoJSON, PDF) -> decision maker approves ; old links (#plan, #test) ; Uzman still reaches the AHP form.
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

// draw an area: three corners on the free part of the map
await p.getByRole('button', { name: /Bölge çiz/ }).click();
for (const [x, y] of [[650, 350], [950, 350], [800, 600]]) { await p.mouse.click(x, y); await p.waitForTimeout(400); }
await p.getByRole('button', { name: /Çizimi bitir/ }).click();
await p.getByText(/Seçilen bölge:/).waitFor({ timeout: 5000 }).catch(() => fail('drawn area is not reported'));
const nav = (await p.locator('header nav[aria-label="Ekranlar"] a').allInnerTexts()).map(s => s.trim());
check(JSON.stringify(nav) === JSON.stringify(['İlçe', 'Veri', 'Yer seç', 'Gerekçe kartı', 'Güven', 'Onay']), 'menu: ' + nav.join(' · '));
await p.getByRole('link', { name: 'Bu pencereyle devam et' }).click();
await p.getByRole('heading', { name: /Veri: tarih/ }).waitFor();
await p.waitForTimeout(1200);
await shot('02_veri');

// Yer seç
await p.locator('header nav a', { hasText: 'Yer seç' }).click();
await p.getByRole('heading', { name: 'Yer seç', level: 2 }).waitFor();
const want = { Trafik: 'Çok', 'Nüfus': 'Çok', 'Market / AVM': 'Orta', 'Ana yola erişim': 'Orta', 'Rakip DC istasyon uzak': 'Orta', 'Arsa / otopark maliyeti': 'Az', 'Elektrik (trafo)': 'Az' };
const slide = (crit, lv) => p.getByRole('slider', { name: crit, exact: true }).fill(String(['Az', 'Orta', 'Çok'].indexOf(lv)));
for (const [crit, lv] of Object.entries(want)) await slide(crit, lv);
const pcts = await p.locator('.lvlist .pct').allInnerTexts();
check(JSON.stringify(pcts) === JSON.stringify(['%21', '%21', '%14', '%14', '%7', '%14', '%7']), 'level %: ' + pcts.join(','));
await p.locator('#cellq').fill('Ayrancı');
await p.locator('.hits button').first().click();
await p.locator('.sug').first().waitFor({ timeout: 20000 });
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
// draft v3: one sentence under every slider, a card with one sentence per check
check(await p.locator('.lvsay').count() === 7, 'a sentence under each slider');
check(await p.locator('.ys-pop .cklist li').count() === 4, 'four checks on the kare card');
check(await p.getByText('Operatör bakışı').count() === 0, 'operator box is still on Yer seç');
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
check((await p.locator('.selchip').innerText()).includes('Plan ' + saved.match(/P-\d+/)[0]), 'chip names the plan on Gerekçe (#92)');
check(await p.getByRole('link', { name: 'Onaya geç →' }).count() === 1, 'approval link label (#93)');
await p.getByRole('heading', { name: /Gerekçe kartı · Öneri 1/ }).waitFor();
await p.getByText('Operatör gözüyle kontrol').waitFor();
await p.waitForTimeout(1200);
await shot('04_gerekce');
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
const tkgm = await p.getByRole('link', { name: /Parseli aç \(TKGM\)/ }).getAttribute('href');
check(/^https:\/\/.*tkgm/i.test(tkgm || ''), 'tkgm link: ' + tkgm);

// live money panel: no button; empty fields give no figure, a scenario button fills them and every pin gets a payback
const money = p.locator('.gk-money');
check(await money.getByRole('button', { name: 'Hesapla' }).count() === 0, 'the Hesapla button is still there');
await p.waitForTimeout(1500);
check((await money.locator('.payback b').innerText()).trim() === '—', 'payback without inputs: ' + await money.locator('.payback b').innerText());
check(/Eksik:/.test(await money.locator('.payback').innerText()), 'missing inputs are not named');
const batch = () => p.waitForResponse(r => r.url().endsWith('/finance/evaluate-batch') && r.request().method() === 'POST');
let [res] = await Promise.all([batch(), money.getByRole('radio', { name: 'Orta' }).click()]);
const orta = await res.json();
check(orta.items.length === sugs && orta.items.every(it => it.result.status === 'tam'), 'orta scenario: ' + orta.items.map(it => it.result.status));
check(orta.items.every(it => it.demand.mode === 'otomatik' && it.demand.k_cell >= 0.5 && it.demand.k_cell <= 1.5), 'demand per cell');
await p.waitForTimeout(500);
check(/(yıl|ödemiyor)/.test(await money.locator('.payback b').innerText()), 'payback with the orta scenario');
// typing a price: one request after the pause, the scenario switches to Elle
const sentM = [];
const watchM = q => { if (q.url().endsWith('/finance/evaluate-batch')) sentM.push(q); };
p.on('request', watchM);
const price = money.getByLabel('Satış fiyatı (₺/kWh)');
await price.fill(''); await price.pressSequentially('14', { delay: 40 });
await p.waitForTimeout(1200);
p.off('request', watchM);
// one request per pause (a slow headless machine can pause between keys), the last one carries the whole value
check(sentM.length >= 1 && sentM.length <= 3 && sentM.at(-1).postDataJSON().inputs.tariff_tl_per_kwh === 14, 'requests while typing: ' + sentM.map(q => q.postDataJSON().inputs.tariff_tl_per_kwh));
check(await money.getByRole('radio', { name: 'Elle' }).getAttribute('aria-checked') === 'true', 'typing did not switch to Elle');
await money.getByRole('radio', { name: 'Geri dönüş' }).click();
await shot('04b_para');

// Güven: one job
await p.locator('header nav a', { hasText: 'Güven' }).click();
await p.getByRole('button', { name: 'Tüm testleri çalıştır' }).click();
await p.getByText('Özet:').waitFor({ timeout: 120000 });
await p.waitForTimeout(800);
const summary = await p.locator('.summary').innerText();
const robRows = await p.locator('.tbl.rob tbody tr').count();
check(robRows === sugs, 'robustness rows ' + robRows);
// #87: four test chips, rate badges on the map, no A/B section, the operator question panel
const chips = p.getByRole('radiogroup', { name: 'Sağlamlık testi' }).getByRole('radio');
check(await chips.count() === 4, 'four test chips');
check(await p.getByRole('radio', { name: 'Önem oynatma ±%40' }).getAttribute('aria-checked') === 'true', 'default chip');
await p.getByRole('radio', { name: 'Trafik ↔ Nüfus önceliği' }).click();
await p.locator('.rbadge').first().waitFor({ timeout: 10000 }).catch(() => fail('no rate badge on the map'));
check(await p.locator('.rbadge').count() === sugs, 'rate badges on the map');
check(await p.getByText('Senaryo karşılaştırma').count() === 0, 'the A/B section is gone');
check((await p.locator('.selchip').innerText()).includes(sugs + ' öneri'), 'suggestion count in the top chip');
check(await p.getByText(/Operatör soruları/).count() === 0, 'no operator question panel');
await p.getByRole('radio', { name: 'Önem oynatma ±%40' }).click();
check(!(await p.locator('.ys-right').innerText()).includes('%{'), 'placeholder text in scenarios');
await shot('05_guven');

// Onay
await p.locator('header nav a', { hasText: 'Onay' }).click();
await p.getByRole('button', { name: 'GeoJSON' }).waitFor();
// #47: three columns; the analyst sees the approval form but cannot use it
for (const h of ['Karar kaydı', 'Varsayımlar: Türkiye’de sınandı mı?']) await p.getByRole('heading', { name: h }).waitFor({ timeout: 5000 }).catch(() => fail('no column ' + h));
check(await p.locator('.onay3 > section').count() === 3, 'approval screen has three columns');
check((await p.locator('.onay3 .fp-stat').count()) === 3, 'plan tiles');
const approveBtn = p.getByRole('button', { name: 'Planı onayla' });
check(await approveBtn.count() === 1 && await approveBtn.isDisabled(), 'analyst must not be able to approve');
await p.locator('.asmbar span').first().waitFor({ timeout: 5000 }).catch(() => {});
check(await p.locator('.asmbar span').count() === 4, 'assumption bar shows all four states');
const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'GeoJSON' }).click()]);
await dl.saveAs(`${out}/plan.geojson`);
await shot('06_onay');
const gj = JSON.parse(fs.readFileSync(`${out}/plan.geojson`, 'utf8'));
check(gj.features.length === sugs, 'geojson features ' + gj.features.length);
const [pdf] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.getByRole('button', { name: 'PDF rapor' }).click()]);
await pdf.saveAs(`${out}/plan.pdf`);
check(fs.readFileSync(`${out}/plan.pdf`).subarray(0, 5).toString() === '%PDF-', 'pdf export is not a PDF');

for (const f of ['CSV', 'GPKG']) {
  const [file] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.getByRole('button', { name: f, exact: true }).click()]);
  check(file.suggestedFilename().toLowerCase().endsWith('.' + f.toLowerCase()), 'download ' + f + ': ' + file.suggestedFilename());
}
await p.getByRole('button', { name: 'Aynen tekrar oynat' }).click();
await p.getByText(/aynı plan|Sonuç farklı/).waitFor({ timeout: 30000 }).catch(() => fail('replay gives no answer'));
const others = p.getByRole('combobox', { name: 'İki planı karşılaştır' });
if (await others.locator('option').count() > 1) {
  await others.selectOption({ index: 1 });
  await p.getByText(/Benzerlik/).waitFor({ timeout: 30000 }).catch(() => fail('plan comparison gives no answer'));
}

// the decision maker approves the saved plan
const code = saved.match(/P-\d+/)[0];
await p.locator('#roleSel').selectOption('karar');
await p.getByText('Rol değişti').first().waitFor();
await p.locator('header nav a', { hasText: 'Onay' }).click();
await p.locator('.tbl tbody tr', { has: p.getByRole('cell', { name: code, exact: true }) }).click();
await p.getByRole('heading', { name: new RegExp('^' + code + ' · onaylanmadı') }).waitFor();
await p.locator('#ar').fill('e2e: karar verici onayı');
await p.getByRole('button', { name: 'Planı onayla' }).click();
await p.getByText(/Onaylandı \(Karar verici\)/).waitFor({ timeout: 10000 }).catch(() => fail('approval is not shown'));
await p.locator('.onay3 tbody tr.on .ok').waitFor({ timeout: 10000 }).catch(() => fail('plan list does not mark the approval'));
await shot('06b_karar_onayi');
await p.locator('#roleSel').selectOption('analist');
await p.getByRole('heading', { name: /İlçe ve çalışma penceresi/ }).waitFor();

// #48: plan search and assumption filter
await p.goto(base + '/#onay');
const planRows = p.locator('.onay3 > section').first().locator('tbody tr');
const all = await planRows.count();
await p.getByRole('searchbox', { name: 'Plan ara…' }).fill(code);
check(await planRows.count() === 1, 'plan search by id');
await p.getByRole('searchbox', { name: 'Plan ara…' }).fill('çankaya');
check(await planRows.count() >= 1, 'plan search by district');
await p.getByRole('searchbox', { name: 'Plan ara…' }).fill('');
check(await planRows.count() === all, 'empty search shows every plan');
const asmRows = p.locator('.onay3 .tblwrap tbody tr');
await asmRows.first().waitFor();
const total = await asmRows.count();
const onlyApproved = await p.locator('.onay3 .tblwrap select').evaluateAll(els => els.filter(e => e.value === 'onayli').length);
await p.getByRole('radio', { name: 'Onaylılar' }).click();
check(await asmRows.count() === onlyApproved, 'approved filter');
await p.getByRole('radio', { name: 'Yalnız doğrulanmayanlar' }).click();
check(await asmRows.count() === total - onlyApproved, 'not-approved filter');
await p.getByRole('radio', { name: 'Tümü' }).click();
check(await asmRows.count() === total, 'all filter');

// #48: panels hide, stay hidden per screen, and come back (desktop and phone width)
const panels = [['ilce', ['İlçe ve çalışma penceresi', 'Alt harita']], ['veri', ['Katmanlar', 'Alt harita', 'Lejant']],
  ['yersec', ['Seçimler', 'Öneriler']], ['gerekce', ['Gerekçe kartı', 'Para hesabı']], ['guven', ['Sağlamlık testi', 'Geçmiş ve operatör']]];
const hideButtons = () => p.locator('main button', { hasText: /« gizle/ }).filter({ visible: true });
for (const width of [1440, 390]) {
  await p.setViewportSize({ width, height: 900 });
  for (const [view, names] of panels) {
    await p.goto(base + '/#' + view);
    await hideButtons().first().waitFor({ timeout: 20000 }).catch(() => fail(`${view} @${width}: nothing to hide`));
    await p.waitForTimeout(800);
    const n = await hideButtons().count();
    check(n === names.length, `${view} @${width}: ${n} panels can be hidden, expected ${names.length}`);
    for (let i = 0; i < n; i++) await hideButtons().first().click();
    await p.goto(base + '/#onay');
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
let answer = answered();
await p.locator('#cellq').fill('AB-16');
await p.locator('.hits button').first().click();
const good = (await (await answer).json()).suggestions[0].cell_id;
answer = answered();
await p.locator('#cellq').fill(good);
await p.locator('.hits button').first().click();
await answer;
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
check(await p.locator('#cellq').inputValue() === '', 'the old cell stays in the search box');
await p.goto(base + '/#ilce');
await p.getByLabel('İlçe', { exact: true }).selectOption({ label: 'Çankaya' });

// old links
await p.goto(base + '/#plan');
await p.getByRole('heading', { name: 'Yer seç', level: 2 }).waitFor();
await p.goto(base + '/#test');
await p.getByRole('button', { name: 'Tüm testleri çalıştır' }).waitFor();

// Uzman keeps the AHP form and does not see Yer seç
await p.locator('#roleSel').selectOption('uzman');
await p.waitForTimeout(800);
const unav = (await p.locator('header nav[aria-label="Ekranlar"] a').allInnerTexts()).map(s => s.trim());
check(JSON.stringify(unav) === JSON.stringify(['Önemler']), 'uzman menu: ' + unav.join(','));
await p.getByRole('tab', { name: 'İkili karşılaştırma (AHP)' }).waitFor();
await p.locator('summary', { hasText: 'Yeni uzman formu' }).waitFor();
await shot('07_uzman_ahp');

console.log(JSON.stringify({ nav, pcts, sugs, dists, chip, setup, tkgm, saved, summary: summary.slice(0, 300), features: gj.features.length, errors }, null, 1));
await b.close();
if (errors.length) process.exit(1);
