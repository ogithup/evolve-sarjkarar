// v2 done-definition flow (#74-#77), clicked in a real browser:
// login -> Çankaya -> Veri -> Yer seç (Az/Orta/Çok, cell search, 5 suggestions, save) -> Gerekçe kartı (all suggestions)
// -> Güven (one job) -> Onay (GeoJSON) ; old links (#plan, #test) ; Uzman still reaches the AHP form.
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
const nav = (await p.locator('header nav[aria-label="Ekranlar"] a').allInnerTexts()).map(s => s.trim());
check(JSON.stringify(nav) === JSON.stringify(['İlçe', 'Veri', 'Yer seç', 'Gerekçe kartı', 'Güven', 'Onay']), 'menu: ' + nav.join(' · '));
await p.getByRole('link', { name: 'Bu pencereyle devam et' }).click();
await p.getByRole('heading', { name: /Veri: tarih/ }).waitFor();
await p.waitForTimeout(1200);
await shot('02_veri');

// Yer seç
await p.locator('header nav a', { hasText: 'Yer seç' }).click();
await p.getByRole('heading', { name: 'Yer seç' }).waitFor();
const want = { Trafik: 'Çok', 'Nüfus': 'Çok', 'Market / AVM': 'Orta', 'Ana yola erişim': 'Orta', 'Rakip DC istasyon uzak': 'Orta', 'Arsa / otopark maliyeti': 'Az', 'Elektrik (trafo)': 'Az' };
for (const [crit, lv] of Object.entries(want)) await p.getByRole('radiogroup', { name: crit, exact: true }).getByRole('radio', { name: lv, exact: true }).click();
const pcts = await p.locator('.levels td.pct').allInnerTexts();
check(JSON.stringify(pcts) === JSON.stringify(['%21', '%21', '%14', '%14', '%7', '%14', '%7']), 'level %: ' + pcts.join(','));
await p.locator('#cellq').fill('Ayrancı');
await p.locator('.hits button').first().click();
await p.locator('.sug').first().waitFor({ timeout: 20000 });
await p.getByRole('radio', { name: '1 km' }).click();
await p.getByRole('button', { name: 'Önerileri yenile' }).click();
await p.waitForTimeout(1500);
const sugs = await p.locator('.sug').count();
check(sugs >= 1 && sugs <= 5, 'suggestions: ' + sugs);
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
await p.getByRole('heading', { name: /Gerekçe kartı · Öneri 1/ }).waitFor();
await p.getByText('Operatör gözüyle kontrol').waitFor();
await p.waitForTimeout(1200);
await shot('04_gerekce');
for (let r = 1; r <= sugs; r++) {
  await p.getByRole('radiogroup', { name: 'Öneri' }).getByRole('radio', { name: String(r), exact: true }).click();
  await p.getByRole('heading', { name: 'Gerekçe kartı · Öneri ' + r }).waitFor();
  await p.locator('.tbl.ops tr').nth(4).waitFor();
  const rows = await p.locator('.tbl.ops tr').count();
  check(rows === 5, `card ${r}: ${rows} operator rows`);
}
const card = await p.locator('.gk-card').innerText();
check(card.includes('veri aranıyor') && /Başkent EDAŞ'a sor|veri aranıyor/.test(card), 'card badges');

// Güven: one job
await p.locator('header nav a', { hasText: 'Güven' }).click();
await p.getByRole('button', { name: 'Tüm testleri çalıştır' }).click();
await p.getByText('Özet:').waitFor({ timeout: 120000 });
await p.waitForTimeout(800);
const summary = await p.locator('.summary').innerText();
const robRows = await p.locator('.tbl.rob tbody tr').count();
check(robRows === sugs, 'robustness rows ' + robRows);
check(!(await p.locator('.ys-right').innerText()).includes('%{'), 'placeholder text in scenarios');
await shot('05_guven');

// Onay
await p.locator('header nav a', { hasText: 'Onay' }).click();
await p.getByRole('button', { name: 'GEOJSON' }).waitFor();
const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'GEOJSON' }).click()]);
await dl.saveAs(`${out}/plan.geojson`);
await shot('06_onay');
const gj = JSON.parse(fs.readFileSync(`${out}/plan.geojson`, 'utf8'));
check(gj.features.length === sugs, 'geojson features ' + gj.features.length);

// old links
await p.goto(base + '/#plan');
await p.getByRole('heading', { name: 'Yer seç' }).waitFor();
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

console.log(JSON.stringify({ nav, pcts, sugs, dists, chip, saved, summary: summary.slice(0, 300), features: gj.features.length, errors }, null, 1));
await b.close();
if (errors.length) process.exit(1);
