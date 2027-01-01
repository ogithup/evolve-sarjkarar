// The single-file demo (demo/sarjkarar-demo.html) opened from disk with the network cut: it must work on its own.
// Usage: node tests/e2e/demo.mjs [../demo/sarjkarar-demo.html] [out-dir]
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const file = path.resolve(process.argv[2] || '../demo/sarjkarar-demo.html');
const out = process.argv[3] || 'e2e-out-demo';
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
const p = await ctx.newPage();
const errors = [], outside = [];
const fail = m => { errors.push(m); console.error('FAIL', m); };
const check = (ok, m) => { if (!ok) fail(m); };
const shot = n => p.screenshot({ path: `${out}/${n}.png` });
p.on('pageerror', e => errors.push('pageerror: ' + e));
const missing = [];
p.on('console', m => { if (m.text().startsWith('demo-missing')) missing.push(m.text()); });
// no network at all: anything that is not the file itself is cut (map tiles and styles fall back to the blank map)
await ctx.route(u => u.protocol !== 'file:' && u.protocol !== 'data:' && u.protocol !== 'blob:', r => { outside.push(r.request().url()); return r.abort(); });
await p.goto(pathToFileURL(file).href);

await p.locator('#alias').fill('demo.analist');
await p.getByRole('radio', { name: /Analist/ }).check();
await p.getByLabel(/KVKK aydınlatma/).check();
await p.getByLabel(/Ayrı rıza/).check();
await p.getByRole('button', { name: 'Giriş yap' }).click();
await p.getByRole('heading', { name: /İlçe ve çalışma penceresi/ }).waitFor({ timeout: 30000 });
check(await p.locator('.demo-pill').count() === 1, 'no DEMO pill');
check((await p.getByLabel('İlçe', { exact: true }).locator('option').allInnerTexts()).join() === 'Çankaya', 'the district list is not only Çankaya');
await p.waitForTimeout(1500);
await shot('01_ilce');

await p.getByRole('link', { name: 'Bu pencereyle devam et' }).click();
await p.getByRole('heading', { name: /Veri: tarih/ }).waitFor();
await p.waitForTimeout(1500);
const lbox = p.locator('.fp-right .fp-layers');
await lbox.locator('input[type=checkbox]:not(:checked)').first().check();
await p.waitForTimeout(1000);
await shot('02_veri');

await p.locator('header nav a', { hasText: 'Yer seç' }).click();
await p.getByRole('heading', { name: 'Yer seç', level: 2 }).waitFor();
await p.locator('.sugs .link', { hasText: 'Bu kareyi seç' }).nth(1).click();
await p.locator('.sug').first().waitFor({ timeout: 20000 });
check(await p.locator('.sug').count() >= 5, 'suggestions: ' + await p.locator('.sug').count());
await p.getByRole('radio', { name: '2 km' }).click();
await p.waitForTimeout(1200);
check(await p.locator('.sug').count() >= 1, 'no suggestion at 2 km');
await p.getByRole('button', { name: 'Müşteri' }).click().catch(() => {});
await p.waitForTimeout(1200);
check(await p.locator('.sug').count() >= 1, 'no suggestion for a preset');
await p.getByRole('button', { name: 'Dengeli' }).click().catch(() => {});
await p.waitForTimeout(1000);
await shot('03_yer_sec');
await p.getByRole('button', { name: 'Planı kaydet' }).click();
await p.getByText(/kaydedildi/).first().waitFor({ timeout: 15000 });
const code = (await p.getByText(/kaydedildi/).first().textContent()).match(/P-\d+/)[0];
await p.getByRole('link', { name: 'Gerekçe kartı →' }).click();
await p.getByRole('heading', { name: /Gerekçe kartı · Öneri 1/ }).waitFor({ timeout: 20000 });
await p.getByText('Operatör gözüyle kontrol').waitFor();
await p.waitForTimeout(1500);
await shot('04_gerekce');

// money panel: live
const money = p.locator('.gk-money');
await p.waitForSelector('.mth-sum', { timeout: 15000 });
check(/^(Cazip sayılan|\d+ yıla inmesi)/.test(await money.locator('.mth-sum p').first().innerText()), 'summary paragraph');
const bar = money.locator('.mfillbar');
await bar.getByRole('button', { name: '5 yıl' }).click();
await p.waitForSelector('.mfillb.on');
check((await money.locator('input').evaluateAll(l => l.filter(i => i.value).length)) >= 6, '5 yıl did not fill the boxes');
await p.waitForFunction(() => /yılda çıkarır/.test(document.querySelector('.mth-sum p')?.textContent || ''), null, { timeout: 10000 }).catch(() => fail('no payback sentence after the fill'));
await shot('04a_para_5_yil');
await money.getByLabel('Günde kaç araç gelir?', { exact: true }).fill('3');
await p.waitForTimeout(900);
check(await bar.locator('.mfillb.on').count() === 0, 'the fill button stays dark after a hand change');
await money.getByRole('button', { name: 'Geri dönüşü hesapla' }).click();
await money.locator('.payback.res').waitFor({ timeout: 10000 }).catch(() => fail('no payback answer'));
await money.getByRole('button', { name: /^Kaydet · Öneri 1/ }).click();
await p.getByText(/kaydedildi/).first().waitFor({ timeout: 10000 }).catch(() => fail('money not saved'));

// Güven ve onay
await p.locator('header nav a', { hasText: 'Güven ve onay' }).click();
await p.getByRole('button', { name: 'Tüm testleri çalıştır' }).click();
await p.locator('.gochecks li').nth(7).waitFor({ timeout: 30000 });
await p.getByText(/Dört denemenin|Bazı denemelerde/).waitFor({ timeout: 60000 }).catch(() => fail('robustness text missing'));
await p.locator('#gonote').fill('demo: analist notu');
await p.getByRole('button', { name: 'Onaya gönder' }).click();
await p.getByText('Plan onaya gönderildi.').first().waitFor({ timeout: 10000 }).catch(() => fail('submit gives no answer'));
await shot('05_guven_onay');
const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), (async () => { await p.locator('summary', { hasText: 'Diğer biçimler' }).click(); await p.getByRole('button', { name: 'GEOJSON' }).click(); })()]);
await dl.saveAs(`${out}/plan.geojson`);
check(JSON.parse(fs.readFileSync(`${out}/plan.geojson`, 'utf8')).features.length >= 1, 'geojson export is empty');

// decision maker
await p.locator('#roleSel').selectOption('karar');
await p.getByText('Rol değişti').first().waitFor();
await p.locator('.bellbtn').click();
check((await p.locator('.bellpop').innerText()).includes('demo: analist notu'), 'the bell does not show the analyst note');
await p.locator('.bellpop').getByRole('button', { name: 'Planı aç' }).first().click();
await p.locator('.gochecks li').nth(7).waitFor({ timeout: 20000 });
await p.locator('#goreason').fill('demo: trafo için EDAŞ yanıtı bekleniyor');
await p.getByRole('button', { name: 'Geri gönder' }).click();
await p.getByText('Plan analiste geri gönderildi.').first().waitFor({ timeout: 10000 }).catch(() => fail('send back gives no answer'));
await p.locator('#roleSel').selectOption('analist');
await p.getByText('Rol değişti').first().waitFor();
await p.goto(pathToFileURL(file).href + '#guven');
await p.locator('.gostrip').waitFor({ timeout: 15000 }).catch(() => fail('no red strip for the returned plan'));
await p.getByRole('button', { name: 'Düzelttim, yeniden gönder' }).click();
await p.getByText('Plan onaya gönderildi.').first().waitFor({ timeout: 10000 });
await p.locator('#roleSel').selectOption('karar');
await p.getByText('Rol değişti').first().waitFor();
await p.evaluate(() => { location.hash = '#onay'; });                   // old link opens the merged screen
await p.locator('#goreason').waitFor();
await p.locator('#goreason').fill('demo: onay');
const approve = p.getByRole('button', { name: 'Onayla' });
if (await approve.isEnabled()) { await approve.click(); await p.getByText(/Onaylandı \(Karar verici\)/).waitFor({ timeout: 10000 }).catch(() => fail('approval is not shown')); }
else console.log('approve closed: a check failed for this plan');
await shot('06_karar');

// analyst asks for a field check, the field worker answers, the analyst sees it
await p.locator('#roleSel').selectOption('analist');
await p.getByText('Rol değişti').first().waitFor();
await p.evaluate(() => { location.hash = '#guven'; });
await p.getByRole('button', { name: 'Saha kontrolü iste' }).first().click();
await p.locator('#fqnote').fill('demo: pano yakın mı?');
await p.getByRole('button', { name: 'İsteği gönder' }).click().catch(async () => { await p.locator('.fqform .btn.primary').click(); });
await p.getByText(/Saha kontrolü istendi/).first().waitFor({ timeout: 10000 }).catch(() => fail('field request gives no answer'));
await p.locator('#roleSel').selectOption('saha');
await p.getByText('Rol değişti').first().waitFor();
await p.locator('.sahrow.asked').first().waitFor({ timeout: 15000 }).catch(() => fail('the field worker does not see the request'));
await shot('07a_saha_istek');
await p.locator('.sahrow.asked').first().click();
await p.getByRole('button', { name: 'Bildirimi gönder' }).click();
await p.locator('button', { hasText: /Kontrol ettiklerim\s*1/ }).waitFor({ timeout: 15000 }).catch(() => fail('the field check is not counted under Kontrol ettiklerim'));
await shot('07b_saha_bitti');
await p.locator('#roleSel').selectOption('analist');
await p.getByText('Rol değişti').first().waitFor();
await p.evaluate(() => { location.hash = '#guven'; });
await p.waitForTimeout(1500);
await shot('07c_analist_saha_sonucu');
// field worker
await p.locator('#roleSel').selectOption('analist');
await p.getByText('Rol değişti').first().waitFor();
await p.locator('header nav a', { hasText: 'Gerekçe kartı' }).click();
await p.getByRole('heading', { name: /Gerekçe kartı · Öneri/ }).waitFor();
await p.locator('#roleSel').selectOption('saha');
await p.getByText('Rol değişti').first().waitFor();
await p.waitForTimeout(2500);
await shot('07_saha');
check(await p.locator('main').innerText().then(x => x.length > 40), 'the field screen is empty');

console.log(JSON.stringify({ code, outside: outside.length, missing, errors }, null, 1));
await b.close();
process.exit(errors.length ? 1 : 0);
