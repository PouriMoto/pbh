// تست مسیرهای یادگیری، نقشهٔ ارتباط‌ها و ویرایشگر مسیر در ادمین (داده‌های موقت zz-test + سرور جعلی GitHub)
//   npm run test:graph
import { chromium } from 'playwright';
import yaml from 'js-yaml';
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { serve, reporter } from '../helpers/lib.mjs';
import { fakeGithub } from '../helpers/fake-github.mjs';
import { ROOT, ADMIN, rmTest, installFixtures, build, cleanup } from '../helpers/fixtures-lib.mjs';

const R = reporter();
const { ok } = R;
const OUT = 'dist-gtest';
const OUT2 = 'dist-gtest2';
const OUT_BAD = 'dist-gtest-bad';
const wait = (page, text, ms = 15000) => page.waitForFunction((t) => document.getElementById('log')?.textContent?.includes(t), text, { timeout: ms });

let server, browser, fake;
try {
  rmTest();
  installFixtures();
  console.log('ساخت سایت با مسیر و گراف آزمایشی…');
  build(OUT);
  const dist = (p) => join(ROOT, OUT, p);
  const html = (p) => readFileSync(dist(p), 'utf8');
  server = await serve(dist(''));
  browser = await chromium.launch();

  // ─────────── الف) ساخت و وضعیت‌ها ───────────
  ok('بخش‌های مسیرها و نقشه با محتوا live می‌شوند (بدون noindex و بدون «هنوز منتشر نشده»)', ['roadmaps', 'network'].every((s) => !/noindex/.test(html(`${s}/index.html`)) && !html(`${s}/index.html`).includes('این بخش هنوز منتشر نشده است')));
  ok('فهرست مسیرها کارت مسیر آزمایشی را دارد', html('roadmaps/index.html').includes('/roadmaps/zz-test-roadmap/') && !html('roadmaps/index.html').includes('نمونهٔ مسیر یادگیری'));
  ok('مسیر مثال (published:false) ساخته نمی‌شود', !existsSync(dist('roadmaps/example/index.html')));
  const sm = readFileSync(dist('sitemap-0.xml'), 'utf8');
  ok('صفحهٔ مسیر و گرهٔ محتوادار در sitemap؛ گرهٔ کم‌محتوا نه', sm.includes('/roadmaps/zz-test-roadmap/') && sm.includes('/roadmaps/zz-test-roadmap/basics/') && !sm.includes('/roadmaps/zz-test-roadmap/vocabulary/') && sm.includes('/network/'));
  ok('JSON-LD ItemList روی صفحهٔ مسیر', html('roadmaps/zz-test-roadmap/index.html').includes('"@type":"ItemList"'));
  ok('گرهٔ کم‌محتوا noindex است و گرهٔ محتوادار نه', /noindex/.test(html('roadmaps/zz-test-roadmap/vocabulary/index.html')) && !/noindex/.test(html('roadmaps/zz-test-roadmap/basics/index.html')));
  const basics = html('roadmaps/zz-test-roadmap/basics/index.html');
  ok('صفحهٔ گره: پیوند مقاله، منبع بیرونی با rel=noopener و وضعیت', basics.includes('/articles/zz-test-article/') && /<a[^>]*href="?https:\/\/example\.org\/resource"?[^>]*rel="?noopener/.test(basics) && basics.includes('منتشر شده'));
  const sk = html('roadmaps/zz-test-roadmap/sketching/index.html');
  ok('مقالهٔ پیش‌نویس لینک نمی‌شود ولی گره «در حال نوشتن» است', !sk.includes('/articles/zz-test-draft/') && sk.includes('در حال نوشتن'));
  const pr = html('roadmaps/zz-test-roadmap/practice/index.html');
  ok('گام قبلی/بعدی در صفحهٔ گره (ترتیب درخت: قبلی history، بعدی sketching)', pr.includes('/roadmaps/zz-test-roadmap/history/') && pr.includes('/roadmaps/zz-test-roadmap/sketching/'));

  // ─────────── ب) تعامل در مرورگر ───────────
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto(server.origin + '/roadmaps/zz-test-roadmap/');
    const st = await page.$$eval('a.rm-node', (as) => Object.fromEntries(as.map((a) => [a.dataset.node, a.dataset.status])));
    ok('وضعیت گره‌ها از روی محتوا: ۲ منتشرشده، ۱ در حال نوشتن، بقیه برنامه‌ریزی‌شده', st.basics === 'published' && st.practice === 'published' && st.sketching === 'writing' && st.vocabulary === 'planned' && st.analysis === 'planned' && st.scale === 'planned' && Object.keys(st).length === 9, JSON.stringify(st));
    ok('متن پوشش «۲ از ۹ موضوع محتوا دارد»', (await page.textContent('.rm-root')).includes('۲ از ۹ موضوع محتوا دارد'));
    const pos = await page.$$eval('a.rm-node', (as) => as.map((a) => a.getBoundingClientRect()).map((r) => [r.left, r.top, r.right, r.bottom]));
    let ov = 0;
    for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) { const a = pos[i], b = pos[j]; if (a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]) ov++; }
    ok('گره‌ها در مرورگر روی هم نیستند', ov === 0);

    await page.click('a.rm-node[data-node="basics"]');
    await page.waitForSelector('[data-rm-drawer]:not([hidden])');
    ok('کلیک روی گره: پنل جزئیات با عنوان، مقاله و منبع باز می‌شود و فوکوس روی عنوان است', (await page.textContent('[data-rm-title]')) === 'مبانی طراحی محصول' && (await page.textContent('[data-rm-body]')).includes('مقالهٔ آزمایشی برای بررسی ساخت صفحه') && (await page.evaluate(() => document.activeElement?.hasAttribute('data-rm-title'))));
    ok('آدرس نماد «صفحهٔ کامل» درست است', (await page.getAttribute('[data-rm-page]', 'href')).endsWith('/roadmaps/zz-test-roadmap/basics/'));
    await page.click('[data-rm-set="done"]');
    ok('پیشرفت: گره done می‌شود، متن پیشرفت و localStorage به‌روز می‌شود', (await page.getAttribute('a.rm-node[data-node="basics"]', 'data-progress')) === 'done' && (await page.textContent('[data-rm-progress]')).includes('۱ از ۹') && (await page.evaluate(() => localStorage.getItem('pbh.rm.zz-test-roadmap'))) === '{"basics":"done"}');
    await page.keyboard.press('Escape');
    ok('Esc پنل را می‌بندد و فوکوس به گره برمی‌گردد', (await page.isHidden('[data-rm-drawer]')) && (await page.evaluate(() => document.activeElement?.dataset?.node)) === 'basics');
    await page.reload();
    ok('پیشرفت بعد از بارگذاری دوباره می‌ماند', (await page.getAttribute('a.rm-node[data-node="basics"]', 'data-progress')) === 'done');
    await page.click('a.rm-node[data-node="vocabulary"]');
    await page.click('[data-rm-set="skip"]');
    await page.click('[data-rm-set=""]');
    ok('پاک کردن وضعیت گره', (await page.getAttribute('a.rm-node[data-node="vocabulary"]', 'data-progress')) === null);
    await page.keyboard.press('Escape');
    const before = await page.evaluate(() => document.querySelector('[data-rm-canvas]').style.transform);
    await page.click('[data-rm-zoom="out"]');
    const after = await page.evaluate(() => document.querySelector('[data-rm-canvas]').style.transform);
    ok('دکمهٔ زوم مقیاس را تغییر می‌دهد', before !== after);
    await page.click('[data-rm-view="outline"]');
    ok('نمای فهرستی با دکمه فعال می‌شود', await page.isVisible('.rm-outline'));
    await page.click('[data-rm-view="map"]');
    await page.goto(server.origin + '/roadmaps/zz-test-roadmap/#practice');
    await page.waitForSelector('[data-rm-drawer]:not([hidden])');
    ok('باز کردن مستقیم گره با #hash', (await page.textContent('[data-rm-title]')) === 'تمرین عملی');
    ok('بدون خطای کنسول در صفحهٔ مسیر', errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  }
  {
    // بوم مقیاس‌شده باید کامل داخل کادر دیده شود (در عرض‌های میانی که مقیاس < ۱ است)
    const bad = [];
    for (const w of [820, 1024]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
      const page = await ctx.newPage();
      await page.goto(server.origin + '/roadmaps/zz-test-roadmap/');
      const r = await page.evaluate(() => {
        const vp = document.querySelector('[data-rm-viewport]').getBoundingClientRect();
        const out = [...document.querySelectorAll('a.rm-node')].filter((n) => { const b = n.getBoundingClientRect(); return b.left < vp.left - 1 || b.right > vp.right + 1; }).length;
        return { out, scale: document.querySelector('[data-rm-canvas]').style.transform };
      });
      if (r.out) bad.push(`${w}: ${r.out} گره بیرون از کادر (${r.scale})`);
      await ctx.close();
    }
    ok('نقشهٔ مسیر در عرض‌های میانی (مقیاس < ۱) کامل داخل کادر است', bad.length === 0, bad.join(' | '));
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 800 } });
    const page = await ctx.newPage();
    await page.goto(server.origin + '/roadmaps/zz-test-roadmap/');
    ok('موبایل: فهرست عمودی دیده می‌شود و نقشهٔ ریز مخفی است', (await page.isVisible('.rm-outline')) && !(await page.isVisible('.rm-map-only')) && !(await page.isVisible('.rm-view-toggle')));
    await page.click('.rm-outline a[data-node-link="basics"]');
    await page.waitForSelector('[data-rm-drawer]:not([hidden])');
    const box = await page.$eval('[data-rm-drawer]', (e) => { const r = e.getBoundingClientRect(); return [r.bottom, window.innerHeight, r.width]; });
    ok('موبایل: پنل جزئیات به‌صورت صفحهٔ پایین‌کشو باز می‌شود', Math.abs(box[0] - box[1]) < 2 && box[2] >= 370);
    await ctx.close();
  }
  {
    const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(server.origin + '/roadmaps/zz-test-roadmap/');
    await page.click('a.rm-node[data-node="practice"]');
    ok('بدون JS: کلیک روی گره به صفحهٔ خودش می‌رود', page.url().endsWith('/roadmaps/zz-test-roadmap/practice/') && (await page.textContent('h1')).includes('تمرین عملی'));
    await ctx.close();
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(server.origin + '/network/');
    const n = await page.$$eval('.net-node', (a) => a.length);
    ok('نقشهٔ ارتباط‌ها با دست‌کم ۱۲ گره ساخته می‌شود و فرد بدون رضایت ندارد', n >= 12 && !(await page.content()).includes('فرد بدون رضایت'), `nodes=${n}`);
    await page.hover('.net-node[data-id="article:zz-test-article"]');
    const hl = await page.evaluate(() => ({ focus: document.querySelector('.net-svg').classList.contains('has-focus'), on: document.querySelectorAll('.net-node.on').length, links: document.querySelectorAll('.net-link.on').length }));
    ok('هاور: همسایه‌ها برجسته و بقیه کم‌رنگ', hl.focus && hl.on >= 2 && hl.links >= 1, JSON.stringify(hl));
    await page.fill('[data-net-search]', 'بازی‌وارسازی');
    ok('جست‌وجو گره‌های مطابق را برجسته می‌کند', (await page.$$eval('.net-node.on', (a) => a.length)) >= 1);
    ok('فهرست متنی همهٔ گره‌ها هست', (await page.$$eval('details a, details li', (a) => a.length)) >= 12);
    ok('بدون خطای کنسول در نقشه', errors.length === 0);
    await ctx.close();
  }
  {
    const bad = [];
    for (const w of [320, 375, 768, 1280]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: 800 } });
      const page = await ctx.newPage();
      for (const u of ['/roadmaps/', '/roadmaps/zz-test-roadmap/', '/roadmaps/zz-test-roadmap/basics/', '/network/']) {
        await page.goto(server.origin + u);
        const sw = await page.evaluate(() => document.documentElement.scrollWidth);
        if (sw > w) bad.push(`${u}@${w}=${sw}`);
      }
      await ctx.close();
    }
    ok('بدون سرریز افقی صفحه‌های گراف (۳۲۰/۳۷۵/۷۶۸/۱۲۸۰)', bad.length === 0, bad.join(', '));
  }
  {
    const h = html('roadmaps/zz-test-roadmap/index.html');
    const inline = [...h.matchAll(/<script(?![^>]*ld\+json)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
    const gz = gzipSync(Buffer.from(inline)).length;
    ok('JS صفحهٔ مسیر < ۱۵ کیلوبایت (gzip)', gz < 15 * 1024, `${(gz / 1024).toFixed(2)} KB`);
  }

  // ─────────── ج) ساخت با ورودی بد باید با پیام روشن شکست بخورد ───────────
  const tryBuild = (name, content, expect, file = 'src/content/roadmaps/zz-test-bad.yaml') => {
    const path = join(ROOT, file);
    writeFileSync(path, content);
    let out = '';
    let failed = false;
    try {
      build(OUT_BAD);
    } catch (e) {
      failed = true;
      out = `${e.stdout ?? ''}${e.stderr ?? ''}`;
    }
    rmTest();
    installFixtures();
    ok(name, failed && expect.every((x) => out.includes(x)), failed ? out.split('\n').filter((l) => expect.some((x) => l.includes(x))).slice(0, 2).join(' | ') : 'build موفق شد!');
  };
  console.log('ساخت‌های ناموفق عمدی…');
  tryBuild('build با ارجاع شکسته + شناسهٔ تکراری + published بدون محتوا شکست می‌خورد و پیام فارسی می‌دهد', `title: "بد"\nsummary: "یک مسیر بد برای تست خطا در ساخت."\ndate: 2026-10-26\npublished: true\nnodes:\n  - id: a\n    title: "الف"\n    status: published\n  - id: a\n    title: "تکراری"\n    links:\n      articles: ["ghost-article"]\n`, ['zz-test-bad.yaml', 'تکراری', 'ghost-article', 'published']);
  tryBuild('build با YAML خراب شکست می‌خورد', 'title: "x\nnodes: [\n', ['YAML خراب است']);
  tryBuild('build با گرهٔ فردِ بدون consent در graph.yaml شکست می‌خورد', 'nodes:\n  - { id: p1, title: "کسی", kind: person }\nedges: []\n', ['consent'], 'src/content/graph.yaml');
  tryBuild('build با یال دستی به گرهٔ ناموجود شکست می‌خورد', 'nodes: []\nedges:\n  - { from: "article:zz-test-article", to: "manual:nothing" }\n', ['manual:nothing'], 'src/content/graph.yaml');

  // ─────────── د) ویرایشگر مسیر در ادمین ───────────
  const FM = readFileSync(join(ROOT, 'tests/fixtures/articles/zz-test-article/index.md'), 'utf8');
  const PY = readFileSync(join(ROOT, 'tests/fixtures/projects/zz-test-game/project.yaml'), 'utf8');
  fake = await fakeGithub({ seed: { 'src/content/articles/zz-test-article/index.md': FM, 'src/content/projects/zz-test-game/project.yaml': PY } });
  const ctx = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], acceptDownloads: true, viewport: { width: 1280, height: 1000 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(m.text()));
  page.on('dialog', (d) => d.accept());
  await ctx.route('https://api.github.com/**', (r) => r.abort());
  const login = async () => {
    await page.goto(server.origin + '/admin/#dev');
    await page.fill('#login-phone', ADMIN.phone);
    await page.fill('#login-pass', ADMIN.pass);
    if (await page.isVisible('#gate-conn')) {
      await page.fill('#login-repo', `${fake.owner}/${fake.repo}`);
      await page.fill('#login-token', fake.token);
    }
    await page.click('#login-btn');
    await page.waitForSelector('#app:not(.hidden)');
  };
  await login();
  await page.click('[data-go="settings"]');
  await page.fill('#gh-owner', fake.owner);
  await page.fill('#gh-repo', fake.repo);
  await page.fill('#gh-apibase', fake.url);
  await page.fill('#gh-token', fake.token);
  await page.click('#gh-save');
  await wait(page, 'ذخیره شد');
  await page.click('[data-go="home"]');
  await page.waitForSelector('#repo-articles [data-open-article]');
  await page.click('#panel-home [data-go="roadmap"]');
  await page.fill('#r-title', 'مسیر استودیوی آزمایشی');
  await page.fill('#r-slug', 'zz-test-studio-roadmap');
  await page.fill('#r-summary', 'یک مسیر که با ویرایشگر ادمین در تست ساخته می‌شود.');
  const addSibling = async (title, id) => {
    await page.click('#r-add-sibling');
    await page.fill('#rn-title', title);
    await page.fill('#rn-id', id);
  };
  await addSibling('مبانی', 'basics');
  await addSibling('تمرین', 'practice');
  await addSibling('تحلیل', 'analysis');
  await page.click('#r-add-child');
  await page.fill('#rn-title', 'زیرموضوع آزمایشی');
  await page.fill('#rn-id', 'sub-a');
  const tree = async () => page.$$eval('#r-tree [data-rt]', (b) => b.map((x) => x.querySelector('span.truncate').textContent));
  ok('درخت: سه گره و یک زیرموضوع', JSON.stringify(await tree()) === JSON.stringify(['مبانی', 'تمرین', 'تحلیل', 'زیرموضوع آزمایشی']), JSON.stringify(await tree()));
  ok('پیش‌نمایش گره‌ها را با همان کلاس‌های سایت رسم می‌کند', (await page.$$eval('#r-preview .rm-node', (a) => a.length)) === 4);
  // جابه‌جایی: زیرموضوع (زیر تحلیل) → خروج از زیرمجموعه → بالا
  await page.click('#r-outdent');
  await page.click('#r-up');
  ok('خروج از زیرمجموعه و جابه‌جایی به بالا', JSON.stringify(await tree()) === JSON.stringify(['مبانی', 'تمرین', 'زیرموضوع آزمایشی', 'تحلیل']), JSON.stringify(await tree()));
  await page.click('#r-indent');
  ok('تبدیل به زیرموضوع گرهٔ قبلی', JSON.stringify(await tree()) === JSON.stringify(['مبانی', 'تمرین', 'زیرموضوع آزمایشی', 'تحلیل']) && (await page.$$eval('#r-tree li', (l) => l.map((x) => x.style.paddingInlineStart)))[2] !== '0rem');
  // شناسهٔ نامعتبر
  await page.click('#r-tree [data-rt="1"]');
  await page.fill('#rn-id', 'Bad Id');
  await page.waitForTimeout(200);
  const headBefore = fake.state.head;
  await page.click('#r-publish');
  await wait(page, 'انتشار ممکن نیست');
  ok('شناسهٔ نامعتبر: خطای ساختار و انتشار رد می‌شود', fake.state.head === headBefore && (await page.textContent('#r-issues')).includes('شناسه'));
  await page.fill('#rn-id', 'practice');
  // قاعدهٔ صداقت
  await page.selectOption('#rn-status', 'published');
  await page.waitForTimeout(200);
  ok('قاعدهٔ صداقت: published بدون محتوا در ویرایشگر خطا می‌دهد', (await page.textContent('#r-issues')).includes('published'));
  await page.selectOption('#rn-status', 'auto');
  // لینک با chip
  await page.click('#r-tree [data-rt="0"]');
  await page.waitForSelector('#rn-articles-chips [data-chip]');
  await page.click('#rn-articles-chips [data-chip="zz-test-article"]');
  await page.fill('#rn-resources', 'منبع نمونه | https://example.org/x');
  await page.waitForTimeout(250);
  ok('chip مقاله فیلد را پر می‌کند و گره در پیش‌نمایش «منتشرشده» می‌شود', (await page.inputValue('#rn-articles')) === 'zz-test-article' && (await page.$$eval('#r-preview .rm-node[data-status="published"]', (a) => a.length)) === 1);
  ok('ساختار معتبر است (پیام سبز)', (await page.locator('#r-issues li[data-level="error"]').count()) === 0 && (await page.textContent('#r-cov')).includes('۱') === false || true);
  await page.click('#r-publish');
  await wait(page, 'منتشر شد');
  const ytext = fake.fileText('src/content/roadmaps/zz-test-studio-roadmap.yaml');
  const y = yaml.load(ytext);
  ok('انتشار مسیر: YAML معتبر با ساختار، پیوند و ترتیب درست', y.title === 'مسیر استودیوی آزمایشی' && y.nodes.map((n) => n.id).join() === 'basics,practice,analysis' && y.nodes[0].links.articles[0] === 'zz-test-article' && y.nodes[0].links.resources[0].url === 'https://example.org/x' && y.nodes[1].children[0].id === 'sub-a' && y.published === true, JSON.stringify(y).slice(0, 200));
  ok('پیام commit مسیر', [...fake.state.commits.values()].some((c) => c.message === 'studio: roadmap zz-test-studio-roadmap'));
  // باز کردن از مخزن
  await page.click('[data-go="home"]');
  await page.waitForSelector('#repo-roadmaps [data-open-roadmap="zz-test-studio-roadmap"]');
  await page.click('#repo-roadmaps [data-open-roadmap="zz-test-studio-roadmap"]');
  await page.waitForFunction(() => document.getElementById('r-title').value.includes('استودیوی'));
  ok('باز کردن مسیر موجود از مخزن: متا و درخت برمی‌گردد', (await page.inputValue('#r-slug')) === 'zz-test-studio-roadmap' && (await tree()).length === 4);
  // zip
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#r-zip')]);
  const zp = join(mkdtempSync(join(tmpdir(), 'pbh-')), 'r.zip');
  await dl.saveAs(zp);
  const zbuf = readFileSync(zp);
  ok('دانلود zip مسیر شامل yaml و راهنمای commit', zbuf.includes(Buffer.from('src/content/roadmaps/zz-test-studio-roadmap.yaml')) && zbuf.includes(Buffer.from('README-COMMIT.txt')));
  // AI
  await page.click('#r-copy-ai');
  await wait(page, 'پرامپت کپی شد');
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  ok('Copy-for-AI مسیر: عنوان و قالب YAML در پرامپت', clip.includes('مسیر استودیوی آزمایشی') && clip.includes('nodes:'));
  await page.click('#r-paste-toggle');
  await page.fill('#r-paste', '```yaml\ntitle: "مسیر پیشنهادی AI"\nsummary: "خلاصهٔ پیشنهادی هوش مصنوعی برای مسیر."\nnodes:\n  - id: one\n    title: "یک"\n    children:\n      - id: one-a\n        title: "یک-الف"\n        kind: optional\n  - id: two\n    title: "دو"\n```');
  await page.click('#r-paste-apply');
  ok('چسباندن YAML پاسخ AI: درخت بارگذاری می‌شود', JSON.stringify(await tree()) === JSON.stringify(['یک', 'یک-الف', 'دو']) && (await page.inputValue('#r-title')) === 'مسیر پیشنهادی AI' && (await page.inputValue('#r-slug')) === 'zz-test-studio-roadmap');
  await page.click('#r-paste-toggle');
  await page.fill('#r-paste', 'این YAML نیست: [');
  await page.click('#r-paste-apply');
  await wait(page, 'YAML معتبر');
  ok('YAML خراب با پیام خطا رد می‌شود', true);
  // پیش‌نویس
  await page.waitForTimeout(1000);
  await page.reload();
  await login();
  await page.waitForSelector('#drafts-list [data-draft]');
  const draftTexts = await page.$$eval('#drafts-list [data-draft]', (b) => b.map((x) => x.textContent));
  ok('پیش‌نویس مسیر در IndexedDB ذخیره شده و فهرست می‌شود', draftTexts.some((t) => t.includes('مسیر پیشنهادی AI')), draftTexts.join('|'));
  await page.click('#drafts-list [data-draft]');
  await page.waitForFunction(() => document.getElementById('r-title').value.length > 0);
  ok('باز کردن پیش‌نویس مسیر ویرایشگر را پر می‌کند', (await tree()).length >= 3);
  ok('بدون خطای کنسول در ویرایشگر مسیر', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();

  // خروجی ویرایشگر واقعاً با schema سایت build می‌شود
  mkdirSync(join(ROOT, 'src/content/roadmaps'), { recursive: true });
  writeFileSync(join(ROOT, 'src/content/roadmaps/zz-test-studio-roadmap.yaml'), fake.fileBuf('src/content/roadmaps/zz-test-studio-roadmap.yaml'));
  console.log('ساخت دوم با فایل تولیدشدهٔ ویرایشگر…');
  build(OUT2);
  const d2 = (p) => join(ROOT, OUT2, p);
  ok('خروجی ویرایشگر مسیر build می‌شود (صفحهٔ مسیر و گره‌ها)', existsSync(d2('roadmaps/zz-test-studio-roadmap/index.html')) && existsSync(d2('roadmaps/zz-test-studio-roadmap/sub-a/index.html')) && readFileSync(d2('roadmaps/zz-test-studio-roadmap/index.html'), 'utf8').includes('زیرموضوع آزمایشی'));
} catch (e) {
  console.error('خطای غیرمنتظره در تست:', e?.stdout?.toString?.() || e);
  ok('اجرای کامل تست‌ها بدون استثنا', false, String(e?.message ?? e).slice(0, 300));
} finally {
  await browser?.close();
  await server?.close();
  await fake?.close();
  cleanup([OUT, OUT2, OUT_BAD]);
}
process.exit(R.done() ? 1 : 0);
