// تست‌های مرورگر واقعی روی خروجی dist (پیش از اجرا: npm run build)
//   npm run test
// نیازمند Chromium برای Playwright (`npx playwright install chromium` اگر نصب نیست).
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';

const DIST = resolve('dist');
if (!existsSync(DIST)) {
  console.error('پوشهٔ dist نیست؛ اول npm run build بزنید.');
  process.exit(2);
}
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json', '.xml': 'application/xml', '.txt': 'text/plain', '.ico': 'image/x-icon' };

const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let f = join(DIST, p);
  if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
  if (!existsSync(f)) {
    res.writeHead(404, { 'content-type': MIME['.html'] });
    return res.end(readFileSync(join(DIST, '404.html')));
  }
  res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' });
  res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, r));
const ORIGIN = `http://localhost:${server.address().port}`;

// ───── فهرست صفحه‌ها از dist ─────
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
const htmlFiles = walk(DIST).filter((f) => f.endsWith('.html') && !f.endsWith('404.html'));
const pages = htmlFiles.map((f) => '/' + f.slice(DIST.length + 1).replace(/index\.html$/, ''));

const results = [];
const ok = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};

const browser = await chromium.launch();

// ───── ۱) هر صفحه: RTL، سرریز، درخواست هم‌مبدأ، خطای کنسول، سئوی پایه ─────
const external = new Set();
const consoleErrors = [];
const overflow = [];
for (const w of [320, 375, 768, 1280]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 800 } });
  const pg = await ctx.newPage();
  pg.on('request', (r) => {
    if (!r.url().startsWith(ORIGIN) && !r.url().startsWith('data:')) external.add(r.url());
  });
  pg.on('console', (m) => m.type() === 'error' && !pg.url().includes('__missing__') && consoleErrors.push(`${pg.url()}: ${m.text()}`));
  pg.on('pageerror', (e) => consoleErrors.push(`${pg.url()}: ${e.message}`));
  for (const u of [...pages, '/__missing__/']) {
    await pg.goto(ORIGIN + u, { waitUntil: 'load' });
    const sw = await pg.evaluate(() => document.documentElement.scrollWidth);
    if (sw > w) overflow.push(`${u}@${w}=${sw}`);
  }
  await ctx.close();
}
ok('بدون سرریز افقی (۳۲۰/۳۷۵/۷۶۸/۱۲۸۰) روی همهٔ صفحه‌ها', overflow.length === 0, overflow.join(', '));
ok('همهٔ درخواست‌ها هم‌مبدأ (بدون CDN/فونت/اسکریپت خارجی)', external.size === 0, [...external].join(', '));
ok('بدون خطای کنسول یا استثنای صفحه', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));

{
  const ctx = await browser.newContext({ viewport: { width: 375, height: 800 } });
  const pg = await ctx.newPage();
  const bad = [];
  for (const u of pages) {
    await pg.goto(ORIGIN + u);
    const m = await pg.evaluate(() => ({
      lang: document.documentElement.lang,
      dir: document.documentElement.dir,
      h1: document.querySelectorAll('h1').length,
      title: document.title,
      desc: document.querySelector('meta[name=description]')?.content || '',
      canonical: document.querySelector('link[rel=canonical]')?.href || '',
      robots: document.querySelector('meta[name=robots]')?.content || '',
      noMainLandmark: !document.querySelector('main#main'),
      imgNoAlt: [...document.images].filter((i) => !i.hasAttribute('alt')).length,
    }));
    const errs = [];
    if (u === '/admin/') {
      if (m.lang !== 'fa' || m.dir !== 'rtl') errs.push('lang/dir');
      if (!/noindex/.test(m.robots)) errs.push('ادمین بدون noindex');
      if (errs.length) bad.push(`${u}: ${errs.join(',')}`);
      continue;
    }
    if (m.lang !== 'fa' || m.dir !== 'rtl') errs.push('lang/dir');
    if (m.h1 !== 1) errs.push(`h1=${m.h1}`);
    if (!m.title || !m.desc || !m.canonical) errs.push('title/desc/canonical');
    if (m.noMainLandmark) errs.push('main');
    if (m.imgNoAlt) errs.push('img-alt');
    if (/noindex/.test(m.robots)) errs.push('صفحهٔ منتشرشده با noindex');
    if (errs.length) bad.push(`${u}: ${errs.join(',')}`);
  }
  ok('lang=fa، dir=rtl، یک h1، title/description/canonical، alt تصویر، هیچ صفحهٔ منتشرشده‌ای noindex نیست (جز ادمین)', bad.length === 0, bad.join(' ; '));
  await ctx.close();
}

// ───── ۲) لینک‌های داخلی ─────
{
  const ctx = await browser.newContext();
  const pg = await ctx.newPage();
  const broken = new Set();
  for (const u of pages) {
    await pg.goto(ORIGIN + u);
    const hrefs = await pg.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')));
    for (const h of hrefs) {
      if (!h || h.startsWith('#') || /^(mailto:|tel:|https?:)/.test(h)) continue;
      const path = new URL(h, ORIGIN + u).pathname;
      const f = join(DIST, path);
      const exists = existsSync(f) && (statSync(f).isFile() || existsSync(join(f, 'index.html')));
      if (!exists) broken.add(`${u} → ${h}`);
    }
    // ایمیل: در HTML خام نباید به‌صورت متن ساده باشد
  }
  ok('لینک‌های داخلی شکسته نیست', broken.size === 0, [...broken].join(' ; '));
  const raw = readFileSync(join(DIST, 'contact/index.html'), 'utf8');
  const plain = /bourspouria@gmail\.com|pbh99@aut\.ac\.ir/.test(raw);
  await pg.goto(ORIGIN + '/contact/');
  const shown = await pg.evaluate(() => document.body.innerText.includes('bourspouria@gmail.com'));
  ok('ایمیل در HTML خام مبهم است ولی کاربر آن را می‌بیند', !plain && shown);
  await ctx.close();
}

// ───── ۳) تم: بدون پرش، ماندگاری انتخاب ─────
{
  const dark = await browser.newContext({ colorScheme: 'dark' });
  let pg = await dark.newPage();
  await pg.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => (window.__darkAtDCL = document.documentElement.classList.contains('dark')));
  });
  await pg.goto(ORIGIN + '/');
  ok('تم سیستم (تیره) پیش از اولین رنگ‌آمیزی اعمال می‌شود', await pg.evaluate(() => window.__darkAtDCL === true));
  const bg = await pg.evaluate(() => getComputedStyle(document.body).backgroundColor);
  ok('زمینهٔ تم تیره #0A0A0A است', bg === 'rgb(10, 10, 10)', bg);
  await pg.click('[data-aw-toggle-color-scheme]');
  const afterToggle = await pg.evaluate(() => [document.documentElement.classList.contains('dark'), localStorage.theme]);
  ok('دکمهٔ تم: تیره→روشن و ذخیره در localStorage', afterToggle[0] === false && afterToggle[1] === 'light', JSON.stringify(afterToggle));
  await pg.reload();
  const persisted = await pg.evaluate(() => document.documentElement.classList.contains('dark'));
  ok('انتخاب کاربر (روشن) با وجود سیستم تیره ماندگار است', persisted === false);
  const bgLight = await pg.evaluate(() => getComputedStyle(document.body).backgroundColor);
  ok('زمینهٔ تم روشن #FFF9ED است', bgLight === 'rgb(255, 249, 237)', bgLight);
  await dark.close();
}

// ───── ۴) منوی موبایل ─────
{
  const ctx = await browser.newContext({ viewport: { width: 375, height: 760 } });
  const pg = await ctx.newPage();
  await pg.goto(ORIGIN + '/');
  await pg.click('[data-aw-toggle-menu]');
  await pg.waitForTimeout(250);
  const expanded = await pg.evaluate(() => document.querySelector('#header')?.classList.contains('expanded'));
  const links = await pg.$$eval('#header nav a', (as) => as.filter((a) => a.getBoundingClientRect().width > 0).length);
  ok('منوی موبایل باز می‌شود و پیوندها دیده می‌شوند', expanded && links >= 1, `expanded=${expanded}, links=${links}`);
  await ctx.close();
}

// ───── ۵) بودجهٔ JS و CSS صفحهٔ اصلی ─────
{
  const html = readFileSync(join(DIST, 'index.html'), 'utf8');
  const inline = [...html.matchAll(/<script(?![^>]*type="application\/ld\+json")[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
  const ext = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => readFileSync(join(DIST, m[1].replace(/^\//, ''))));
  const js = gzipSync(Buffer.concat([Buffer.from(inline), ...ext])).length;
  ok('JS صفحهٔ اصلی < ۳۰ کیلوبایت (gzip)', js < 30 * 1024, `${(js / 1024).toFixed(2)} KB (درون‌خطی + بیرونی)`);
  const cssFiles = [...html.matchAll(/<link[^>]*>/g)].map((m) => m[0]).filter((t) => /rel="stylesheet"/.test(t)).map((t) => readFileSync(join(DIST, t.match(/href="([^"]+)"/)[1].replace(/^\//, ''))));
  const inlineCss = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => Buffer.from(m[1]));
  const css = gzipSync(Buffer.concat([...cssFiles, ...inlineCss])).length;
  ok('CSS صفحهٔ اصلی < ۲۵ کیلوبایت (gzip)', css < 25 * 1024, `${(css / 1024).toFixed(2)} KB`);
}

// ───── ۵ب) ورود ادمین وقتی Secrets تنظیم نشده ─────
{
  const ctx = await browser.newContext();
  const pg = await ctx.newPage();
  await pg.goto(ORIGIN + '/admin/');
  const notCfg = await pg.isVisible('#not-configured');
  await pg.fill('#login-phone', '09120000000');
  await pg.fill('#login-pass', 'anything-at-all');
  await pg.fill('#login-repo', 'someone/some-repo');
  await pg.fill('#login-token', 'x'.repeat(30));
  await pg.click('#login-btn');
  await pg.waitForSelector('#login-error:not(.hidden)');
  const appHidden = !(await pg.isVisible('#app'));
  ok('ادمین بدون Secrets: پیام «تنظیم نشده» و ورود غیرممکن', notCfg && appHidden);
  await ctx.close();
}

// ───── ۶) sitemap و robots ─────
{
  const sm = readFileSync(join(DIST, 'sitemap-0.xml'), 'utf8');
  const empty = ['/projects/', '/articles/', '/tools/', '/market-analysis/', '/finance/', '/roadmaps/', '/network/', '/brand/', '/admin/'];
  ok('بخش‌های خالی، brand و ادمین در sitemap نیستند', empty.every((s) => !sm.includes(s)));
  ok('صفحه‌های منتشرشده در sitemap هستند (کتابخانه با دو آیتم اولیه)', ['/about/', '/about/education/', '/contact/', '/ai-library/', '/ai-library/article-writing-prompt/', '/ai-library/article-enrichment-prompt/'].every((s) => sm.includes(s)));
  const robots = readFileSync(join(DIST, 'robots.txt'), 'utf8');
  ok('robots.txt به sitemap اشاره می‌کند', /Sitemap: https:\/\/ashimweb\.ir\/sitemap-index\.xml/.test(robots));
}

// ───── ۷) بخش‌های خالی و brand در انتشار وجود ندارند ─────
{
  const emptyPaths = ['projects', 'articles', 'tools', 'market-analysis', 'finance', 'roadmaps', 'network', 'brand'];
  ok('کتابخانه (دو آیتم اولیه) ساخته شده و صفحه‌های بخش خالی و brand و rss ساخته نشده‌اند', existsSync(join(DIST, 'ai-library/index.html')) && existsSync(join(DIST, 'ai-library/article-writing-prompt/index.html')) &&  emptyPaths.every((p) => !existsSync(join(DIST, p))) && !existsSync(join(DIST, 'rss.xml')) && !existsSync(join(DIST, 'brand/tokens.css')));
  const home = readFileSync(join(DIST, 'index.html'), 'utf8');
  ok('صفحهٔ اصلی: بخش «آنچه اینجا خواهید یافت» فقط کارت کتابخانه (تنها بخش دارای محتوا) و بدون «به‌زودی»', !home.includes('به‌زودی') && home.includes('آنچه اینجا خواهید یافت') && home.includes('/ai-library/') && !home.includes('/projects/') && !home.includes('/articles/') && !home.includes('/market-analysis/'));
  const footer = home.slice(home.indexOf('<footer'), home.indexOf('</footer>'));
  ok('فوتر خلوت: بدون تیتر ستونی، بدون «به‌زودی»، بدون لینک brand', !footer.includes('کارها') && !footer.includes('به‌زودی') && !footer.includes('/brand/') && !/<(h2|h3|h4)\b/.test(footer) && (footer.match(/<li><a class="text-muted hover/g) ?? []).length === 4 && footer.includes('/ai-library/'));
  ok('هیچ صفحه‌ای عبارت «به‌زودی» ندارد (منو و فوتر و کارت‌ها)', htmlFiles.every((f) => !readFileSync(f, 'utf8').includes('به‌زودی')));
  const llms = readFileSync(join(DIST, 'llms.txt'), 'utf8');
  ok('llms.txt فقط صفحه‌های منتشرشده را دارد (بدون بخش خالی)', !llms.includes('هنوز منتشر نشده') && llms.includes('/about/') && llms.includes('/contact/') && llms.includes('## کتابخانهٔ هوش مصنوعی') && !llms.includes('## مقاله‌ها'));
}

// ───── ۸) سئو/AEO: robots، llms-full، sitemap بدون تاریخ ساختگی ─────
{
  const robots = readFileSync(join(DIST, 'robots.txt'), 'utf8');
  ok('robots.txt: همه مجازند، فقط /admin/ بسته، Sitemap مطلق و اشاره به llms', /^User-agent: \*$/m.test(robots) && /^Allow: \/$/m.test(robots) && /^Disallow: \/admin\/$/m.test(robots) && /^Sitemap: https:\/\/\S+\/sitemap-index\.xml$/m.test(robots) && robots.includes('/llms.txt') && robots.includes('/llms-full.txt'));
  const full = readFileSync(join(DIST, 'llms-full.txt'), 'utf8');
  ok('llms-full.txt هست: دربارهٔ صاحب سایت و جملهٔ صداقت؛ بدون بخش مقاله/پروژه وقتی محتوایی نیست', full.startsWith('# ') && full.includes('## دربارهٔ صاحب سایت') && full.includes('تحصیلات:') && full.includes('هنوز ساخته نشده‌اند') && !full.includes('## مقاله‌ها') && !full.includes('## پروژه‌ها') && !/@/.test(full));
  const txt = readFileSync(join(DIST, 'llms.txt'), 'utf8');
  ok('llms.txt: قالب llmstxt.org (H1، نقل‌قول، ## Optional با llms-full و sitemap)، همه مطلق', txt.split('\n')[0].startsWith('# ') && txt.split('\n')[2].startsWith('> ') && txt.includes('## Optional') && txt.includes('/llms-full.txt)') && !txt.includes('](/'));
  const smf = readdirSync(DIST).filter((f) => /^sitemap-\d+\.xml$/.test(f));
  const sitemapXml = smf.map((f) => readFileSync(join(DIST, f), 'utf8')).join('');
  ok('sitemap: lastmod فقط برای صفحه‌هایی که تاریخ محتوا دارند (کتابخانه و خانه)؛ about/contact/education بی‌lastmod', /<loc>https:\/\/\S+\/ai-library\/article-writing-prompt\/<\/loc><lastmod>2026-11-14/.test(sitemapXml) && !/<loc>https:\/\/\S+\/(about|contact)\/<\/loc><lastmod>/.test(sitemapXml) && !/<loc>https:\/\/\S+\/about\/education\/<\/loc><lastmod>/.test(sitemapXml));
  ok('sitemap-index وجود دارد', existsSync(join(DIST, 'sitemap-index.xml')));
  const li = JSON.parse(readFileSync(join(DIST, 'llms-articles.json'), 'utf8'));
  ok('llms-articles.json: ساختار درست؛ بدون محتوا مقاله/پروژه/مسیری ندارد ولی صفحه‌های منتشرشده را دارد', li.site?.startsWith('https://') && li.articles.length === 0 && li.projects.length === 0 && li.roadmaps.length === 0 && li.library.length === 2 && li.library.every((l) => l.kind === 'prompt') && li.pages.some((p) => p.path === '/about/') && !li.pages.some((p) => p.path === '/ai-library/') && !JSON.stringify(li).includes('/admin/'));
  ok('llms.txt به llms-articles.json اشاره می‌کند', readFileSync(join(DIST, 'llms.txt'), 'utf8').includes('/llms-articles.json)'));
}

await browser.close();
server.close();
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} بررسی موفق`);
process.exit(failed.length ? 1 : 0);
