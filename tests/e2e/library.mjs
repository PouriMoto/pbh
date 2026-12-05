// کتابخانهٔ هوش مصنوعی: ساخت صفحه‌ها، کپی دقیق متن، مدل، سئو/AEO، پیش‌نویس پنهان، و شکست‌های ساخت
//   npm run test:library
import { chromium } from 'playwright';
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { serve, reporter } from '../helpers/lib.mjs';
import { ROOT, rmTest, installFixtures, build, cleanup } from '../helpers/fixtures-lib.mjs';

const R = reporter();
const { ok } = R;
const OUT = 'dist-test-lib';
const OUT_BAD = 'dist-test-lib-bad';
const frontMatter = (p) => yaml.load(readFileSync(join(ROOT, p), 'utf8').replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---/)[1]);
const PROMPT = frontMatter('tests/fixtures/ai-library/zz-test-prompt/index.md');
const clean = (t) => t.replace(/^\s*\n/, '').replace(/\s+$/, '');
let server, browser;

try {
  rmTest();
  installFixtures({ library: true });
  build(OUT);
  const dist = (p) => join(ROOT, OUT, p);
  const html = (p) => readFileSync(dist(p), 'utf8');
  const read = (p) => readFileSync(dist(p), 'utf8');
  server = await serve(join(ROOT, OUT));
  const BASE = server.origin;

  // ───── ساخت و فایل‌ها ─────
  ok('صفحه‌های فهرست و سه آیتم فیکسچر + دو آیتم اولیه ساخته شد؛ پیش‌نویس نه', ['ai-library/index.html', 'ai-library/zz-test-prompt/index.html', 'ai-library/zz-test-skill/index.html', 'ai-library/zz-test-model/index.html', 'ai-library/article-writing-prompt/index.html'].every((p) => existsSync(dist(p))) && !existsSync(dist('ai-library/zz-test-hidden/index.html')));
  const all = ['llms.txt', 'llms-full.txt', 'llms-articles.json', 'sitemap-0.xml', 'ai-library/index.html', 'ai-library/zz-test-prompt/index.html'].map(read).join('\n');
  ok('آیتم پنهان (published: false) در هیچ خروجی نیست (صفحه، llms، فهرست، sitemap)', !all.includes('ZZ-HIDDEN-MARKER') && !all.includes('zz-test-hidden'));

  // ───── مرورگر: فهرست ─────
  browser = await chromium.launch();
  const ctx = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 1100, height: 900 } });
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
  page.on('response', (r) => r.url().startsWith(BASE) && r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
  await page.goto(`${BASE}/ai-library/`);
  const groups = await page.$$eval('main h2, h2', (hs) => hs.map((h) => h.textContent.trim()).filter((t) => ['مهارت‌ها', 'پرامپت‌ها', 'مدل‌ها'].includes(t)));
  ok('فهرست: سه بخش به ترتیب مهارت‌ها، پرامپت‌ها، مدل‌ها', groups.join('|') === 'مهارت‌ها|پرامپت‌ها|مدل‌ها', groups.join('|'));
  const counts = await page.evaluate(() => ['g-skill', 'g-prompt', 'g-model'].map((id) => document.querySelectorAll(`section[aria-labelledby="${id}"] > ul > li`).length).join(','));
  ok('فهرست: تعداد کارت‌ها (۱ مهارت، ۳ پرامپت، ۱ مدل)', counts === '1,3,1', counts);
  ok('فهرست: نشان «تولیدشده با کمک هوش مصنوعی» برای آیتم‌های agent و مدل با نوع و ارائه‌دهنده', (await page.textContent('body')).includes('تولیدشده با کمک هوش مصنوعی') && (await page.textContent('section[aria-labelledby="g-model"]')).includes('مدل زبانی · سازندهٔ آزمایشی'));
  const h1 = await page.$$eval('h1', (x) => x.length);
  ok('فهرست: دقیقاً یک h1', h1 === 1);

  // ───── مرورگر: صفحهٔ پرامپت و کپی دقیق ─────
  await page.goto(`${BASE}/ai-library/zz-test-prompt/`);
  const shown = await page.textContent('[data-copy-source]');
  ok('متن نمایش‌داده‌شده دقیقاً همان text فیکسچر است (نویسه‌های خاص، تورفتگی، «:::» و fence داخل متن)', shown === clean(PROMPT.text), `${shown.length} vs ${clean(PROMPT.text).length}`);
  ok('هیچ HTML/اسکریپتی از متن اجرا یا درج نمی‌شود (escape)', (await page.evaluate(() => window.__lib_xss)) === undefined && (await page.$$('[data-copy-source] script')).length === 0 && html('ai-library/zz-test-prompt/index.html').includes('&lt;script&gt;window.__lib_xss'));
  const btn = page.locator('[data-copy]');
  ok('دکمهٔ کپی با JS دیده می‌شود و نام قابل‌دسترس دارد', (await btn.isVisible()) && (await btn.textContent()).includes('کپی متن') && (await page.getAttribute('[data-copy-source]', 'tabindex')) === '0' && !!(await page.getAttribute('[data-copy-source]', 'aria-label')));
  await btn.click();
  await page.waitForFunction(() => document.querySelector('[data-copy-status]').textContent === 'کپی شد');
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  ok('کلیپ‌بورد دقیقاً برابر text فیکسچر است (بایت‌به‌بایت)', clip === clean(PROMPT.text));
  ok('پیام وضعیت برای صفحه‌خوان (aria-live) و برچسب دکمه «کپی شد»', (await page.textContent('[data-copy-label]')) === 'کپی شد' && (await page.getAttribute('[data-copy-status]', 'aria-live')) === 'polite');
  ok('جاهای خالی، نشان تولیدشده با AI و توضیح Markdown با جعبهٔ خلاصه دیده می‌شود', (await page.textContent('#vars')).includes('جاهای خالی') && (await page.$$eval('section[aria-labelledby="vars"] li', (l) => l.map((x) => x.textContent.trim()).join('|'))) === 'موضوع|مخاطب' && (await page.textContent('article')).includes('تولیدشده با کمک هوش مصنوعی') && (await page.$$('.callout-summary')).length === 1 && (await page.$$('article a[href="/about/"]')).length === 1);
  // بدون JS
  const noJs = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
  await noJs.goto(`${BASE}/ai-library/zz-test-prompt/`);
  ok('بدون JS: دکمه پنهان ولی متن کامل قابل انتخاب است', (await noJs.isHidden('[data-copy]')) && (await noJs.textContent('[data-copy-source]')) === clean(PROMPT.text));
  await noJs.context().close();

  // ───── مهارت و مدل ─────
  await page.goto(`${BASE}/ai-library/zz-test-skill/`);
  ok('مهارت: متن قابل کپی هست، نشان agent ندارد (human)', (await page.textContent('[data-copy-source]')).includes('مرحله‌ها:') && !(await page.textContent('article')).includes('تولیدشده با کمک هوش مصنوعی'));
  await page.goto(`${BASE}/ai-library/zz-test-model/`);
  const link = page.locator('a[href="https://huggingface.co/zz-test/model"]');
  const rel = (await link.getAttribute('rel')) ?? '';
  ok('مدل: لینک منبع اصلی با target=_blank و rel=noopener noreferrer nofollow', (await link.count()) === 1 && (await link.getAttribute('target')) === '_blank' && ['noopener', 'noreferrer', 'nofollow'].every((x) => rel.includes(x)));
  ok('مدل: مشخصات (نوع، ارائه‌دهنده، مجوز، اندازه) و جملهٔ «نگه نمی‌دارد»؛ بدون کادر کپی', await page.evaluate(() => { const t = document.querySelector('article').textContent; return ['مدل زبانی', 'سازندهٔ آزمایشی', 'apache-2.0', '۷ میلیارد پارامتر', 'نگه نمی‌دارد'].every((x) => t.includes(x)) && !document.querySelector('[data-copybox]'); }));

  // ───── JSON-LD ─────
  const ld = (p) => [...html(p).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => { const d = JSON.parse(m[1]); return Array.isArray(d) ? d : (d['@graph'] ?? [d]); });
  const cwP = ld('ai-library/zz-test-prompt/index.html').find((b) => b['@type'] === 'CreativeWork');
  const cwM = ld('ai-library/zz-test-model/index.html').find((b) => b['@type'] === 'CreativeWork');
  ok('JSON-LD پرامپت: CreativeWork با نوع منبع، تاریخ‌ها، وضعیت AI؛ بدون متن کامل پرامپت', cwP?.learningResourceType === 'پرامپت' && cwP.dateModified.startsWith('2026-10-22') && cwP.creativeWorkStatus?.includes('هوش مصنوعی') && !JSON.stringify(cwP).includes('console.log') && !cwP.citation);
  ok('JSON-LD مدل: فقط ارجاع citation به منبع اصلی (نه ادعای هویت/sameAs)', cwM?.citation === 'https://huggingface.co/zz-test/model' && !cwM.sameAs && cwM.learningResourceType === 'معرفی مدل');
  const il = ld('ai-library/index.html').find((b) => b['@type'] === 'ItemList');
  ok('JSON-LD فهرست: ItemList با ۵ آیتم و آدرس مطلق', il?.itemListElement?.length === 5 && il.itemListElement.every((e) => e.url.includes('/ai-library/')));

  // ───── سئو/AEO ─────
  const sm = read('sitemap-0.xml');
  const lm = (p) => sm.match(new RegExp(`<loc>[^<]*${p}</loc><lastmod>([^<]+)</lastmod>`))?.[1];
  ok('sitemap: lastmod آیتم‌ها از updated یا date؛ فهرست و خانه بیشینه', lm('/ai-library/zz-test-prompt/')?.startsWith('2026-10-22') && lm('/ai-library/zz-test-model/')?.startsWith('2026-10-19') && lm('/ai-library/')?.startsWith('2026-11-14') && !!lm('/'));
  const txt = read('llms.txt');
  ok('llms.txt: بخش کتابخانه با نوع، نشان AI و آدرس مطلق', txt.includes('## کتابخانهٔ هوش مصنوعی') && txt.includes('](https://ashimweb.ir/ai-library/zz-test-model/): مدل؛') && txt.includes('](https://ashimweb.ir/ai-library/zz-test-prompt/): پرامپت (تولیدشده با کمک هوش مصنوعی)؛'));
  const full = read('llms-full.txt');
  ok('llms-full: متن پرامپت درون fence با طول امن (fence داخلش هست) و مدل با لینک منبع و جملهٔ «نگه نمی‌دارد»', full.includes('````text\n' + clean(PROMPT.text) + '\n````') && full.includes('- منبع اصلی: https://huggingface.co/zz-test/model') && full.includes('- این سایت مدل را نگه نمی‌دارد؛ فقط معرفی است.') && full.includes('> **خلاصه**\n>\n> این یک مقالهٔ خلاصه برای آیتم آزمایشی است'));
  const li = JSON.parse(read('llms-articles.json'));
  ok('llms-articles.json: library با نوع و خلاصه (مدل‌ها هم)؛ بدون text کامل', li.library.length === 5 && li.library.some((l) => l.slug === 'zz-test-model' && l.kind === 'model') && !JSON.stringify(li).includes('console.log'));

  // ───── بدون خطای کنسول/منبع شکسته ─────
  ok('هیچ خطای کنسول یا منبع شکستهٔ هم‌مبدأ در صفحه‌های کتابخانه', problems.length === 0, problems.slice(0, 3).join(' | '));

  // ───── خطاهای ساخت (پیام فارسی) ─────
  const tryBuild = (name, slug, content, expect) => {
    const dir = join(ROOT, 'src/content/ai-library', slug);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.md'), content);
    let out = '';
    let failed = false;
    try {
      build(OUT_BAD);
    } catch (e) {
      failed = true;
      out = `${e.stdout ?? ''}${e.stderr ?? ''}`;
    }
    rmTest();
    installFixtures({ library: true });
    ok(name, failed && expect.every((x) => out.includes(x)), failed ? out.split('\n').filter((l) => expect.some((x) => l.includes(x))).slice(0, 2).join(' | ') : 'build موفق شد!');
  };
  const head = (extra) => `---\ntitle: "آیتم خراب آزمایشی"\nsummary: "یک آیتم خراب برای آزمودن پیام خطا در ساخت سایت."\ndate: 2026-11-01\n${extra}\n---\n\nمتن.\n`;
  tryBuild('build: پرامپت بدون text شکست می‌خورد و پیام فارسی می‌دهد', 'zz-test-bad-a', head('kind: prompt'), ['zz-test-bad-a', 'فیلد text']);
  tryBuild('build: مدل بدون model.url شکست می‌خورد', 'zz-test-bad-b', head('kind: model'), ['zz-test-bad-b', 'model.url']);
  tryBuild('build: kind نامعتبر شکست می‌خورد', 'zz-test-bad-c', head('kind: widget\ntext: "یک متن به‌اندازهٔ کافی بلند برای آزمون که سی نویسه را رد کند."'), ['zz-test-bad-c', 'kind']);
  tryBuild('build: مدل با آدرس نامعتبر یا فیلد model روی پرامپت شکست می‌خورد', 'zz-test-bad-d', head('kind: prompt\ntext: "یک متن به‌اندازهٔ کافی بلند برای آزمون که سی نویسه را رد کند."\nmodel:\n  url: "https://example.org/x"'), ['zz-test-bad-d', 'فقط برای kind: model']);
} catch (e) {
  ok('اجرای تست بدون استثنا', false, String(e?.message ?? e).split('\n')[0] + ' @ ' + String(e?.stack ?? '').split('\n').filter((l) => l.includes('library.mjs')).slice(0, 2).join(' | '));
} finally {
  await browser?.close();
  await server?.close();
  cleanup([OUT, OUT_BAD]);
}
process.exit(R.done() ? 1 : 0);

