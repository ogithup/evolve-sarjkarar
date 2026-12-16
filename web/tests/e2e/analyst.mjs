// Sprint 1 done-definition, analyst flow (ONB-16, 17, 18, 19, 09, 20, 22, H1):
// login -> district -> investor inputs -> pinpoint recommendations -> reason card (rules, TKGM) -> approval -> PDF.
// Usage: node tests/e2e/analyst.mjs [http://localhost:5173] [out-dir]
// The existing flow.mjs keeps covering the 11-screen flow; this file covers the new analyst path.
import { chromium } from 'playwright';
import fs from 'node:fs';
const base = process.argv[2] || 'http://localhost:5173';
const out = process.argv[3] || 'e2e-out-analyst';
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const p = await b.newPage({ viewport: { width: 1440, height: 950 }, acceptDownloads: true });
p.on('dialog', d => d.accept());
const errors = [];
p.on('pageerror', e => errors.push(String(e)));
const shot = async n => p.screenshot({ path: `${out}/${n}.png` });
const checks = [];
const ok = (name, cond) => { checks.push([name, !!cond]); if (!cond) console.error('FAIL:', name); };

await p.goto(base);
await p.locator('#alias').fill('analist.e2e');
await p.getByRole('radio', { name: /Analist/ }).check();
await p.getByLabel(/KVKK aydınlatma/).check();
await p.getByLabel(/Ayrı rıza/).check();
await p.getByRole('button', { name: 'Giriş yap' }).click();
await p.getByRole('heading', { name: /İlçe ve çalışma penceresi/ }).waitFor();
await p.getByLabel('İlçe', { exact: true }).selectOption({ label: 'Çankaya' });
await p.waitForTimeout(1500);

// ONB-18: draw a region on the district screen (three clicks on the map, then finish)
await p.getByRole('button', { name: /Bölge çiz/ }).click();
const map = p.locator('.maplibregl-canvas').first();
const box = await map.boundingBox();
for (const [dx, dy] of [[0.35, 0.35], [0.65, 0.35], [0.5, 0.65]]) await p.mouse.click(box.x + box.width * dx, box.y + box.height * dy);
await p.getByRole('button', { name: /Çizimi bitir/ }).click();
await shot('01_bolge');

// the region must survive the next screens (ONB-18)
await p.goto(base + '/#plan');
await p.getByRole('heading', { name: /Yatırım girdileri/ }).waitFor();
ok('region kept on Plan', await p.getByText(/haritada çizilen alan/).count() > 0);

// ONB-07, 16, 19: investor inputs
await p.getByRole('radio', { name: 'Kiralanacak' }).click();
await p.getByRole('radio', { name: 'Sistem önersin' }).click();
await shot('02_girdiler');
await p.getByRole('button', { name: /Önerileri hesapla/ }).click();
await p.getByRole('link', { name: /Gerekçe kartını aç/ }).waitFor({ timeout: 30000 });
ok('radius choices (ONB-18)', await p.getByRole('radio', { name: /1 km/ }).count() > 0);
await shot('03_oneriler');

// ONB-09, 19, 20: reason card
await p.getByRole('link', { name: /Gerekçe kartını aç/ }).click();
await p.getByText('Sert kurallar').waitFor();
const tkgm = p.getByRole('link', { name: /Parseli aç \(TKGM\)/ });
ok('TKGM link has coordinates', /parselsorgu\.tkgm\.gov\.tr\/#ara\/cografi\/\d+\.\d+\/\d+\.\d+/.test(await tkgm.getAttribute('href') || ''));
ok('hard rules listed', await p.locator('.checks li').count() >= 3);
await shot('04_gerekce');

// approval + PDF report (H1): either a real PDF or the print/HTML fallback, never silence
await p.getByRole('link', { name: /Onaya geç/ }).or(p.getByRole('button', { name: /Onaya geç/ })).first().click();
await p.getByRole('button', { name: 'PDF' }).waitFor();
const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }).catch(() => null), p.getByRole('button', { name: 'PDF' }).click()]);
if (dl) { await dl.saveAs(`${out}/${dl.suggestedFilename()}`); ok('PDF is a real .pdf (H1)', dl.suggestedFilename().endsWith('.pdf')); }
else ok('PDF fallback message shown', await p.getByText(/PDF motoru yok/).count() > 0);
await shot('05_onay');

// ONB-22: every screen of the flow has back / forward
for (const h of ['ilce', 'veri', 'onem', 'uygunluk', 'plan', 'gerekce', 'onay']) {
  await p.goto(`${base}/#${h}`); await p.waitForTimeout(400);
  ok(`back/forward on #${h}`, await p.locator('a[href^="#"].btn, button.btn').filter({ hasText: /[←→]/ }).count() > 0);
}

console.log(JSON.stringify({ checks, errors }, null, 1));
await b.close();
if (errors.length || checks.some(c => !c[1])) process.exit(1);
