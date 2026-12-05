// تست محتوای عمومی (با داده‌های آزمایشی موقت) و جریان‌های ادمین با سرور جعلی GitHub
//   npm run test:admin
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import { cpSync, rmSync, readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { deflateRawSync } from 'node:zlib';
import { serve, reporter } from '../helpers/lib.mjs';
import { fakeGithub } from '../helpers/fake-github.mjs';

const ROOT = process.cwd();
const R = reporter();
const { ok } = R;
const PHONE = '۰۹۱۲۰۰۰۰۰۰۰'; // با ارقام فارسی هم باید کار کند
const PASS = 'correct horse battery staple test 2026';
const PREFIXES = ['src/content/projects', 'src/content/articles'];

const rmTest = () => {
  for (const d of PREFIXES) {
    const p = join(ROOT, d);
    if (!existsSync(p)) continue;
    for (const f of readdirSync(p)) if (f.startsWith('zz-test')) rmSync(join(p, f), { recursive: true, force: true });
  }
};
const installFixtures = () => {
  const fx = join(ROOT, 'tests/fixtures');
  for (const f of readdirSync(join(fx, 'projects'))) cpSync(join(fx, 'projects', f), join(ROOT, 'src/content/projects', f), { recursive: true });
  for (const f of readdirSync(join(fx, 'articles'))) cpSync(join(fx, 'articles', f), join(ROOT, 'src/content/articles', f), { recursive: true });
};
const build = (outDir) =>
  execSync('node scripts/admin-auth.mjs && npx astro build', { cwd: ROOT, stdio: 'pipe', env: { ...process.env, PBH_OUT: outDir, ADMIN_PHONE: '09120000000', ADMIN_PASSWORD: PASS } });

const outs = ['dist-test', 'dist-test2'];
const cleanup = () => {
  rmTest();
  for (const o of outs) rmSync(join(ROOT, o), { recursive: true, force: true });
  execSync('node scripts/admin-auth.mjs', { cwd: ROOT, stdio: 'pipe', env: { ...process.env, ADMIN_PHONE: '', ADMIN_PASSWORD: '' } });
};

// zip با deflate (برای آزمودن خواندن zip در ادمین) و خواندن zip خروجی
function makeDeflateZip(entries) {
  const parts = [];
  const central = [];
  let off = 0;
  const crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  for (const [name, data] of entries) {
    const nb = Buffer.from(name);
    const cd = deflateRawSync(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc(data), 14); lh.writeUInt32LE(cd.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nb.length, 26);
    parts.push(lh, nb, cd);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc(data), 16); ch.writeUInt32LE(cd.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    central.push(ch, nb);
    off += 30 + nb.length + cd.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cdBuf.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cdBuf, end]);
}
function listStoreZip(buf) {
  const names = [];
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < n; i++) {
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    names.push(buf.subarray(p + 46, p + 46 + nl).toString('utf8'));
    p += 46 + nl + el + cl;
  }
  return names;
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const para = 'این یک جملهٔ آزمایشی برای بررسی طول متن مقاله است و باید به اندازهٔ کافی واژه داشته باشد تا قواعد سئو آن را بپذیرند. ';
const goodBody = `## بخش اول\n\n${(para.repeat(5) + '\n\n').repeat(5)}یک [پیوند داخلی](/projects/) هم دارد.\n\n## بخش دوم\n\n${(para.repeat(5) + '\n\n').repeat(4)}`;
const wait = (page, text, ms = 15000) => page.waitForFunction((t) => document.getElementById('log')?.textContent?.includes(t), text, { timeout: ms });

let server, fake, browser;
try {
  rmTest();
  installFixtures();
  console.log('ساخت سایت با داده‌های آزمایشی…');
  build('dist-test');
  server = await serve(join(ROOT, 'dist-test'));
  browser = await chromium.launch();

  // ─────────── الف) محتوای عمومی ───────────
  const dist = (p) => join(ROOT, 'dist-test', p);
  const html = (p) => readFileSync(dist(p), 'utf8');
  ok('صفحهٔ پروژه‌ها ساخته می‌شود و دو پروژه را نشان می‌دهد (پنهان نه)', existsSync(dist('projects/zz-test-game/index.html')) && existsSync(dist('projects/zz-test-tool/index.html')) && !existsSync(dist('projects/zz-test-hidden/index.html')) && (html('projects/index.html').match(/\/projects\/zz-test-/g) || []).length >= 2 && !html('projects/index.html').includes('zz-test-hidden'));
  ok('با وجود محتوا، پروژه‌ها/مقاله‌ها/ابزارها «live» می‌شوند (بدون noindex و بدون برچسب به‌زودی)', ['projects', 'articles', 'tools'].every((s) => !/noindex/.test(html(`${s}/index.html`)) && !html(`${s}/index.html`).includes('این بخش هنوز منتشر نشده است')));
  ok('منو بدون برچسب «به‌زودی» و بدون بخش خالی (تحلیل بازار، مالی)؛ پروژه/مقاله/ابزار و کتابخانهٔ هوش مصنوعی (دو آیتم اولیه) در منو هستند', (() => { const h = html('index.html'); const nav = h.slice(h.indexOf('<nav'), h.indexOf('</nav>')); return !nav.includes('به‌زودی') && !nav.includes('تحلیل بازار') && !nav.includes('مالی') && ['پروژه‌ها', 'مقاله‌ها', 'ابزارها', 'کتابخانهٔ هوش مصنوعی'].every((t) => nav.includes(t)); })());
  ok('ابزارها فقط پروژه‌های kind=tool را نشان می‌دهد', html('tools/index.html').includes('zz-test-tool') && !html('tools/index.html').includes('zz-test-game'));
  ok('صفحه‌های دسته (kind) ساخته می‌شوند', existsSync(dist('projects/kind/game/index.html')) && existsSync(dist('projects/kind/tool/index.html')));
  ok('پیش‌نویس منتشر نمی‌شود (صفحه، RSS، sitemap)', !existsSync(dist('articles/zz-test-draft/index.html')) && !html('rss.xml').includes('پیش‌نویس آزمایشی') && !readFileSync(dist('sitemap-0.xml'), 'utf8').includes('zz-test-draft'));
  ok('RSS مقالهٔ منتشرشده را دارد', html('rss.xml').includes('مقالهٔ آزمایشی برای بررسی ساخت صفحه'));
  ok('ارتباط دوطرفه: مقاله→پروژه و پروژه→مقاله', html('articles/zz-test-article/index.html').includes('/projects/zz-test-game/') && html('projects/zz-test-game/index.html').includes('/articles/zz-test-article/'));
  {
    const art = html('articles/zz-test-article/index.html');
    const boxes = [...art.matchAll(/<div class="callout callout-(\w+)"[^>]*data-callout="(\w+)"[^>]*role="note"/g)].map((m) => m[1]);
    ok('مقاله: جعبه‌های خلاصه/نکته/هشدار ساخته می‌شوند (div با role=note، بدون «:::» خام)', boxes.join() === 'summary,info,warning' && !art.includes(':::') && art.includes('>عنوان دلخواه<') && art.indexOf('callout-summary') < art.indexOf('<h2'));
    ok('CSS جعبه‌ها در صفحه هست (درون‌خط) و از توکن‌های برند می‌آید', art.includes('.callout') && art.includes('--pbh-callout-summary-bg') && art.includes('--pbh-callout-warning-fg'));
  }
  {
    const llms = readFileSync(dist('llms.txt'), 'utf8');
    const full = readFileSync(dist('llms-full.txt'), 'utf8');
    ok('llms.txt: مقالهٔ منتشرشده و پروژه با آدرس مطلق و تاریخ؛ پیش‌نویس نه', llms.includes('](https://ashimweb.ir/articles/zz-test-article/)') && llms.includes('](https://ashimweb.ir/projects/zz-test-game/)') && llms.includes('(2026-10-23)') && !llms.includes('zz-test-draft') && llms.includes('rss.xml'));
    ok('llms-full: متن کامل مقاله با جعبه‌ها به‌صورت نقل‌قول، بدون «:::»، تیترها پایین‌تر، پیوند مطلق', full.includes('> **خلاصه**') && full.includes('> **عنوان دلخواه**') && !full.slice(0, full.indexOf('## کتابخانهٔ هوش مصنوعی')).includes(':::') && full.includes('\n#### بخش اول\n') && full.includes('](https://ashimweb.ir/projects/)') && !full.includes('zz-test-draft'));
    const li = JSON.parse(readFileSync(dist('llms-articles.json'), 'utf8'));
    ok('llms-articles.json: مقالهٔ منتشرشده و پروژه با توضیح یک‌خطی؛ پیش‌نویس، متن کامل و زمان build نه', li.articles.some((a) => a.slug === 'zz-test-article' && a.description && !a.description.includes('\n')) && li.projects.some((p) => p.slug === 'zz-test-game') && !JSON.stringify(li).includes('zz-test-draft') && !JSON.stringify(li).includes('## بخش اول'));
    ok('llms-full: پرسش‌وپاسخ مقاله و مشخصات پروژه (اجرای مستقیم) آمده', full.includes('این مقاله دربارهٔ چیست؟') && full.includes('https://ashimweb.ir/play/zz-test-game/'));
    const sm2 = readdirSync(dist('')).filter((f) => /^sitemap-\d+\.xml$/.test(f)).map((f) => readFileSync(dist(f), 'utf8')).join('');
    const lm = (path) => sm2.match(new RegExp(`<loc>https://ashimweb\\.ir${path}</loc><lastmod>([^<]+)</lastmod>`))?.[1];
    ok('sitemap: lastmod واقعی از تاریخ محتوا برای مقاله، پروژه، فهرست‌ها و خانه؛ صفحهٔ بی‌تاریخ بدون lastmod', lm('/articles/zz-test-article/')?.startsWith('2026-10-23') && !!lm('/projects/zz-test-game/') && !!lm('/articles/') && !!lm('/') && !/<loc>https:\/\/ashimweb\.ir\/about\/<\/loc><lastmod>/.test(sm2));
    ok('sitemap: پیش‌نویس و ادمین نیستند', !sm2.includes('zz-test-draft') && !sm2.includes('/admin/'));
    const ld = html('articles/zz-test-article/index.html');
    const blocks = [...ld.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => { const d = JSON.parse(m[1]); return Array.isArray(d) ? d : (d['@graph'] ?? [d]); });
    const art = blocks.find((b) => b['@type'] === 'Article');
    const faq = blocks.find((b) => b['@type'] === 'FAQPage');
    ok('JSON-LD مقاله: abstract از جعبهٔ خلاصه، speakable، wordCount، dateModified', art?.abstract?.startsWith('خلاصهٔ آزمایشی') && art?.speakable?.cssSelector?.includes('[data-callout="summary"]') && art?.wordCount > 20 && !!art?.dateModified);
    ok('JSON-LD مقاله: FAQPage فقط از پرسش‌وپاسخ‌های داخل متن', faq?.mainEntity?.length === 2 && faq.mainEntity[0].name === 'این مقاله دربارهٔ چیست؟' && faq.mainEntity[1].acceptedAnswer.text.includes('تست خودکار'));
    const draftLd = existsSync(dist('articles/zz-test-draft/index.html'));
    ok('مقالهٔ بدون پرسش‌وپاسخ و بدون خلاصه: بدون FAQPage و abstract', !draftLd || !html('articles/zz-test-draft/index.html').includes('FAQPage'));
  }
  ok('JSON-LD مقاله و پروژه', html('articles/zz-test-article/index.html').includes('"@type":"Article"') && html('projects/zz-test-game/index.html').includes('"@type":"CreativeWork"'));
  const sm = readFileSync(dist('sitemap-0.xml'), 'utf8');
  ok('sitemap صفحه‌های تازه را دارد و ادمین را ندارد', sm.includes('/projects/zz-test-game/') && sm.includes('/articles/zz-test-article/') && !sm.includes('/admin/'));
  ok('ادمین noindex است و robots آن را Disallow می‌کند', /noindex/.test(html('admin/index.html')) && /Disallow: \/admin\//.test(readFileSync(dist('robots.txt'), 'utf8')));
  ok('هیچ iframe در HTML اولیهٔ صفحهٔ پروژه نیست (فقط با کلیک ساخته می‌شود)', !/<iframe/.test(html('projects/zz-test-game/index.html')) && !/<iframe/.test(html('projects/zz-test-tool/index.html')));

  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const extReq = [];
    await page.route('**://example.org/**', (r) => { extReq.push(r.request().url()); r.fulfill({ status: 200, contentType: 'text/html', body: '<p>ext</p>' }); });
    await page.goto(server.origin + '/projects/zz-test-tool/');
    ok('قبل از «اجرا» هیچ درخواستی به سایت بیرونی نمی‌رود', extReq.length === 0);
    await page.click('[data-run]');
    await page.waitForSelector('pbh-embed iframe');
    const sbx = await page.getAttribute('pbh-embed iframe', 'sandbox');
    ok('پروژهٔ بیرونی: sandbox سخت‌گیر (بدون allow-same-origin)', sbx.includes('allow-scripts') && !sbx.includes('allow-same-origin'), sbx);
    await page.goto(server.origin + '/projects/zz-test-game/');
    await page.click('[data-run]');
    await page.waitForSelector('pbh-embed iframe');
    const sbx2 = await page.getAttribute('pbh-embed iframe', 'sandbox');
    let frame;
    for (let i = 0; i < 50 && !frame; i++) {
      frame = page.frames().find((f) => f.url().endsWith('/play/zz-test-game/index.html'));
      if (!frame) await page.waitForTimeout(100);
    }
    await frame?.waitForSelector('#ok');
    ok('پروژهٔ محلی: sandbox با allow-same-origin و فایل اجرا می‌شود', sbx2.includes('allow-same-origin') && !!frame, sbx2);
    await ctx.close();
  }

  // ─────────── ب) ادمین ───────────
  fake = await fakeGithub();
  const ctx = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], acceptDownloads: true });
  const page = await ctx.newPage();
  const consoleErrors = [];
  const missing = [];
  // خطاهای شبکهٔ عمدی (۴۰۱/۴۰۳/۴۰۴/۴۲۲ از سرور جعلی) در کنسول مرورگر ثبت می‌شوند؛ فقط منابع هم‌مبدأ شکسته را خطا می‌دانیم.
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && consoleErrors.push(m.text()));
  page.on('response', (r) => r.status() >= 400 && r.url().startsWith(server.origin) && missing.push(`${r.status()} ${r.url()}`));
  page.on('pageerror', (e) => consoleErrors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await ctx.route('https://api.github.com/**', (r) => r.abort());
  const login = async (phone = PHONE, pass = PASS) => {
    await page.fill('#login-phone', phone);
    await page.fill('#login-pass', pass);
    // بار اول (اتصال ذخیره نشده) نام مخزن و توکن هم لازم است
    if (await page.isVisible('#gate-conn')) {
      await page.fill('#login-repo', `${fake.owner}/${fake.repo}`);
      await page.fill('#login-token', fake.token);
    }
    await page.click('#login-btn');
  };
  const goAdmin = () => page.goto(server.origin + '/admin/#dev');

  await goAdmin();
  await login('09120000000', 'wrong-password-value');
  await page.waitForSelector('#login-error:not(.hidden)');
  ok('رمز اشتباه: خطا و ماندن در صفحهٔ ورود', await page.isVisible('#gate') && !(await page.isVisible('#app')));
  await page.fill('#login-phone', '');
  await login();
  await page.waitForSelector('#app:not(.hidden)');
  ok('ورود درست (حتی با ارقام فارسی شماره)', await page.isVisible('#app'));
  ok('در سایت منتشرشده/سرور استاتیک «ذخیرهٔ محلی» خاموش است: نشان و دکمه‌ها پنهان‌اند و هیچ درخواست /__pbh فرستاده نمی‌شود', (await page.isHidden('#local-badge')) && (await page.locator('[data-local-only]:visible').count()) === 0);

  // ───── داشبورد: ورود تازه، نوار کناری، Agent قفل، کلید AI، فرم کتابخانه ─────
  ok('ورود بار اول: مخزن و توکن همان‌جا گرفته شد و اتصال ساخته شد (وضعیت: مالک/مخزن)', (await page.textContent('#gh-status')).includes(`${fake.owner}/${fake.repo}`));
  ok('نوار کناری: همهٔ بخش‌ها هست', (await page.locator('#side-nav [data-go]').count()) === 7);
  await page.click('#side-nav [data-go="agent"]');
  ok('تب Agent: شمارندهٔ «X از ۳ مقالهٔ منتشرشدهٔ خودتان» دیده می‌شود و بدنهٔ Agent هنوز قفل (پنهان) است', /[۰-۳] از ۳ مقالهٔ منتشرشدهٔ خودتان/.test(await page.textContent('#agent-progress-text')) && (await page.isHidden('#agent-body')));
  ok('تب Agent: دکمهٔ نوار کناری فعال علامت‌گذاری شد', (await page.getAttribute('#side-nav [data-go="agent"]', 'aria-current')) === 'page');
  ok('نوار کناری: تب Agent نشان قفل یا «باز» دارد', /۳|باز/.test(await page.textContent('#agent-lock-chip')));
  await page.click('#side-nav [data-go="settings"]');
  await page.fill('#ai-endpoint', 'http://evil.example.com/v1');
  await page.fill('#ai-model', 'test-model');
  await page.fill('#ai-key', 'sk-test-key-for-byok-1234');
  await page.click('#ai-save');
  await wait(page, 'https باشد');
  ok('کلید AI: آدرس http غیرمحلی رد می‌شود و کلیدی ذخیره نشد', !(await page.evaluate(() => !!localStorage.getItem('pbh.vault.ai'))));
  await page.fill('#ai-endpoint', 'https://api.example.com/v1');
  await page.click('#ai-save');
  await wait(page, 'ذخیره شد');
  const aiStored = await page.evaluate(() => localStorage.getItem('pbh.vault.ai'));
  ok('کلید AI: رمزشده ذخیره می‌شود (متن کلید در localStorage نیست) و فیلد خالی می‌شود', !!aiStored && !aiStored.includes('sk-test-key') && (await page.inputValue('#ai-key')) === '' && (await page.textContent('#ai-key-state')).includes('رمزشده'));
  await page.click('#ai-clear');
  ok('کلید AI: پاک کردن آن را کامل حذف می‌کند', !(await page.evaluate(() => !!localStorage.getItem('pbh.vault.ai'))));

  // تنظیمات و گاوصندوق
  await page.click('[data-go="settings"]');
  await page.fill('#gh-owner', fake.owner);
  await page.fill('#gh-repo', fake.repo);
  await page.fill('#gh-apibase', fake.url);
  await page.fill('#gh-token', fake.token);
  await page.click('#gh-save');
  await wait(page, 'ذخیره شد');
  await page.click('#gh-test');
  await wait(page, 'وصل شد');
  ok('آزمایش اتصال به GitHub (جعلی) موفق', true);
  const ls = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  ok('توکن به‌صورت متن ساده در localStorage نیست', !ls.includes(fake.token) && ls.includes('pbh.vault'));
  await page.reload();
  await goAdmin();
  await login();
  await page.waitForSelector('#app:not(.hidden)');
  await page.waitForFunction(() => document.querySelector('#gh-status [data-text]').textContent.includes('/'));
  ok('بعد از بارگذاری دوباره و ورود، توکن رمزشده باز می‌شود', (await page.textContent('#gh-status [data-text]')).includes(`${fake.owner}/${fake.repo}`));
  const plainDump = await page.evaluate(async () => { const d = []; for (const db of await indexedDB.databases()) d.push(db.name); return JSON.stringify(d) + JSON.stringify({ ...sessionStorage }); });
  ok('توکن در sessionStorage/IndexedDB نیست', !plainDump.includes(fake.token));

  // مقاله: XSS
  await page.click('#panel-home [data-go="article"]');
  await page.fill('#a-title', 'مقالهٔ آزمایشی استودیو برای تست خودکار انتشار');
  await page.fill('#a-slug', 'zz-test-studio-article');
  await page.fill('#a-desc', 'این توضیح آزمایشی برای تست استودیو است و طول آن در بازهٔ پیشنهادی توضیح متا قرار می‌گیرد.');
  await page.fill('#a-tags', 'آزمون، استودیو');
  await page.evaluate(() => { window.__xss = 0; });
  await page.fill('#a-body', '## تیتر\n\n<script>window.__xss=1</script>\n\n<img src=x onerror="window.__xss=2">\n\n[بد](javascript:window.__xss=3)\n\n![x](data:text/html,hi)\n\n<iframe src="javascript:window.__xss=4"></iframe>');
  await page.waitForTimeout(400);
  const xss = await page.evaluate(() => ({
    flag: window.__xss,
    scripts: document.querySelectorAll('#a-preview script, #a-preview iframe').length,
    onerr: document.querySelectorAll('#a-preview [onerror], #a-preview [onclick]').length,
    js: [...document.querySelectorAll('#a-preview a, #a-preview img')].filter((e) => /^(javascript|data):/i.test(e.getAttribute('href') || e.getAttribute('src') || '')).length,
    text: document.getElementById('a-preview').textContent,
  }));
  ok('XSS در پیش‌نمایش: اسکریپت اجرا نمی‌شود و تگ/ویژگی خطرناک نیست', xss.flag === 0 && xss.scripts === 0 && xss.onerr === 0 && xss.js === 0 && xss.text.includes('<script>'), JSON.stringify({ flag: xss.flag, scripts: xss.scripts, onerr: xss.onerr, js: xss.js }));
  ok('قواعد سئو برای متن کوتاه/خطادار خطا می‌دهد و انتشار را رد می‌کند', (await page.locator('#a-rules li[data-level="error"]').count()) > 0 && (await (async () => { const before = fake.state.head; await page.click('#a-publish'); await wait(page, 'انتشار ممکن نیست'); return fake.state.head === before; })()));

  // مقالهٔ معتبر + تصویر
  await page.fill('#a-body', goodBody);
  await page.fill('#a-image-alt', 'تصویر آزمایشی');
  await page.setInputFiles('#a-image', { name: 'My Pic.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForFunction(() => document.getElementById('a-body').value.includes('/articles/__SLUG__/my-pic.png'));
  await page.waitForTimeout(300);
  ok('مقالهٔ معتبر: هیچ خطای قاعده‌ای نیست', (await page.locator('#a-rules li[data-level="error"]').count()) === 0, await page.locator('#a-rules li[data-level="error"]').allTextContents().then((a) => a.join(' | ')));
  ok('تصویر درون متن در پیش‌نمایش با blob دیده می‌شود', (await page.getAttribute('#a-preview img', 'src'))?.startsWith('blob:'));

  // ───── جعبه‌های راهنما (callout) در Studio ─────
  {
    const keep = await page.inputValue('#a-body');
    await page.evaluate(() => { window.__xss = 0; });
    await page.fill('#a-body', ':::summary\nخلاصهٔ **آزمایشی** با [پیوند](/about/).\n:::\n\n## تیتر\n\n:::info عنوان من\nنکته\n:::\n\n:::warning\nهشدار\n:::\n\n:::code\n```bash\nnpm i\n```\n:::');
    await page.waitForFunction(() => document.querySelector('#a-preview .callout-code'));
    ok('پیش‌نمایش: چهار جعبه با کلاس، عنوان پیش‌فرض/دلخواه و Markdown داخلشان', await page.evaluate(() => {
      const t = (c) => document.querySelector(`#a-preview .callout-${c} .callout-title`)?.textContent;
      return t('summary') === 'خلاصه' && t('info') === 'عنوان من' && t('warning') === 'هشدار' && t('code') === 'کد' && !!document.querySelector('#a-preview .callout-summary strong') && !!document.querySelector('#a-preview .callout-summary a[href="/about/"]') && !!document.querySelector('#a-preview .callout-code pre') && document.querySelectorAll('#a-preview [role="note"]').length === 4;
    }));
    ok('قواعد: خلاصه در ابتدا و بدون خطای جعبه (جملهٔ «خلاصه هست» یا هشدار طول)', await page.evaluate(() => { const r = document.getElementById('a-rules'); return !r.textContent.includes('جعبهٔ راهنما') && !r.textContent.includes('ندارید'); }));
    await page.fill('#a-body', '## تیتر\n\n:::info\nبسته نشده');
    await page.waitForFunction(() => document.getElementById('a-rules').textContent.includes('بسته نشده'));
    ok('قواعد: جعبهٔ بسته‌نشده خطا است', await page.evaluate(() => [...document.querySelectorAll('#a-rules li')].some((l) => l.dataset.level === 'error' && l.textContent.includes('جعبهٔ راهنما'))));
    await page.fill('#a-body', '## تیتر\n\nمتن بدون خلاصه.');
    await page.waitForFunction(() => document.getElementById('a-rules').textContent.includes('خلاصهٔ ابتدای مقاله'));
    ok('قواعد: نبودن خلاصه هشدار است (نه خطا)', await page.evaluate(() => [...document.querySelectorAll('#a-rules li')].some((l) => l.dataset.level === 'warn' && l.textContent.includes(':::summary'))));
    await page.fill('#a-body', ':::info x" onmouseover="window.__xss=9\nمتن\n:::');
    await page.waitForFunction(() => document.querySelector('#a-preview .callout-info'));
    ok('پیش‌نمایش: عنوان جعبه نمی‌تواند attribute تزریق کند', await page.evaluate(() => document.querySelectorAll('#a-preview [onmouseover]').length === 0 && window.__xss === 0));
    await page.fill('#a-body', 'متن آغازین.');
    await page.evaluate(() => { const t = document.getElementById('a-body'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); });
    await page.click('[data-md="callout-warning"]');
    const afterBtn = await page.inputValue('#a-body');
    ok('دکمهٔ نوار ابزار: جعبه با خط خالی قبل/بعد درج و متن انتخاب می‌شود', afterBtn === 'متن آغازین.\n\n:::warning\nمتن\n:::\n' && (await page.evaluate(() => { const t = document.getElementById('a-body'); return t.value.slice(t.selectionStart, t.selectionEnd); })) === 'متن');
    await page.fill('#a-body', keep);
    await page.waitForTimeout(300);
  }
  const copyBtn = page.click('#a-copy-ai');
  await copyBtn;
  await wait(page, 'پرامپت نوشتن کپی شد');
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  ok('Copy-for-AI: پرامپت با عنوان مقاله و قالب خروجی کپی می‌شود', clip.includes('مقالهٔ آزمایشی استودیو') && clip.includes('front matter') === false && clip.includes('title:'));
  {
    const keepBody = await page.inputValue('#a-body');
    const slugNow = await page.inputValue('#a-slug');
    const readClip = () => page.evaluate(() => navigator.clipboard.readText());
    // ───── لینک داخلی هوشمند: فهرست واقعی محتوا در پرامپت ─────
    const clipW = await readClip();
    ok('Copy-for-AI: فهرست واقعی محتوا (مقاله و پروژهٔ منتشرشده، نه پیش‌نویس) و قواعد جعبه/لینک/FAQ در پرامپت', clipW.includes('— /articles/zz-test-article/ —') && clipW.includes('— /ai-library/article-writing-prompt/ —') && clipW.includes('— /projects/zz-test-game/ —') && !clipW.includes('zz-test-draft') && clipW.includes('لینک داخلی بگذار') && clipW.includes(':::summary') && clipW.includes('## پرسش‌های متداول') && !clipW.includes(`/articles/${slugNow}/ —`));
    ok('Copy-for-AI: پیام Studio تعداد موردهای فهرست را می‌گوید', (await page.textContent('#log')).includes('مورد از محتوای سایت برای لینک داخلی'));
    // ───── پرامپت غنی‌سازی ─────
    await page.fill('#a-body', '## تیتر من\n\nمتن اصلی من که باید دست‌نخورده در پرامپت بیاید [پیوند](/about/).');
    await page.click('#a-copy-enrich');
    await wait(page, 'پرامپت غنی‌سازی متن کپی شد');
    const clipE = await readClip();
    ok('غنی‌سازی: متن فعلی بین نشانه‌ها و فهرست محتوا و قواعد در پرامپت', clipE.includes('<<<متن\n## تیتر من\n\nمتن اصلی من که باید دست‌نخورده در پرامپت بیاید [پیوند](/about/).\nمتن>>>') && clipE.includes('— /articles/zz-test-article/ —') && clipE.includes('معنا و ادعاهای متن را تغییر نده') && clipE.includes('عنوان فعلی:'));
    await page.fill('#a-body', '   ');
    await page.click('#a-copy-enrich');
    await wait(page, 'اول متن مقاله را');
    ok('غنی‌سازی با متن خالی: خطای راهنما و چیزی کپی نمی‌شود', (await readClip()) === clipE);
    // ───── وقتی فهرست در دسترس نیست ─────
    await page.route('**/llms-articles.json', (r) => r.abort());
    await page.fill('#a-body', 'متن');
    await page.click('#a-copy-ai');
    await wait(page, 'بدون لینک داخلی ساخته شد');
    const clipN = await readClip();
    ok('بدون فهرست: پرامپت می‌گوید لینک داخلی نساز و هیچ آدرسی ندارد', clipN.includes('فهرست محتوای سایت در دسترس نیست') && clipN.includes('هیچ لینک داخلی ننویس') && !clipN.includes('— /articles/'));
    await page.unroute('**/llms-articles.json');
    await page.click('#a-copy-ai'); // فهرست دوباره بارگذاری می‌شود
    await wait(page, 'مورد از محتوای سایت برای لینک داخلی');
    // ───── قواعد لینک داخلی ─────
    const rules = async (body, expect) => {
      await page.fill('#a-body', body);
      await page.waitForFunction((t) => document.getElementById('a-rules').textContent.includes(t), expect, { timeout: 8000 });
      return page.evaluate(() => [...document.querySelectorAll('#a-rules li')].map((l) => `${l.dataset.level}|${l.textContent}`).join('\n'));
    };
    const L4 = '[الف](/articles/zz-test-article/) و [ب](/projects/zz-test-game/) و [ج](/about/) و [د](/contact/)';
    ok('قواعد: ۴ پیوند داخلی معتبر → ok و بدون هشدار ناموجود/تکراری', await rules(`متن ${L4}.`, '۴ پیوند داخلی دارید').then((r) => r.includes('ok|') && !r.includes('internal') && !r.includes('منتشر نشده') && !r.includes('بیش از یک بار')));
    ok('قواعد: ۲ پیوند → هشدار «فقط ۲»؛ ۰ پیوند → هشدار «ندارید»', (await rules('متن [الف](/articles/zz-test-article/) و [ب](/about/).', 'فقط ۲ پیوند داخلی')).includes('warn|') && (await rules('متن ساده بدون لینک.', 'پیوند داخلی ندارید')).includes('warn|'));
    ok('قواعد: ۷ پیوند → هشدار «زیاد است»', (await rules('[a](/about/) [b](/contact/) [c](/articles/zz-test-article/) [d](/projects/zz-test-game/) [e](/network/) [f](/tools/) [g](/projects/)', '۷ پیوند داخلی زیاد است')).includes('warn|'));
    ok('قواعد: پیوند به مقالهٔ ناموجود و به خود همین مقاله هشدار می‌دهد (مسیر ساختگی)', await rules(`[a](/articles/nope-x/) [b](/articles/${slugNow}/) [c](/about/)`, 'منتشر نشده یا وجود ندارد').then((r) => r.includes('/articles/nope-x/') && r.includes('خود همین مقاله')));
    ok('قواعد: لینک به آیتم موجود کتابخانه (/ai-library/…) پذیرفته می‌شود و به آیتم ناموجود هشدار می‌دهد', (await rules('[a](/ai-library/article-writing-prompt/) [b](/about/) [c](/contact/)', '۳ پیوند داخلی دارید')).includes('ok|') && (await rules('[a](/ai-library/ghost-item/) [b](/about/) [c](/contact/)', 'منتشر نشده یا وجود ندارد')).includes('/ai-library/ghost-item/'));
    ok('قواعد: آدرس تکراری هشدار می‌دهد و تصویر (![](/…)) پیوند شمرده نمی‌شود', (await rules('[a](/about/) [b](/about/) [c](/contact/) ![alt](/CNAME)', 'بیش از یک بار')).includes('warn|') && (await rules('![alt](/CNAME) متن', 'پیوند داخلی ندارید')).includes('warn|'));
    await page.fill('#a-body', keepBody);
    await page.waitForTimeout(300);
  }
  await page.click('#a-publish');
  await wait(page, 'منتشر شد');
  const md = fake.fileText('src/content/articles/zz-test-studio-article/index.md');
  ok('انتشار مقاله: فایل md با front matter درست در commit', !!md && md.startsWith('---\ntitle: "مقالهٔ آزمایشی') && md.includes('draft: false') && md.includes('generatedBy: human') && md.includes('/articles/zz-test-studio-article/my-pic.png') && !md.includes('__SLUG__'));
  ok('تصویر مقاله کنار index.md (همان پوشهٔ مقاله) با محتوای دقیق commit می‌شود', fake.fileBuf('src/content/articles/zz-test-studio-article/my-pic.png')?.equals(PNG));
  ok('پیام commit و یک commit واحد برای چند فایل', [...fake.state.commits.values()].some((c) => c.message === 'studio: article zz-test-studio-article'));

  // تعارض هم‌زمان
  fake.state.injectConflict = 1;
  fake.state.patchAttempts = 0;
  await page.fill('#a-title', 'مقالهٔ آزمایشی استودیو برای تست خودکار انتشار دوباره');
  await page.click('#a-publish');
  await wait(page, 'منتشر شد');
  ok('تعارض (push هم‌زمان): تلاش دوباره و موفقیت', fake.state.patchAttempts === 2 && fake.fileText('src/content/articles/zz-test-studio-article/index.md').includes('انتشار دوباره'), `attempts=${fake.state.patchAttempts}`);

  // خطاها
  const errCase = async (forceStatus, expect, label) => {
    fake.state.forceStatus = forceStatus;
    const head = fake.state.head;
    await page.click('#a-publish');
    await wait(page, expect);
    fake.state.forceStatus = null;
    ok(`پیام خطای ${label} و بدون تغییر در مخزن`, fake.state.head === head);
  };
  await errCase({ status: 403, message: 'Resource not accessible by personal access token' }, 'دسترسی کافی نیست', '۴۰۳');
  await errCase({ status: 403, message: 'Protected branch update failed' }, 'محافظت‌شده', 'شاخهٔ محافظت‌شده');
  await errCase({ status: 403, message: 'API rate limit exceeded', headers: { 'x-ratelimit-remaining': '0' } }, 'سقف تعداد درخواست', 'rate limit');
  await errCase({ status: 404, message: 'Not Found' }, 'پیدا نشد', '۴۰۴');
  const goodToken = fake.state.token;
  fake.state.token = 'rotated-token';
  await page.click('#a-publish');
  await wait(page, 'توکن نامعتبر');
  fake.state.token = goodToken;
  ok('پیام خطای ۴۰۱ (توکن نامعتبر)', true);

  // zip
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#a-zip')]);
  const zpath = join(mkdtempSync(join(tmpdir(), 'pbh-')), 'a.zip');
  await dl.saveAs(zpath);
  const names = listStoreZip(readFileSync(zpath));
  ok('دانلود zip: فایل‌ها و راهنمای commit داخلش است', names.includes('src/content/articles/zz-test-studio-article/index.md') && names.includes('src/content/articles/zz-test-studio-article/my-pic.png') && names.includes('README-COMMIT.txt'), names.join(','));

  // پاسخ AI
  await page.click('#panel-article #a-paste-toggle');
  await page.fill('#a-paste', '```\n---\ntitle: "عنوان پیشنهادی هوش مصنوعی برای آزمون"\ndescription: "توضیح پیشنهادی هوش مصنوعی که برای آزمون نوشته شده و به اندازهٔ کافی بلند است."\ntags: ["هوش مصنوعی"]\n---\n\n## تیتر\n\nمتن پاسخ.\n```');
  await page.click('#a-paste-apply');
  ok('چسباندن پاسخ AI: عنوان/توضیح/برچسب/متن در فرم و برچسب agent', (await page.inputValue('#a-title')).includes('هوش مصنوعی') && (await page.inputValue('#a-body')).startsWith('## تیتر') && (await page.inputValue('#a-tags')).includes('هوش مصنوعی'));
  await page.fill('#a-slug', 'zz-test-ai-article');
  await page.fill('#a-body', goodBody);
  await page.click('#a-publish');
  await wait(page, 'منتشر شد');
  ok('مقالهٔ ساخته‌شده با AI با generatedBy: agent ثبت می‌شود', fake.fileText('src/content/articles/zz-test-ai-article/index.md')?.includes('generatedBy: agent'));

  // پیش‌نویس ماندگار
  await page.click('[data-go="home"]');
  await page.click('#panel-home [data-go="article"]');
  await page.fill('#a-title', 'پیش‌نویس ماندگار آزمایشی');
  await page.fill('#a-body', '## ماندگار\n\nمتن ماندگار.');
  await page.waitForTimeout(1200);
  await page.reload();
  await goAdmin();
  await login();
  await page.waitForSelector('#app:not(.hidden)');
  await page.waitForSelector('#drafts-list [data-draft]');
  ok('پیش‌نویس در IndexedDB می‌ماند و بعد از بارگذاری دوباره در فهرست است', (await page.textContent('#drafts-list')).includes('پیش‌نویس ماندگار آزمایشی'));
  await page.click('#drafts-list [data-draft]');
  await page.waitForFunction(() => document.getElementById('a-title').value === 'پیش‌نویس ماندگار آزمایشی');
  ok('باز کردن پیش‌نویس فیلدها را برمی‌گرداند', (await page.inputValue('#a-title')) === 'پیش‌نویس ماندگار آزمایشی' && (await page.inputValue('#a-body')).includes('متن ماندگار'));
  // باز کردن مقالهٔ موجود در مخزن
  await page.click('[data-go="home"]');
  await page.waitForSelector('#repo-articles [data-open-article="zz-test-studio-article"]');
  await page.click('#repo-articles [data-open-article="zz-test-studio-article"]');
  await page.waitForFunction(() => document.getElementById('a-slug').value === 'zz-test-studio-article');
  ok('ویرایش مقالهٔ موجود: خواندن از مخزن و پر شدن فرم', (await page.inputValue('#a-body')).includes('## بخش اول'));

  // پروژه: پوشه
  await page.click('[data-go="home"]');
  await page.click('#panel-home [data-go="project"]');
  await page.setInputFiles('#p-folder', join(ROOT, 'tests/fixtures/upload-game'));
  await page.waitForSelector('#p-issues li');
  const lv = await page.locator('#p-issues li').evaluateAll((ls) => ls.map((l) => l.dataset.level));
  ok('اعتبارسنجی پوشه: هشدار مسیر مطلق و وابستگی بیرونی، بدون خطا', lv.filter((x) => x === 'warn').length === 2 && !lv.includes('error'), lv.join());
  ok('slug از نام پوشه پیشنهاد می‌شود', (await page.inputValue('#p-slug')) === 'upload-game');
  await page.fill('#p-slug', 'zz-test-upload');
  await page.fill('#p-title', 'بازی بارگذاری‌شده');
  await page.fill('#p-summary', 'یک بازی آزمایشی که از پوشه بارگذاری شده است.');
  await page.fill('#p-tags', 'آزمون، بازی');
  await page.fill('#p-links', 'نمونه | https://example.org/demo');
  await page.click('#p-publish');
  await wait(page, 'منتشر شد');
  const srcIdx = readFileSync(join(ROOT, 'tests/fixtures/upload-game/index.html'));
  ok('فایل‌های پروژه دقیقاً بدون تغییر در پوشهٔ play/ کنار project.yaml', fake.fileBuf('src/content/projects/zz-test-upload/play/index.html')?.equals(srcIdx) && !!fake.fileBuf('src/content/projects/zz-test-upload/play/game.js') && !!fake.fileBuf('src/content/projects/zz-test-upload/play/style.css'));
  const y = fake.fileText('src/content/projects/zz-test-upload/project.yaml');
  ok('yaml پروژه: نوع local، پیوند، تاریخ', y.includes('type: local') && y.includes('label: "نمونه"') && y.includes('published: true') && /date: \d{4}-\d{2}-\d{2}/.test(y));

  // پروژه بدون index.html
  await page.setInputFiles('#p-folder', join(ROOT, 'tests/fixtures/upload-nobody'));
  await page.waitForFunction(() => document.querySelector('#p-issues li[data-level="error"]'));
  const headBefore = fake.state.head;
  await page.fill('#p-slug', 'zz-test-nobody');
  await page.fill('#p-title', 'بدون ایندکس');
  await page.fill('#p-summary', 'پروژه‌ای که index.html ندارد و باید رد شود.');
  await page.click('#p-publish');
  await wait(page, 'خطاها را رفع کنید');
  ok('پوشه بدون index.html رد می‌شود و چیزی commit نمی‌شود', fake.state.head === headBefore);

  // zip با deflate + زیرپوشهٔ بالا
  const tmp = mkdtempSync(join(tmpdir(), 'pbh-zip-'));
  const goodZip = join(tmp, 'mygame.zip');
  writeFileSync(goodZip, makeDeflateZip([['mygame/index.html', Buffer.from('<!doctype html><title>z</title><p>deflated</p>'.repeat(30))], ['mygame/app.js', Buffer.from('console.log(1)'.repeat(50))], ['__MACOSX/mygame/._index.html', Buffer.from('x')]]));
  await page.setInputFiles('#p-zip', goodZip);
  await page.waitForFunction(() => document.querySelector('#p-issues li[data-level="ok"]'));
  ok('zip با deflate خوانده می‌شود، پوشهٔ بالا و فایل‌های زائد حذف می‌شوند', (await page.textContent('#p-issues')).includes('2 فایل'));
  await page.fill('#p-slug', 'zz-test-zipgame');
  await page.fill('#p-title', 'بازی از zip');
  await page.fill('#p-summary', 'بازی‌ای که از فایل zip بارگذاری شد و فشرده بود.');
  await page.click('#p-publish');
  await wait(page, 'منتشر شد');
  ok('محتوای فایل‌های zip فشرده بعد از باز شدن دقیق commit می‌شود', fake.fileText('src/content/projects/zz-test-zipgame/play/app.js') === 'console.log(1)'.repeat(50) && !fake.files().has('src/content/projects/zz-test-zipgame/play/__MACOSX/mygame/._index.html'));

  // zip ناامن
  const evil = join(tmp, 'evil.zip');
  writeFileSync(evil, makeDeflateZip([['index.html', Buffer.from('x')], ['../evil.html', Buffer.from('x')]]));
  await page.setInputFiles('#p-zip', evil);
  await page.waitForFunction(() => document.querySelector('#p-issues li[data-level="error"]'));
  ok('zip با مسیر ناامن (../) خطا می‌دهد', (await page.textContent('#p-issues')).includes('مسیر ناامن'));

  // فرم کتابخانه (کامپیوتر/گوشی: همان فرم)
  await page.click('#side-nav [data-go="library"]');
  ok('کتابخانه: فرم دیده می‌شود و تاریخ امروز پر است', (await page.isVisible('#l-title')) && /^\d{4}-\d{2}-\d{2}$/.test(await page.inputValue('#l-date')));
  await page.fill('#l-title', 'My Test Prompt');
  await page.locator('#l-title').blur();
  ok('کتابخانه: slug از عنوان لاتین پیشنهاد می‌شود', (await page.inputValue('#l-slug')) === 'my-test-prompt');
  await page.fill('#l-slug', 'zz-test-lib-prompt');
  await page.fill('#l-summary', 'پرامپت آزمایشی برای تست فرم کتابخانه.');
  await page.fill('#l-tags', 'آزمون، پرامپت');
  const hard = '  تورفته با دو فاصله\n:::summary\nداخل متن\n:::\n```js\nx = 1\n```\n\tتب و ۱۲۳ 😀';
  await page.fill('#l-text', hard);
  await page.fill('#l-vars', 'موضوع\nمخاطب');
  await page.fill('#l-body', ':::summary\nخلاصهٔ توضیح آزمایشی.\n:::\n\nتوضیح بیشتر.');
  await page.waitForTimeout(250);
  ok('کتابخانه: فرم سالم «آمادهٔ انتشار» است', (await page.textContent('#l-state')).includes('آمادهٔ انتشار'));
  await page.fill('#l-text', 'کلید من ' + 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8' + ' را در متن گذاشتم.');
  await page.waitForTimeout(250);
  const rulesTxt = await page.textContent('#l-rules');
  ok('کتابخانه: رمز داخل متن خطا می‌دهد، فقط نوعش را می‌گوید و انتشار بسته است', rulesTxt.includes('توکن GitHub') && !rulesTxt.includes('a1B2c3D4') && (await page.textContent('#l-state')).includes('خطا'));
  await page.click('#l-publish');
  await wait(page, 'خطاها را رفع کنید');
  ok('کتابخانه: با خطا چیزی commit نمی‌شود', ![...fake.files().keys()].some((k) => k.includes('ai-library')));
  await page.fill('#l-text', hard);
  await page.waitForTimeout(250);
  await page.click('#l-publish');
  await wait(page, 'منتشر شد');
  const libFile = fake.fileText('src/content/ai-library/zz-test-lib-prompt/index.md');
  ok('کتابخانه: فقط index.md همین آیتم در GitHub commit شد', [...fake.files().keys()].filter((k) => k.includes('ai-library')).join() === 'src/content/ai-library/zz-test-lib-prompt/index.md');
  ok('کتابخانه: متن قابل کپی بایت‌به‌بایت در فایل است (بلوک `|2-`)', libFile.includes('text: |2-') && libFile.includes('\n    تورفته با دو فاصله\n') && libFile.includes('\n  :::summary\n') && libFile.includes('\n  \tتب و ۱۲۳ 😀'));
  await page.reload();
  await page.waitForSelector('#login-form');
  await login();
  await page.waitForSelector('#app:not(.hidden)');
  await page.click('#side-nav [data-go="library"]');
  await page.click('#l-draft');
  await wait(page, 'پیش‌نویس رمزنگاری‌شده');
  ok('کتابخانه: پیش‌نویس رمزنگاری‌شده ذخیره شد و متن آشکار در IndexedDB نیست', await page.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('pbh-admin', 1); q.onsuccess = () => r(q.result); });
    const all = await new Promise((r) => { const q = db.transaction('drafts').objectStore('drafts').getAll(); q.onsuccess = () => r(q.result); });
    const d = all.find((x) => x.kind === 'library');
    return !!d && typeof d.data.enc === 'string' && !JSON.stringify(d).includes('آزمایشی');
  }));


  // پروژه بیرونی بدون فایل
  await page.reload();
  await goAdmin();
  await login();
  await page.waitForSelector('#app:not(.hidden)');
  await page.click('#panel-home [data-go="project"]');
  await page.fill('#p-slug', 'zz-test-external');
  await page.fill('#p-title', 'سایت مستقل');
  await page.fill('#p-summary', 'یک پروژه که از آدرس سایت مستقل اجرا می‌شود.');
  await page.selectOption('#p-embed-type', 'external');
  await page.fill('#p-url', 'https://example.org/app');
  await page.selectOption('#p-kind', 'tool');
  await page.click('#p-publish');
  await wait(page, 'منتشر شد');
  const ye = fake.fileText('src/content/projects/zz-test-external/project.yaml');
  ok('پروژهٔ بیرونی: فقط yaml با url، بدون فایل play', ye.includes('type: external') && ye.includes('url: "https://example.org/app"') && ![...fake.files().keys()].some((k) => k.startsWith('src/content/projects/zz-test-external/play/')));
  await page.fill('#p-slug', 'Bad Slug');
  await page.click('#p-publish');
  await wait(page, 'خطاها را رفع کنید');
  ok('slug نامعتبر پروژه رد می‌شود', ![...fake.files().keys()].some((k) => k.includes('Bad Slug')));

  ok('بدون خطای کنسول و بدون منبع هم‌مبدأ شکسته در ادمین', consoleErrors.length === 0 && missing.length === 0, [...consoleErrors, ...missing].slice(0, 3).join(' | '));
  await ctx.close();

  // ─────────── ج) خروجی Studio واقعاً با schema سایت build می‌شود ───────────
  const PFX = ['src/content/projects/', 'src/content/articles/'];
  for (const [path] of fake.files()) {
    if (!PFX.some((p) => path.startsWith(p)) || path.includes('/example/')) continue;
    const dest = join(ROOT, path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, fake.fileBuf(path));
  }
  console.log('ساخت دوم با فایل‌های تولیدشدهٔ Studio…');
  build('dist-test2');
  const d2 = (p) => join(ROOT, 'dist-test2', p);
  ok('خروجی Studio با schema سایت build می‌شود (مقاله، تصویر، پروژه، فایل‌های اجرایی)', existsSync(d2('articles/zz-test-studio-article/index.html')) && existsSync(d2('articles/zz-test-studio-article/../../articles/zz-test-studio-article/my-pic.png')) && existsSync(d2('projects/zz-test-upload/index.html')) && existsSync(d2('projects/zz-test-external/index.html')) && existsSync(d2('play/zz-test-upload/game.js')) && readFileSync(d2('articles/zz-test-studio-article/index.html'), 'utf8').includes('/articles/zz-test-studio-article/my-pic.png'));
} catch (e) {
  console.error('خطای غیرمنتظره در تست:', e?.stdout?.toString?.() || e);
  ok('اجرای کامل تست‌ها بدون استثنا', false, String(e?.message ?? e).split('\n')[0].slice(0, 300) + ' @ ' + String(e?.stack ?? '').split('\n').filter((l) => l.includes('admin.mjs')).slice(0, 2).join(' | '));
} finally {
  await browser?.close();
  await server?.close();
  await fake?.close();
  cleanup();
}
process.exit(R.done() ? 1 : 0);
