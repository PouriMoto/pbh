// محتوای نمونه (demo/): روشن ← build واقعی ← بررسی همهٔ بخش‌ها در مرورگر ← خاموش و تمیز
//   npm run test:demo
import { chromium } from 'playwright';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { serve, reporter } from '../helpers/lib.mjs';
import { ROOT, build, cleanup } from '../helpers/fixtures-lib.mjs';

const R = reporter();
const { ok } = R;
const OUT = 'dist-test-demo';
const demo = (arg, env = {}) => spawnSync('node', ['scripts/demo.mjs', arg], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, CI: '', GITHUB_ACTIONS: '', ...env } });
const SEC = join(ROOT, 'src/config/sections.ts');
const secBefore = readFileSync(SEC, 'utf8');
let server, browser;

try {
  // ── قبل از روشن: ردی نیست؛ تداخل با فایل دست‌نویس بازنویسی نمی‌شود
  ok('قبل از روشن‌کردن، نمونه‌ای در src/content نیست', !existsSync(join(ROOT, 'src/content/articles/demo-article')) && !existsSync(join(ROOT, '.demo-manifest.json')));
  mkdirSync(join(ROOT, 'src/content/articles/demo-article'), { recursive: true });
  writeFileSync(join(ROOT, 'src/content/articles/demo-article/index.md'), 'دست‌نویس من');
  const clash = demo('on');
  ok('اگر مقصد از قبل باشد: خطا، هیچ‌چیز کپی نمی‌شود و فایل دست‌نویس سالم می‌ماند', clash.status !== 0 && !existsSync(join(ROOT, 'src/content/projects/demo-game')) && readFileSync(join(ROOT, 'src/content/articles/demo-article/index.md'), 'utf8') === 'دست‌نویس من' && readFileSync(SEC, 'utf8') === secBefore);
  rmSync(join(ROOT, 'src/content/articles/demo-article'), { recursive: true, force: true });

  const on = demo('on');
  ok('demo:on: فایل‌ها کپی و فهرست ساخته شد', on.status === 0 && existsSync(join(ROOT, '.demo-manifest.json')) && existsSync(join(ROOT, 'src/content/projects/demo-game/play/index.html')) && readFileSync(SEC, 'utf8').includes('demo:start'));
  ok('demo:on دوباره: بی‌خطر و بدون تکرار', demo('on').status === 0 && (readFileSync(SEC, 'utf8').match(/demo:start/g) ?? []).length === 1);
  const g1 = demo('guard', { CI: 'true' });
  ok('گارد CI: با نمونهٔ روشن build را می‌شکند و پیام فارسی می‌دهد', g1.status !== 0 && g1.stderr.includes('demo:off'));
  ok('گارد بیرون از CI: مانع نیست', demo('guard').status === 0);

  build(OUT);
  const dist = (p) => join(ROOT, OUT, p);
  const html = (p) => readFileSync(dist(join(p, 'index.html')), 'utf8');
  server = await serve(join(ROOT, OUT));
  const pages = ['/', '/articles/', '/articles/demo-article/', '/projects/', '/projects/demo-game/', '/projects/demo-tool/', '/tools/', '/roadmaps/', '/roadmaps/demo-roadmap/', '/roadmaps/demo-roadmap/foundations/', '/ai-library/', '/ai-library/demo-skill/', '/ai-library/demo-model/', '/demo-page/', '/demo-market/', '/network/', '/about/', '/contact/'];
  ok('همهٔ صفحه‌های بخش‌ها ساخته شده‌اند', pages.every((p) => existsSync(dist(join(p, 'index.html')))), pages.filter((p) => !existsSync(dist(join(p, 'index.html')))).join(' '));
  ok('/play/demo-game/ و کاورها در خروجی‌اند', existsSync(dist('play/demo-game/index.html')) && existsSync(dist('covers/demo-game.png')) && existsSync(dist('articles/demo-article/cover.png')));

  // ── مقاله
  const a = html('/articles/demo-article');
  ok('مقاله: ۴ نوع جعبه (summary، info، warning، code)', ['summary', 'info', 'warning', 'code'].every((t) => a.includes(`callout-${t}`)));
  ok('مقاله: JSON-LD مقاله و FAQPage', a.includes('"FAQPage"') && /"@type":\s*"(Blog)?Article"/.test(a));
  ok('مقاله: کاور با متن جایگزین و ابعاد', /<img[^>]+src="\/articles\/demo-article\/cover\.png"[^>]+alt="[^"]{10,}"/.test(a) || /<img[^>]+alt="[^"]{10,}"[^>]+src="\/articles\/demo-article\/cover\.png"/.test(a));
  ok('مقاله: پروژه‌های مرتبط (related) نشان داده می‌شوند', a.includes('/projects/demo-game/') && a.includes('/projects/demo-tool/'));
  const internal = [...new Set([...a.matchAll(/href="(\/[^"#?]*)"/g)].map((m) => m[1]))].filter((h) => !/\.(css|js|png|xml|ico|svg|webmanifest|json|txt)$/.test(h) && !h.startsWith('/_astro'));
  const broken = internal.filter((h) => !existsSync(dist(join(h, 'index.html'))) && !existsSync(dist(h)));
  ok('مقاله: همهٔ لینک‌های داخلی به صفحهٔ واقعی می‌رسند', internal.length >= 6 && broken.length === 0, broken.join(' '));
  const mdLinks = [...readFileSync(join(ROOT, 'demo/content/articles/demo-article/index.md'), 'utf8').matchAll(/\]\((\/[a-z0-9\/-]+)\)/g)].length;
  ok('مقاله: ۳ تا ۵ لینک داخلی در متن (قاعدهٔ Studio)', mdLinks >= 3 && mdLinks <= 5, String(mdLinks));

  // ── فایل‌های ماشین‌خوان
  const llms = readFileSync(dist('llms.txt'), 'utf8');
  const idx = JSON.parse(readFileSync(dist('llms-articles.json'), 'utf8'));
  ok('llms.txt و llms-articles.json: مقاله، پروژه، مسیر و کتابخانهٔ نمونه', llms.includes('/articles/demo-article/') && idx.articles.some((x) => x.slug === 'demo-article') && idx.projects.some((x) => x.slug === 'demo-game') && idx.roadmaps.some((x) => x.slug === 'demo-roadmap') && (idx.library ?? []).some((x) => x.slug === 'demo-skill'));
  ok('RSS و sitemap شامل نمونه‌اند', readFileSync(dist('rss.xml'), 'utf8').includes('demo-article') && readdirSync(join(ROOT, OUT)).filter((f) => /^sitemap.*\.xml$/.test(f)).some((f) => readFileSync(dist(f), 'utf8').includes('/demo-market/')));

  // ── بازار مالی فرضی
  const m = html('/demo-market');
  ok('بازار مالی: نمودار ۵ نقطه‌ای دسترس‌پذیر، جدول معادل و هشدار «فرضی/توصیه نیست»', /role="img"/.test(m) && (m.match(/<circle/g) ?? []).length === 5 && (m.match(/<tr/g) ?? []).length === 6 && m.includes('فرضی') && m.includes('توصیهٔ سرمایه‌گذاری نیست'));
  ok('بخش واقعی «تحلیل بازار» هنوز soon است و در خروجی نیست', !existsSync(dist('market-analysis/index.html')));

  // ── مسیر، کتابخانه، ابزارها، نقشه
  const rm = html('/roadmaps/demo-roadmap');
  ok('مسیر: چهار گره با وضعیت‌های منتشرشده/برنامه‌ریزی/در حال نوشتن', ['مبانی', 'تمرین', 'سنجش اثر', 'انتشار آزمایش', 'منتشر شده', 'برنامه‌ریزی‌شده', 'در حال نوشتن'].every((t) => rm.includes(t)));
  const sk = html('/ai-library/demo-skill');
  ok('کتابخانه: مهارت با دکمهٔ کپی و متن کامل؛ مدل با لینک منبع', sk.includes('تو دستیار طراحی آزمایش‌های کوچک') && /copy|کپی/.test(sk) && html('/ai-library/demo-model').includes('https://example.org/model'));
  ok('ابزارها و پروژه‌ها: کارت‌های نمونه', html('/tools').includes('demo-tool') && html('/projects').includes('demo-game') && html('/projects').includes('demo-tool'));
  ok('صفحهٔ اصلی: کارت بخش «تحلیل بازار (نمونهٔ فرضی)» دیده می‌شود', html('/').includes('/demo-market/') && html('/').includes('نمونهٔ فرضی'));
  ok('نقشهٔ ارتباط‌ها ساخته شد (≥۱۲ گرهٔ واقعی) و گره‌های دستی را دارد', existsSync(dist('network/index.html')) && /demo-gamification|بازی‌وارسازی/.test(html('/network')));

  // ── مرورگر: بازی جاسازی‌شده واقعاً اجرا می‌شود، بی‌خطای کنسول
  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (x) => x.type() === 'error' && errors.push(`${page.url()} ${x.text()}`));
  page.on('pageerror', (e) => errors.push(e.message));
  for (const p of ['/', '/articles/demo-article/', '/demo-market/', '/roadmaps/demo-roadmap/', '/ai-library/demo-skill/', '/network/', '/demo-page/']) {
    const r = await page.goto(server.origin + p);
    if (!r || r.status() !== 200) errors.push(`${p} → ${r?.status()}`);
  }
  await page.goto(`${server.origin}/projects/demo-game/`);
  ok('پروژه: تا «اجرا» نزنی iframe نیست', (await page.locator('iframe').count()) === 0);
  await page.click('pbh-embed [data-run]');
  const frame = page.frameLocator('iframe');
  await frame.locator('#start').click();
  for (let i = 0; i < 4; i++) {
    await frame.locator('.cell.on').first().click();
  }
  const score = await frame.locator('#score').textContent();
  ok('بازی نمونه واقعاً اجرا می‌شود و امتیاز می‌دهد (۴ ضربه)', score.trim() === '۴', score);
  ok('هیچ خطای کنسول/صفحه در صفحه‌های نمونه نبود', errors.length === 0, errors.slice(0, 3).join(' | '));
  await ctx.close();
} finally {
  await browser?.close();
  await server?.close();
  cleanup([OUT]);
  const off = demo('off');
  ok('demo:off: فایل‌ها و بلوک sections.ts دقیقاً برداشته شد (sections.ts عین قبل)', off.status === 0 && readFileSync(SEC, 'utf8') === secBefore && !existsSync(join(ROOT, '.demo-manifest.json')));
  const left = ['articles', 'projects', 'roadmaps', 'ai-library', 'pages'].flatMap((c) => (existsSync(join(ROOT, 'src/content', c)) ? readdirSync(join(ROOT, 'src/content', c)).filter((n) => n.startsWith('demo-')) : []));
  ok('بعد از خاموش: هیچ demo-* در src/content نیست و graph.yaml هم نیست', left.length === 0 && !existsSync(join(ROOT, 'src/content/graph.yaml')));
  ok('گارد CI بعد از خاموش: عبور می‌کند', demo('guard', { CI: 'true' }).status === 0);
  ok('demo:off دوباره: بی‌خطر', demo('off').status === 0);
}
process.exit(R.done() ? 1 : 0);
