// Uçtan uca test (Chrome, iPhone 15 Pro boyutu). Önce: python3 -m http.server 8765
// Kullanım: BACKUP=/yol/yedek.json OUT=/ekran/klasoru node tests/e2e.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');

const URL_ = process.env.URL || 'http://localhost:8765/';
const OUT = process.env.OUT || path.join(__dirname, 'out');
const BACKUP = process.env.BACKUP;
fs.mkdirSync(OUT, { recursive: true });
const iPhone15Pro = { viewport: { width: 393, height: 852 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', reducedMotion: 'reduce' };
let n = 0;
const ok = (msg) => console.log(`✔ ${++n}. ${msg}`);
const text = (page, sel) => page.locator(sel).first().innerText();
const tab = (page, name) => page.click(`#tabbar [data-tab="${name}"]`);
const tile = (page, k) => page.locator(`[data-tile="${k}"] .t-val`).innerText();
// Sahte saat: uygulamanın tek zaman kaynağı Date.now'u kaydırır (gerçek saniyeler de akmaya devam eder).
async function fakeTime(ctx, iso) {
  await ctx.addInitScript((t) => {
    const orig = Date.now.bind(Date);
    let off = sessionStorage.getItem('__off');
    if (off == null) { off = t - orig(); sessionStorage.setItem('__off', String(off)); }
    off = Number(off);
    Date.now = () => orig() + off;
    window.__ff = (ms) => { off += ms; sessionStorage.setItem('__off', String(off)); };
  }, Date.parse(iso));
}
async function ff(page, ms) {
  await page.evaluate((m) => window.__ff(m), ms);
  await page.waitForTimeout(1100);
}
// 1.3: kutlama ekranı (seri/hedef) ve oturum sonrası değerlendirme penceresi akışı kapatır
async function dismissCelebrations(page) {
  for (let i = 0; i < 4; i++) {
    const b = page.locator('[data-celebrate-close]');
    try { await b.first().waitFor({ state: 'visible', timeout: 800 }); } catch { return; }
    await b.first().click();
    await page.waitForTimeout(350);
  }
}
const secs = (s) => s.split(':').reduce((a, b) => a * 60 + +b, 0);
const MIN = 60000;

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const errors = [];

  // ---- 1) Manuel kayıt + kronometre (sahte saat) ----
  {
    const ctx = await browser.newContext(iPhone15Pro);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await fakeTime(ctx, '2026-11-10T14:00:00+03:00');
    await page.goto(URL_);
    await page.screenshot({ path: `${OUT}/01-ilk-acilis.png` });
    assert.equal(await page.locator('#timer-course option').count(), 1);
    assert.equal(await text(page, '#timer-course option'), 'PSYC 100');
    ok('İlk açılış: PSYC 100 örnek ders, kronometre hazır');

    await page.click('.view[data-view="home"] [data-action="add-manual"]');
    await page.selectOption('#m-hours', '0');
    await page.selectOption('#m-mins', '0');
    await page.click('.sheet button[type="submit"]');
    assert.match(await text(page, '.sheet .error'), /0 dakika/);
    ok('0 dakika reddedildi');
    await page.selectOption('#m-hours', '2');
    await page.locator('.sheet [data-scale="productivity"] .scale-row button').nth(7).click();
    await page.fill('#r-note', 'Ch. 4 bitti');
    await page.screenshot({ path: `${OUT}/02-calisma-ekle.png` });
    await page.click('.sheet button[type="submit"]');
    assert.equal(await page.locator('.sheet').count(), 0);
    await page.waitForSelector('[data-celebrate="streak"]');
    await page.screenshot({ path: `${OUT}/02b-seri-kutlamasi.png` });
    await dismissCelebrations(page);
    ok('Bugünün seri hedefi tutunca seri kutlaması bir kez açıldı');
    assert.equal(await text(page, '#today-total'), '2 sa');
    await tab(page, 'stats');
    for (const k of ['today', 'week', 'month', 'semester']) assert.equal(await tile(page, k), '2 sa', k);
    await page.screenshot({ path: `${OUT}/03-istatistik.png` });
    ok('2 saatlik manuel PSYC 100 → bugün/hafta/ay/dönem = 2 sa');
    await tab(page, 'log');
    assert.equal(await page.locator('.log-item').count(), 1);
    assert.equal(await text(page, '.log-item .badge'), 'Manuel kayıt');
    ok('Günlük’te “Manuel kayıt” etiketi');
    assert.equal(await text(page, '.log-item .log-scores'), 'Verim 8');
    assert.equal(await text(page, '.log-item .log-note'), 'Ch. 4 bitti');
    await page.click('.log-item .log-title');
    assert.equal(await page.inputValue('#r-note'), 'Ch. 4 bitti');
    assert.equal(await page.locator('.sheet [data-scale="productivity"] [aria-pressed="true"]').innerText(), '8');
    await page.click('.sheet .ghost-btn');
    ok('Çalışma eklerken verilen verimlilik puanı ve yorum Günlük’te ve düzenlemede görünüyor');

    await tab(page, 'home');
    await page.click('[data-act="start"]');
    await ff(page, 10 * MIN);
    await page.click('[data-act="pause"]');
    const atPause = await text(page, '#clock');
    assert.ok(secs(atPause) >= 600 && secs(atPause) < 610, atPause);
    await ff(page, 30 * MIN);
    assert.equal(await text(page, '#clock'), atPause);
    // manuel kayıt aktif kronometreyi bozmaz
    await page.click('.view[data-view="home"] [data-action="add-manual"]');
    await page.selectOption('#m-hours', '0');
    await page.selectOption('#m-mins', '15');
    await page.click('.sheet button[type="submit"]');
    assert.equal(await text(page, '#clock'), atPause);
    assert.match(await text(page, '#timer-status'), /Duraklatıldı/);
    await page.click('[data-act="resume"]');
    await ff(page, 5 * MIN);
    const running = await text(page, '#clock');
    assert.ok(secs(running) >= 900 && secs(running) < 915, running);
    await page.screenshot({ path: `${OUT}/04-kronometre-calisiyor.png` });
    await page.click('[data-act="finish"]');
    assert.equal(await text(page, '#clock'), '00:00:00');
    await dismissCelebrations(page);
    await page.waitForSelector('[data-reward]');
    await page.click('[data-reflect-skip]');
    assert.equal(await page.locator('[data-celebrate]').count(), 0, 'aynı gün ikinci seri kutlaması olmamalı');
    await tab(page, 'log');
    const durs = await page.locator('.log-item .log-dur').allInnerTexts();
    assert.ok(durs.includes('15 dk'), durs.join());
    const timerItem = page.locator('.log-item', { hasText: 'Kronometre' });
    assert.match(await timerItem.innerText(), /2 parça/);
    ok(`Duraklat/devam: 10 dk + 30 dk ara + 5 dk → ${running} gösterildi, 15 dk kaydedildi (boşluk sayılmadı)`);

    // oturum silme
    const before = await page.locator('.log-item').count();
    await page.locator('.log-item', { hasText: 'Kronometre' }).locator('[data-delete]').click();
    await page.click('.sheet [data-confirm]');
    assert.equal(await page.locator('.log-item').count(), before - 1);
    await tab(page, 'stats');
    assert.equal(await tile(page, 'today'), '2 sa 15 dk');
    ok('Oturum silindi, istatistik hemen güncellendi');
    await ctx.close();
  }

  // ---- 2) Gerçek zaman: yeniden yükleme ve arka plan ----
  {
    const ctx = await browser.newContext(iPhone15Pro);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(URL_);
    await page.click('[data-act="start"]');
    const started = Date.now();
    await page.close();                // sayfa tamamen kapandı (Safari'nin sekmeyi atması gibi)
    await new Promise((r) => setTimeout(r, 3200));
    const page2 = await ctx.newPage();
    await page2.goto(URL_);
    const shown = await text(page2, '#clock');
    const sh = secs(shown);
    assert.ok(sh >= 3 && sh <= Math.ceil((Date.now() - started) / 1000) + 1, shown);
    ok(`Sayfa kapanıp açılınca süre zaman damgasından devam etti (${shown})`);
    await ctx.close();
  }

  // ---- 3) Eski yedeği içe aktar, dışa aktar, tekrar içe aktar ----
  if (BACKUP) {
    const ctx = await browser.newContext({ ...iPhone15Pro, acceptDownloads: true });
    await fakeTime(ctx, '2026-11-10T23:30:00+03:00');
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(URL_);
    await tab(page, 'settings');
    await page.screenshot({ path: `${OUT}/05-ayarlar.png`, fullPage: true });
    for (const t of ['home', 'stats', 'log', 'settings']) {
      await tab(page, t);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(over <= 0, `${t} sekmesi yatay taşıyor: ${over}px`);
    }
    ok('Hiçbir sekmede yatay taşma yok (393 px)');

    // bozuk dosya
    await page.setInputFiles('#import-file', { name: 'bozuk.json', mimeType: 'application/json', buffer: Buffer.from('{"courses": [') });
    await page.waitForSelector('.sheet h3');
    assert.equal(await text(page, '.sheet h3'), 'Yedek yüklenemedi');
    assert.match(await text(page, '.sheet'), /geçerli bir JSON değil/);
    await page.screenshot({ path: `${OUT}/06-bozuk-yedek.png` });
    await page.click('.sheet .primary-btn');
    ok('Bozuk JSON → anlaşılır hata, veri değişmedi');

    const before = fs.readFileSync(BACKUP);
    await page.setInputFiles('#import-file', BACKUP);
    await page.waitForSelector('.sheet [data-confirm]');
    const summary = await text(page, '.sheet');
    assert.match(summary, /4 ders/);
    assert.match(summary, /19 oturum \(0 manuel\)/);
    assert.match(summary, /değiştirilecek/);
    await page.screenshot({ path: `${OUT}/07-yedek-onay.png` });
    await page.click('.sheet [data-confirm]');
    assert.ok(Buffer.compare(before, fs.readFileSync(BACKUP)) === 0, 'yedek dosyası değişti!');
    await tab(page, 'log');
    assert.equal(await page.locator('.log-item').count(), 19);
    assert.equal(await page.locator('.log-item .badge.manual').count(), 0);
    await page.screenshot({ path: `${OUT}/08-gunluk.png` });
    await tab(page, 'stats');
    const semBefore = await tile(page, 'semester');
    assert.equal(semBefore, '23 sa 24 dk');
    await page.click('[data-period="semester"]');
    await page.screenshot({ path: `${OUT}/09-istatistik-donem.png`, fullPage: true });
    ok(`Eski yedek içe aktarıldı: 19 oturum, dönem toplamı ${semBefore}; dosya değişmedi`);

    // yeni kayıt + indir
    await tab(page, 'home');
    await page.screenshot({ path: `${OUT}/10-ana-sayfa-yedekli.png`, fullPage: true });
    await page.click('.view[data-view="home"] [data-action="add-manual"]');
    await page.selectOption('#m-hours', '2');
    await page.selectOption('#m-mins', '15');
    await page.click('.sheet button[type="submit"]');
    await dismissCelebrations(page);
    await tab(page, 'settings');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#export-btn')]);
    assert.equal(dl.suggestedFilename(), 'ders-zamani-yedek-2026-11-10.json');
    const exported = path.join(OUT, 'yeni-yedek.json');
    await dl.saveAs(exported);
    const data = JSON.parse(fs.readFileSync(exported, 'utf8'));
    assert.equal(data.version, 2);
    assert.equal(data.sessions.length, 20);
    assert.equal(data.sessions.filter((s) => s.source === 'manual').length, 1);
    ok('Yeni yedek indirildi (v2, 20 oturum, 1 manuel)');

    // temiz cihazda geri yükle
    const ctx2 = await browser.newContext(iPhone15Pro);
    await fakeTime(ctx2, '2026-11-10T23:30:00+03:00');
    const p2 = await ctx2.newPage();
    p2.on('pageerror', (e) => errors.push(e.message));
    await p2.goto(URL_);
    await tab(p2, 'settings');
    await p2.setInputFiles('#import-file', exported);
    await p2.click('.sheet [data-confirm]');
    await tab(p2, 'log');
    assert.equal(await p2.locator('.log-item').count(), 20);
    assert.equal(await p2.locator('.log-item .badge.manual').count(), 1);
    await tab(p2, 'stats');
    assert.equal(await tile(p2, 'semester'), '25 sa 39 dk');
    const stored = await p2.evaluate(() => JSON.parse(localStorage.getItem('dersZamani.v2')));
    assert.deepEqual(stored.sessions, data.sessions);
    assert.deepEqual(stored.courses, data.courses);
    ok('İndirilen yedek başka cihazda geri yüklendi: 20 oturum, 25 sa 39 dk, birebir aynı');
    await ctx2.close();

    // ders silme onayı
    await tab(page, 'settings');
    const row = page.locator('[data-course-row="psyc100"]');
    await row.locator('.icon-btn').click();
    const msg = await text(page, '.sheet');
    assert.match(msg, /kayıt da kalıcı olarak silinecek/);
    await page.screenshot({ path: `${OUT}/11-ders-silme-onayi.png` });
    await page.click('.sheet .ghost-btn');
    assert.equal(await page.locator('[data-course-row]').count(), 4);
    ok('Ders silme: bağlı kayıt sayısıyla onay istendi, vazgeçince hiçbir şey silinmedi');
    await ctx.close();
  }

  // ---- 4) XSS + çevrimdışı ----
  {
    const ctx = await browser.newContext(iPhone15Pro);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    let alerted = false;
    page.on('dialog', async (d) => { alerted = true; await d.dismiss(); });
    await page.goto(URL_);
    await tab(page, 'settings');
    await page.click('#add-course-btn');
    await page.fill('#new-course-name', '<img src=x onerror=alert(1)>');
    await page.click('.sheet button[type="submit"]');
    await tab(page, 'home');
    await page.waitForTimeout(300);
    assert.equal(alerted, false);
    assert.equal(await page.locator('#app img').count(), 0);
    ok('HTML içeren ders adı düz metin olarak gösterildi');

    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await ctx.setOffline(true);
    await page.reload();
    assert.equal(await text(page, '.top h1'), 'Ders Zamanı');
    assert.ok(await page.locator('.course-card').count() >= 2);
    const caches = await page.evaluate(() => caches.keys());
    assert.deepEqual(caches, ['ders-zamani-1.5.5']);
    ok('Çevrimdışı açılış (service worker, önbellek ders-zamani-1.5.5)');
    await ctx.close();
  }

  assert.deepEqual(errors, [], 'sayfa hataları: ' + errors.join(' | '));
  ok('Hiç JavaScript hatası yok');
  await browser.close();
})().catch((e) => { console.error('✘', e); process.exit(1); });
