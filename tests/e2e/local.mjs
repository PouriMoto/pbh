// ذخیرهٔ مستقیم Studio در پوشهٔ پروژه (فقط `astro dev`) + امنیت endpoint /__pbh
//   npm run test:local
import { chromium } from 'playwright';
import { execSync, spawn } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { rmSync, readdirSync, readFileSync, existsSync, mkdtempSync, symlinkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { reporter } from '../helpers/lib.mjs';

const ROOT = process.cwd();
const PORT = 4417;
const R = reporter();
const { ok } = R;
const PHONE = '09120000000';
const PASS = 'correct horse battery staple test 2026';
const DIRS = ['src/content/articles', 'src/content/projects', 'src/content/roadmaps', 'src/content/ai-library'];

const rmTest = () => {
  for (const d of DIRS) {
    const p = join(ROOT, d);
    if (!existsSync(p)) continue;
    for (const f of readdirSync(p)) if (f.startsWith('zz-test')) rmSync(join(p, f), { recursive: true, force: true });
  }
};
const exists = (p) => existsSync(join(ROOT, p));

// ───── ابزار درخواست خام (برای Host/Origin دلخواه) ─────
const rq = (method, path, { host, headers = {}, body, noMarker } = {}) =>
  new Promise((resolve, reject) => {
    const h = { host: host ?? `127.0.0.1:${PORT}`, ...(noMarker ? {} : { 'x-pbh-local': '1' }), ...headers };
    if (body !== undefined) h['content-type'] = 'application/json';
    const req = httpRequest({ host: '127.0.0.1', port: PORT, method, path, headers: h }, (res) => {
      let b = '';
      res.on('data', (c) => (b += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b }));
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
const write = (files, opts) => rq('POST', '/__pbh/write', { body: JSON.stringify({ files }), ...opts });
const b64 = (s) => Buffer.from(s).toString('base64');

const VALID_MD = `---
title: "مقالهٔ آزمایشی خام"
description: "این مقاله فقط برای آزمودن ذخیرهٔ مستقیم ساخته شده و بعد از آزمون پاک می‌شود."
date: 2026-11-08
draft: true
---

## تیتر

متن.
`;

let dev, browser, outside;
const stopDev = () => {
  try {
    if (dev?.pid) process.kill(-dev.pid, 'SIGKILL');
  } catch {}
};

try {
  rmTest();
  execSync('node scripts/admin-auth.mjs', { cwd: ROOT, stdio: 'pipe', env: { ...process.env, ADMIN_PHONE: PHONE, ADMIN_PASSWORD: PASS } });
  dev = spawn('npx', ['astro', 'dev', '--port', String(PORT), '--host', '127.0.0.1'], { cwd: ROOT, detached: true, stdio: 'ignore', env: { ...process.env, ADMIN_PHONE: PHONE, ADMIN_PASSWORD: PASS } });
  let up = false;
  for (let i = 0; i < 90 && !up; i++) {
    try {
      up = (await rq('GET', '/admin/', { noMarker: true })).status === 200;
    } catch {}
    if (!up) await new Promise((r) => setTimeout(r, 1000));
  }
  ok('سرور dev بالا آمد', up);
  if (!up) throw new Error('dev server did not start');

  // ───── ۱) شرایط همهٔ درخواست‌ها ─────
  const good = await rq('GET', '/__pbh/ping');
  ok('ping با Host و سربرگ درست: ۲۰۰ و بدون CORS', good.status === 200 && JSON.parse(good.body).ok === true && !good.headers['access-control-allow-origin'] && /no-store/.test(good.headers['cache-control'] ?? ''));
  ok('بدون سربرگ x-pbh-local: ۴۰۳', (await rq('GET', '/__pbh/ping', { noMarker: true })).status === 403);
  ok('Host بیگانه (DNS rebinding): ۴۰۳', (await rq('GET', '/__pbh/ping', { host: 'evil.example:4417' })).status === 403);
  ok('Host با دامنهٔ شبیه localhost: ۴۰۳', (await rq('GET', '/__pbh/ping', { host: 'localhost.evil.example' })).status === 403);
  ok('Origin بیگانه: ۴۰۳', (await rq('GET', '/__pbh/ping', { headers: { origin: 'https://evil.example' } })).status === 403);
  ok('Origin هم‌میزبان پذیرفته می‌شود', (await rq('GET', '/__pbh/ping', { headers: { origin: `http://127.0.0.1:${PORT}` } })).status === 200);
  ok('Sec-Fetch-Site: cross-site رد می‌شود', (await rq('GET', '/__pbh/ping', { headers: { 'sec-fetch-site': 'cross-site' } })).status === 403);
  const pre = await rq('OPTIONS', '/__pbh/write', { headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST', 'access-control-request-headers': 'x-pbh-local' } });
  ok('پیش‌پرواز CORS برای سایت بیگانه هیچ‌وقت سربرگ Access-Control-Allow-Origin نمی‌گیرد (مرورگر پاسخ را رد می‌کند)', !pre.headers['access-control-allow-origin'], JSON.stringify({ status: pre.status, h: pre.headers }));
  // پروژهٔ localhost دیگر (مثلاً ابزار دیگری روی پورت ۳۰۰۰): Vite ممکن است پیش‌پرواز را رد نکند، ولی درخواست اصلی با Origin ناهمخوان ۴۰۳ می‌گیرد
  ok('Origin یک localhost دیگر (پورت دیگر) هم ۴۰۳ می‌گیرد', (await rq('GET', '/__pbh/ping', { headers: { origin: 'http://localhost:3000' } })).status === 403 && (await write([{ path: 'src/content/articles/zz-test-o/index.md', b64: b64(VALID_MD) }], { headers: { origin: 'http://127.0.0.1:3000' } })).status === 403 && !exists('src/content/articles/zz-test-o'));
  ok('GET روی /write و POST روی /list پذیرفته نمی‌شود', (await rq('GET', '/__pbh/write')).status === 404 && (await rq('POST', '/__pbh/list?dir=articles', { body: '{}' })).status === 404);

  // ───── ۲) مسیرهای ناامن (هیچ‌کدام نباید چیزی بنویسد) ─────
  const bad = [
    '../package.json', '/etc/passwd', 'src/content/articles/../../package.json', 'src/content/articles/zz-test-x/../../../x.txt',
    'src/config/site.ts', 'src/pages/hack.astro', 'public/x.txt', 'src/content/pages/x.mdx', 'src/content/graph.yaml', 'astro.config.ts',
    'src/content/articles/Bad_Slug/index.md', 'src/content/articles/zz-test-ok\\x.md', 'src/content/articles/zz-test-ok//x.md', 'C:/x.txt',
    'src/content/roadmaps/zz-test-rm/nested.yaml', 'src/content/articles/zz-test-ok/.hidden', 'src/content/articles/zz-test-ok/.git/config',
    'src/content/articles/zz-test-ok/a\0b.md', 'src/content/articles', 'src/content/articles/', 'src/content/articles/zz-test-ok', '',
  ];
  let allBad = true;
  const bads = [];
  for (const p of bad) {
    const r = await write([{ path: p, b64: b64('x') }]);
    if (r.status !== 400) {
      allBad = false;
      bads.push(`${JSON.stringify(p)}→${r.status}`);
    }
  }
  ok(`${bad.length} مسیر ناامن/غیرمجاز همه ۴۰۰ می‌گیرند`, allBad, bads.join(' | '));
  ok('هیچ فایلی بیرون از محتوا ساخته نشد', !exists('x.txt') && !exists('src/config/hack.astro') && !exists('public/x.txt') && !exists('src/pages/hack.astro') && !exists('src/content/pages/x.mdx'));

  const mixed = await write([{ path: 'src/content/articles/zz-test-mixed/index.md', b64: b64(VALID_MD) }, { path: 'src/config/site.ts', b64: b64('x') }]);
  ok('دسته‌ای با یک مسیر بد: ۴۰۰ و فایلِ خوب هم نوشته نمی‌شود', mixed.status === 400 && !exists('src/content/articles/zz-test-mixed'));
  ok('JSON خراب، فهرست خالی و محتوای base64 خراب: ۴۰۰', (await rq('POST', '/__pbh/write', { body: '{oops' })).status === 400 && (await write([])).status === 400 && (await write([{ path: 'src/content/articles/zz-test-b/index.md', b64: '!!!' }])).status === 400 && !exists('src/content/articles/zz-test-b'));
  ok('مسیر تکراری در یک دسته رد می‌شود', (await write([{ path: 'src/content/articles/zz-test-d/a.txt', b64: b64('1') }, { path: 'src/content/articles/zz-test-d/a.txt', b64: b64('2') }])).status === 400 && !exists('src/content/articles/zz-test-d'));
  const many = Array.from({ length: 1601 }, (_, i) => ({ path: `src/content/articles/zz-test-many/f${i}.txt`, b64: 'eA==' }));
  ok('بیش از ۱۶۰۰ فایل: ۴۱۳ و چیزی نوشته نمی‌شود', (await write(many)).status === 413 && !exists('src/content/articles/zz-test-many'));
  const big = Buffer.alloc(56 * 1024 * 1024).toString('base64');
  ok('فایل بزرگ‌تر از ۵۵ مگابایت: ۴۱۳', (await write([{ path: 'src/content/projects/zz-test-big/play/big.bin', b64: big }])).status === 413 && !exists('src/content/projects/zz-test-big'));

  // symlink: مقصد واقعی باید داخل src/content بماند
  outside = mkdtempSync(join(tmpdir(), 'pbh-outside-'));
  const link = join(ROOT, 'src/content/articles/zz-test-link');
  symlinkSync(outside, link);
  const viaLink = await write([{ path: 'src/content/articles/zz-test-link/index.md', b64: b64('x') }]);
  unlinkSync(link);
  ok('نوشتن از راه symlink به بیرون پروژه رد می‌شود', viaLink.status === 400 && !existsSync(join(outside, 'index.md')));

  // ───── ۳) نوشتن/خواندن/فهرست درست ─────
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const w = await write([
    { path: 'src/content/articles/zz-test-raw/index.md', b64: b64(VALID_MD) },
    { path: 'src/content/articles/zz-test-raw/pic.png', b64: png.toString('base64') },
    { path: 'src/content/projects/zz-test-raw/play/sub/x.js', b64: b64('console.log(1)') },
    { path: 'src/content/roadmaps/zz-test-rm.yaml', b64: b64('slug: zz-test-rm\n') },
  ]);
  ok('نوشتن مجاز: ۲۰۰ و فهرست فایل‌ها برمی‌گردد', w.status === 200 && JSON.parse(w.body).written.length === 4);
  ok('محتوای باینری دقیقاً بدون تغییر نوشته می‌شود (تصویر)', readFileSync(join(ROOT, 'src/content/articles/zz-test-raw/pic.png')).equals(png));
  ok('زیرپوشه‌ها ساخته می‌شوند (play/sub/x.js)', readFileSync(join(ROOT, 'src/content/projects/zz-test-raw/play/sub/x.js'), 'utf8') === 'console.log(1)');
  const lst = JSON.parse((await rq('GET', '/__pbh/list?dir=articles')).body).names;
  ok('/list پوشهٔ مقاله‌ها را برمی‌گرداند و dir نامعتبر ۴۰۰ می‌دهد', lst.includes('zz-test-raw') && (await rq('GET', '/__pbh/list?dir=pages')).status === 400 && (await rq('GET', '/__pbh/list?dir=../..')).status === 400);
  const rd = await rq('GET', '/__pbh/read?path=' + encodeURIComponent('src/content/articles/zz-test-raw/index.md'));
  ok('/read متن مقاله را می‌دهد', rd.status === 200 && JSON.parse(rd.body).text === VALID_MD);
  const badReads = ['package.json', '../package.json', 'src/config/admin-auth.json', 'src/config/site.ts', 'src/content/articles/zz-test-raw/pic.png', 'src/content/articles/../../package.json', '.env'];
  let readsBad = true;
  for (const p of badReads) if ((await rq('GET', '/__pbh/read?path=' + encodeURIComponent(p))).status !== 400) readsBad = false;
  ok('خواندن فایل‌های غیرمجاز (package.json، admin-auth، .env، تصویر) رد می‌شود', readsBad);
  ok('/read برای فایل ناموجود ۴۰۴ می‌دهد', (await rq('GET', '/__pbh/read?path=' + encodeURIComponent('src/content/articles/zz-test-none/index.md'))).status === 404);
  // کتابخانهٔ AI: فقط src/content/ai-library/<slug>/index.md
  const LIB = '---\ntitle: "آیتم آزمایشی"\nkind: prompt\nsummary: "خلاصهٔ آزمایشی آیتم"\ndate: 2026-11-29\ntext: |-\n  متن آزمایشی که از سی نویسه بیشتر است تا معتبر باشد\n---\n';
  const libBad = ['src/content/ai-library/zz-test-lib/extra.md', 'src/content/ai-library/zz-test-lib/sub/index.md', 'src/content/ai-library/zz-test-lib/cover.png', 'src/content/ai-library/Bad_Slug/index.md', 'src/content/ai-library/index.md', 'src/content/ai-library/../articles/zz-test-x/index.md', 'src/content/ai-library/zz-test-lib/index.mdx'];
  let libAllBad = true;
  for (const p of libBad) if ((await write([{ path: p, b64: b64('x') }])).status !== 400) libAllBad = false;
  ok('کتابخانه: هر مسیری جز <slug>/index.md رد می‌شود (فایل دیگر، زیرپوشه، تصویر، slug بد، mdx)', libAllBad && !exists('src/content/ai-library/zz-test-lib'));
  const wl = await write([{ path: 'src/content/ai-library/zz-test-lib/index.md', b64: b64(LIB) }]);
  ok('کتابخانه: نوشتن index.md مجاز است و /list و /read آن را می‌دهند', wl.status === 200 && JSON.parse((await rq('GET', '/__pbh/list?dir=ai-library')).body).names.includes('zz-test-lib') && JSON.parse((await rq('GET', '/__pbh/read?path=' + encodeURIComponent('src/content/ai-library/zz-test-lib/index.md'))).body).text === LIB);
  rmTest();

  // ───── ۴) Studio در مرورگر ─────
  browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  const wait = (text, ms = 15000) => page.waitForFunction((t) => document.getElementById('log')?.textContent?.includes(t), text, { timeout: ms });
  await page.goto(`http://127.0.0.1:${PORT}/admin/`);
  // حالت dev: صفحهٔ ورود اصلاً نمی‌آید
  await page.waitForSelector('#app:not(.hidden)');
  ok('حالت dev: بدون ورود (گیت پنهان، برنامه باز)', (await page.isHidden('#gate')) && (await page.isVisible('#app')));
  await page.waitForFunction(() => !document.getElementById('local-badge').hidden);
  ok('نشان «ذخیرهٔ محلی فعال است» دیده می‌شود (بدون هیچ توکن GitHub)', (await page.textContent('#local-badge')).includes('ذخیرهٔ محلی فعال است') && (await page.textContent('#gh-status [data-text]')).includes('وصل نیست'));

  const para = 'این یک جملهٔ آزمایشی برای بررسی طول متن مقاله است و باید به اندازهٔ کافی واژه داشته باشد تا قواعد سئو آن را بپذیرند. ';
  const goodBody = `## بخش اول\n\n${(para.repeat(5) + '\n\n').repeat(5)}یک [پیوند داخلی](/projects/) هم دارد.\n\n## بخش دوم\n\n${(para.repeat(5) + '\n\n').repeat(4)}`;
  await page.click('#panel-home [data-go="article"]');
  ok('دکمهٔ «ذخیره در پروژه» در مقاله دیده می‌شود', await page.isVisible('#a-save-local'));
  await page.fill('#a-title', 'مقالهٔ آزمایشی ذخیرهٔ مستقیم برای تست خودکار');
  await page.fill('#a-slug', 'zz-test-local-article');
  await page.fill('#a-desc', 'این توضیح آزمایشی برای تست استودیو است و طول آن در بازهٔ پیشنهادی توضیح متا قرار می‌گیرد.');
  await page.fill('#a-tags', 'آزمون، ذخیره');
  await page.fill('#a-body', '## کوتاه');
  await page.waitForTimeout(300);
  await page.click('#a-save-local');
  await wait('خطاها را رفع کنید');
  ok('مقالهٔ دارای خطای سئو ذخیره نمی‌شود', !exists('src/content/articles/zz-test-local-article'));
  await page.fill('#a-body', goodBody);
  await page.fill('#a-image-alt', 'تصویر آزمایشی');
  await page.setInputFiles('#a-image', { name: 'My Pic.png', mimeType: 'image/png', buffer: png });
  await page.waitForFunction(() => document.getElementById('a-body').value.includes('/articles/__SLUG__/my-pic.png'));
  await page.waitForTimeout(300);
  let navs = 0;
  page.on('framenavigated', () => navs++);
  await page.click('#a-save-local');
  await wait('در پروژه ذخیره شد');
  const art = readFileSync(join(ROOT, 'src/content/articles/zz-test-local-article/index.md'), 'utf8');
  ok('مقاله در src/content/articles/<slug>/index.md با front matter درست نوشته شد', art.startsWith('---') && art.includes('zz-test-local-article') && art.includes('مقالهٔ آزمایشی ذخیرهٔ مستقیم') && art.includes('## بخش اول'));
  ok('تصویر مقاله کنار index.md و دقیق ذخیره شد', exists('src/content/articles/zz-test-local-article/my-pic.png') && readFileSync(join(ROOT, 'src/content/articles/zz-test-local-article/my-pic.png')).equals(png));
  ok('پیام راهنمای Commit و Push و فهرست فایل‌ها نمایش داده می‌شود', (await page.textContent('#log')).includes('Commit to main') && (await page.textContent('#log')).includes('src/content/articles/zz-test-local-article/index.md'));

  await page.waitForTimeout(3500);
  ok('پس از ذخیره، Astro صفحهٔ ادمین را بازخوانی نمی‌کند (ورود و پیام می‌مانند)', navs === 0 && (await page.isVisible('#app')) && (await page.textContent('#log')).includes('در پروژه ذخیره شد'), `navs=${navs}`);
  const rects = [];
  for (let i = 0; i < 4; i++) {
    rects.push(await page.evaluate(() => { const r = document.querySelector('[data-go="home"]').getBoundingClientRect(); return `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}x${Math.round(r.height)}|scrollY=${Math.round(scrollY)}`; }));
    await page.waitForTimeout(250);
  }
  ok('دکمهٔ «خانه» پس از ذخیره ثابت است (بدون لرزش چیدمان)', new Set(rects).size === 1, rects.join(' ; '));
  await page.evaluate(() => document.querySelector('[data-go="home"]').click());
  await page.waitForFunction(() => document.getElementById('repo-articles').textContent.includes('zz-test-local-article'));
  ok('فهرست مقاله‌های پروژه از دیسک خوانده می‌شود (نه GitHub)', true);
  await page.click('#repo-articles [data-open-article="zz-test-local-article"]');
  await page.waitForFunction(() => document.getElementById('a-slug').value === 'zz-test-local-article');
  ok('باز کردن مقالهٔ موجود از دیسک: فرم پر می‌شود', (await page.inputValue('#a-body')).includes('## بخش اول') && (await page.inputValue('#a-title')).includes('ذخیرهٔ مستقیم'));

  // پروژه
  await page.click('[data-go="home"]');
  await page.click('#panel-home [data-go="project"]');
  ok('دکمهٔ «ذخیره در پروژه» در پروژه دیده می‌شود', await page.isVisible('#p-save-local'));
  await page.setInputFiles('#p-folder', join(ROOT, 'tests/fixtures/upload-game'));
  await page.waitForSelector('#p-issues li');
  await page.fill('#p-slug', 'zz-test-local-game');
  await page.fill('#p-title', 'بازی ذخیرهٔ مستقیم');
  await page.fill('#p-summary', 'یک بازی آزمایشی که مستقیم در پوشهٔ پروژه ذخیره می‌شود.');
  await page.fill('#p-tags', 'آزمون');
  await page.click('#p-save-local');
  await wait('در پروژه ذخیره شد');
  const srcIdx = readFileSync(join(ROOT, 'tests/fixtures/upload-game/index.html'));
  ok('فایل‌های بازی بایت‌به‌بایت در src/content/projects/<slug>/play/ نوشته شد', readFileSync(join(ROOT, 'src/content/projects/zz-test-local-game/play/index.html')).equals(srcIdx) && exists('src/content/projects/zz-test-local-game/play/game.js') && exists('src/content/projects/zz-test-local-game/play/style.css'));
  ok('project.yaml کنار پوشهٔ play نوشته شد (نوع local)', readFileSync(join(ROOT, 'src/content/projects/zz-test-local-game/project.yaml'), 'utf8').includes('type: local'));

  // مسیر یادگیری
  await page.click('[data-go="home"]');
  await page.click('#panel-home [data-go="roadmap"]');
  ok('دکمهٔ «ذخیره در پروژه» در مسیر یادگیری دیده می‌شود', await page.isVisible('#r-save-local'));
  const realErrors = errors.filter((m) => !m.includes('بازخوانی خودکار رد شد')); // این خطای عمدی همان مکانیزم رد بازخوانی Vite است
  ok('بدون خطای جاوااسکریپت واقعی در صفحه', realErrors.length === 0, realErrors.join(' | '));
} catch (e) {
  ok('اجرای تست بدون استثنا', false, String(e?.message ?? e).split('\n').slice(0, 8).join(' ¦ ') + ' @ ' + String(e?.stack ?? '').split('\n').filter((l) => l.includes('local.mjs')).slice(0, 2).join(' | '));
} finally {
  await browser?.close();
  stopDev();
  try {
    unlinkSync(join(ROOT, 'src/content/articles/zz-test-link'));
  } catch {}
  rmTest();
  if (outside) rmSync(outside, { recursive: true, force: true });
  execSync('node scripts/admin-auth.mjs', { cwd: ROOT, stdio: 'pipe', env: { ...process.env, ADMIN_PHONE: '', ADMIN_PASSWORD: '' } });
}
process.exit(R.done() ? 1 : 0);
