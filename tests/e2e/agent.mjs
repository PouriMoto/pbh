// تب Agent در ادمین (مرورگر واقعی + مدل جعلی + GitHub جعلی) و خط فرمان Agent
//   npm run test:agent
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { serve, reporter } from '../helpers/lib.mjs';
import { fakeGithub } from '../helpers/fake-github.mjs';
import { fakeLlmServer, para } from '../helpers/fake-llm.mjs';
import { ROOT, ADMIN, rmTest, installFixtures, build, cleanup } from '../helpers/fixtures-lib.mjs';

const R = reporter();
const { ok } = R;
const OUT = 'dist-test-agent';
const KEY = 'sk-test-agent-key-0000';
const MARK = 'ZZ-OWN-MARKER';
let server, llm, fake, browser;
const tmpRoots = [];

const ownArticle = (n) => `---\ntitle: "مقالهٔ خودم شمارهٔ ${n}"\ndescription: "یادداشتی دربارهٔ یادگیری و بازی برای آزمودن تب Agent در ساخت خودکار سایت."\ndate: 2026-10-1${n}\ntags: ["آزمون"]\nrelated: []\ndraft: false\ngeneratedBy: human\n---\n\n${MARK}-${n} ${para(n, 5)}\n\n## تیتر دوم\n\n${para(n + 3, 5)}\n`;

try {
  rmTest();
  installFixtures();
  for (const n of [1, 2]) {
    mkdirSync(join(ROOT, `src/content/articles/zz-test-agent-own-${n}`), { recursive: true });
    writeFileSync(join(ROOT, `src/content/articles/zz-test-agent-own-${n}/index.md`), ownArticle(n));
  }
  build(OUT);
  const dist = (p) => join(ROOT, OUT, p);
  server = await serve(join(ROOT, OUT));
  llm = await fakeLlmServer();
  fake = await fakeGithub();

  ok('build: داده‌های Agent در صفحهٔ ادمین هست و کلید/توکنی در آن نیست', (() => {
    const h = readFileSync(dist('admin/index.html'), 'utf8');
    return h.includes('id="agent-data"') && h.includes('قواعد محتوای Agent') && !h.includes(KEY);
  })());

  browser = await chromium.launch();
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1200, height: 1000 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await ctx.route('https://api.github.com/**', (r) => r.abort());
  const wait = (t) => page.waitForFunction((x) => document.getElementById('log')?.textContent?.includes(x), t, { timeout: 20000 });

  await page.goto(`${server.origin}/admin/#dev`);
  await page.fill('#login-phone', ADMIN.phone);
  await page.fill('#login-pass', ADMIN.pass);
  if (await page.isVisible('#gate-conn')) {
    await page.fill('#login-repo', `${fake.owner}/${fake.repo}`);
    await page.fill('#login-token', fake.token);
  }
  await page.click('#login-btn');
  await page.waitForSelector('#app:not(.hidden)');
  await page.click('[data-go="settings"]');
  await page.fill('#gh-owner', fake.owner);
  await page.fill('#gh-repo', fake.repo);
  await page.fill('#gh-apibase', fake.url);
  await page.fill('#gh-token', fake.token);
  await page.click('#gh-save');
  await wait('ذخیره شد');
  await page.fill('#ai-endpoint', llm.url);
  await page.fill('#ai-model', 'fake-model');
  await page.fill('#ai-key', KEY);
  await page.click('#ai-save');
  await wait('تنظیمات هوش مصنوعی ذخیره شد');

  // ───── قفل ─────
  const nav = () => page.click('#side-nav [data-go="agent"]');
  await nav();
  ok('۳ مقالهٔ منتشرشدهٔ خودتان (۱ فیکسچر + ۲ تستی): قفل باز است و بدنهٔ Agent دیده می‌شود', /۳ از ۳/.test(await page.textContent('#agent-progress-text')) && (await page.isVisible('#agent-body')) && (await page.textContent('#agent-lock-chip')).includes('باز'));
  await page.evaluate(() => (document.getElementById('agent-meta').dataset.own = '2'));
  await page.click('#side-nav [data-go="home"]').catch(() => {});
  await nav();
  ok('با ۲ مقاله دوباره قفل می‌شود و اجرا ممکن نیست', (await page.isHidden('#agent-body')) && /۲ از ۳/.test(await page.textContent('#agent-progress-text')) && (await page.textContent('#agent-lock-msg')).includes('هنوز ۱ مقاله'));
  await page.evaluate(() => (document.getElementById('agent-meta').dataset.own = '3'));
  await nav();
  ok('با ۳ مقاله دوباره باز می‌شود', await page.isVisible('#agent-body'));

  // ───── اجرا: نوشتن ─────
  const run = async (slug, topic = 'بازی‌وارسازی در یادگیری') => {
    await page.fill('#ag-topic', topic);
    await page.fill('#ag-slug', slug);
    await page.click('#ag-run');
    await page.waitForSelector('#ag-result:not(.hidden) [data-agent-ok], #ag-result:not(.hidden) [data-agent-error]', { timeout: 30000 });
  };
  llm.state.requests.length = 0;
  await run('zz-test-agent-article');
  ok('نوشتن: پیش‌نویس ساخته شد (نه خطا) و دکمهٔ «بازکردن در ویرایشگر» هست', (await page.isVisible('[data-agent-ok]')) && (await page.isVisible('#ag-open')));
  const reqs = llm.state.requests;
  const first = reqs[0].body.messages.map((m) => m.content).join('\n');
  ok('درخواست مدل: کلید فقط در هدر Authorization است، نه در بدنه و نه در صفحه', reqs.every((r) => r.auth === `Bearer ${KEY}`) && reqs.every((r) => !JSON.stringify(r.body).includes(KEY)) && !(await page.content()).includes(KEY));
  ok('پرامپت طرح: قواعد فایل voice/rules.md و نمونهٔ RAG از مقالهٔ منتشرشدهٔ خودتان در آن است', first.includes('لینک خارجی نساز') && first.includes(MARK) && first.includes('<<<'), first.slice(0, 200));
  ok('پرامپت طرح: ۶ فراخوانی (طرح، ۳ بخش، خلاصه، FAQ) و بدون ترمیم', reqs.length === 6, String(reqs.length));
  const resText = await page.textContent('#ag-result');
  const linkCount = (resText.match(/\/(articles|projects|roadmaps)\/[a-z0-9-]+\//g) ?? []).length;
  ok('نتیجه: ۳ تا ۵ لینک داخلی، فقط محتوای واقعی سایت (فهرست llms-articles.json)', linkCount >= 3 && linkCount <= 5 && resText.includes('/articles/zz-test-agent-own-'), resText.slice(-200));

  await page.click('#ag-open');
  await page.waitForSelector('#panel-article:not(.hidden)');
  const body0 = await page.inputValue('#a-body');
  ok('باز شدن در ویرایشگر: عنوان، slug، متن (خلاصه اول) و تیک «پیش‌نویس»', (await page.inputValue('#a-title')).includes('بازی‌وارسازی در یادگیری') && (await page.inputValue('#a-slug')) === 'zz-test-agent-article' && body0.startsWith(':::summary') && (await page.isChecked('#a-draft')));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#a-zip')]);
  const zipPath = join(tmpdir(), `agent-${Date.now()}.zip`);
  await dl.saveAs(zipPath);
  const zipTxt = readFileSync(zipPath).toString('utf8');
  ok('zip: فایل مقاله با draft: true و generatedBy: agent است', zipTxt.includes('src/content/articles/zz-test-agent-article/index.md') && zipTxt.includes('draft: true') && zipTxt.includes('generatedBy: agent'));
  rmSync(zipPath, { force: true });

  // ───── انتشار نسخهٔ نهایی ← ثبت جفت لحن ─────
  const S2 = 'هر مرحله باید یک هدف روشن داشته باشد تا یادگیرنده بداند به کجا می‌رود.';
  ok('پیش‌فرض: متن Agent جملهٔ آزمایشی را دارد', body0.includes(S2));
  await page.fill('#a-body', body0.replace(S2, 'جملهٔ جایگزین من است و خودم نوشتمش.'));
  await page.uncheck('#a-draft');
  await page.click('#a-publish');
  await page.waitForFunction(() => document.getElementById('log')?.textContent?.includes('منتشر شد'), null, { timeout: 20000 });
  const pairTxt = fake.fileText('src/content/voice/pairs/zz-test-agent-article.json');
  const pair = pairTxt ? JSON.parse(pairTxt) : null;
  ok('انتشار: جفت لحن (فقط جمله‌های حذف/جایگزین‌شده) در مخزن ثبت شد', !!pair && pair.removed.some((s) => s.includes('هدف روشن')) && pair.added.some((s) => s.includes('جملهٔ جایگزین من')) && pair.removed.length <= 2);
  ok('انتشار: خود مقاله هم در مخزن است', (fake.fileText('src/content/articles/zz-test-agent-article/index.md') ?? '').includes('جملهٔ جایگزین من'));

  // ───── خطاها: هیچ فایلی ساخته نمی‌شود ─────
  await nav();
  llm.state.opts.mode = 'badPlan';
  await run('zz-test-agent-bad');
  ok('طرح نامعتبر: خطای فارسی و بدون دکمهٔ باز کردن', (await page.textContent('[data-agent-error]')).includes('طرح') && (await page.locator('#ag-open').count()) === 0);
  llm.state.opts.mode = 'ok';
  llm.state.status = 401;
  await run('zz-test-agent-bad');
  const errTxt = await page.textContent('[data-agent-error]');
  ok('کلید نپذیرفته (۴۰۱): پیام فارسی و کلید در هیچ‌جای صفحه نیست', errTxt.includes('کلید') && !(await page.content()).includes(KEY));
  llm.state.status = 200;
  await run('zz-test-agent-article');
  ok('slug موجود: رد می‌شود (روی نوشتهٔ موجود نمی‌نویسد)', (await page.textContent('[data-agent-error]')).includes('هست'));
  llm.state.opts.badLink = true;
  await run('zz-test-agent-links');
  await page.click('#ag-open');
  ok('پیوند داخلی ساختگی مدل در ویرایشگر نیست', !(await page.inputValue('#a-body')).includes('not-real'));
  llm.state.opts.badLink = false;

  // ───── لحن ─────
  await nav();
  await page.click('[data-ag-tab="tone"]');
  ok('لحن: آمار نوشته‌های خودتان با ۳ مقاله دیده می‌شود', (await page.textContent('#ag-tone-stats')).includes('۳ مقاله') && (await page.textContent('#ag-tone-stats')).includes('میانگین جمله'));
  const prof0 = await page.inputValue('#ag-profile');
  await page.click('#ag-tone-propose');
  await page.waitForSelector('#ag-diff:not(.hidden)');
  const diffTxt = await page.textContent('#ag-diff-view');
  ok('پیشنهاد لحن: diff نشان داده می‌شود و پروفایل هنوز دست‌نخورده است', diffTxt.includes('ساده و مستقیم') && (await page.inputValue('#ag-profile')) === prof0 && fake.fileText('src/content/voice/profile.md') == null);
  await page.click('#ag-diff-reject');
  ok('رد کردن: چیزی عوض و ذخیره نمی‌شود', (await page.isHidden('#ag-diff')) && (await page.inputValue('#ag-profile')) === prof0 && fake.fileText('src/content/voice/profile.md') == null);
  await page.click('#ag-tone-propose');
  await page.waitForSelector('#ag-diff:not(.hidden)');
  await page.click('#ag-diff-apply');
  await page.waitForFunction(() => document.getElementById('log')?.textContent?.includes('منتشر شد'), null, { timeout: 20000 });
  const prof1 = fake.fileText('src/content/voice/profile.md') ?? '';
  ok('تأیید: پروفایل در مخزن ذخیره شد؛ آمار را برنامه حساب کرده (نه عدد ساختگی مدل)', prof1.includes('ساده و مستقیم') && prof1.includes('samples: 3') && /sentenceWords: \d/.test(prof1) && !prof1.includes('999') && (await page.inputValue('#ag-profile')).includes('ساده و مستقیم'));

  // ───── قواعد و پرامپت‌ها ─────
  await page.click('[data-ag-tab="prompts"]');
  await page.fill('#ag-rules', '- قاعدهٔ تازهٔ آزمایشی ZZ-RULE.');
  await page.click('#ag-rules-save');
  await page.waitForFunction(() => document.getElementById('log')?.textContent?.includes('منتشر شد'), null, { timeout: 20000 });
  ok('قواعد: در مخزن ذخیره شد', (fake.fileText('src/content/voice/rules.md') ?? '').includes('ZZ-RULE'));
  await page.selectOption('#ag-prompt-pick', 'section');
  const pv = await page.textContent('#ag-prompt-view');
  ok('پیش‌نمایش پرامپت بخش: قاعدهٔ تازه، لحن پروفایل و قاعدهٔ یک لینک واقعی', pv.includes('ZZ-RULE') && pv.includes('دقیقاً یک بار') && pv.includes('پروفایل نویسنده'));
  await page.selectOption('#ag-prompt-pick', 'distill');
  ok('پیش‌نمایش پرامپت لحن موجود است', (await page.textContent('#ag-prompt-view')).includes('پروفایل لحن'));

  ok('هیچ خطای کنسول/صفحه نبود (CORS مدل محلی هم درست)', errors.length === 0, errors.slice(0, 3).join(' | '));
  await ctx.close();

  // ───── خط فرمان ─────
  const mkRoot = (ownCount) => {
    const root = mkdtempSync(join(tmpdir(), 'pbh-cli-'));
    tmpRoots.push(root);
    for (let n = 1; n <= ownCount; n++) {
      mkdirSync(join(root, `src/content/articles/own-${n}`), { recursive: true });
      writeFileSync(join(root, `src/content/articles/own-${n}/index.md`), ownArticle(n));
    }
    mkdirSync(join(root, 'src/content/voice'), { recursive: true });
    cpSync(join(ROOT, 'src/content/voice/rules.md'), join(root, 'src/content/voice/rules.md'));
    cpSync(join(ROOT, 'src/content/voice/profile.md'), join(root, 'src/content/voice/profile.md'));
    mkdirSync(join(root, 'dist'), { recursive: true });
    cpSync(dist('llms-articles.json'), join(root, 'dist/llms-articles.json'));
    return root;
  };
  // ناهمگام: سرور مدل جعلی در همین پروسه است و با spawnSync نمی‌تواند پاسخ بدهد
  const cli = (root, args, env = {}) =>
    new Promise((res) => {
      const p = spawn('node', ['agent/cli/main.mjs', args[0], '--root', root, ...args.slice(1)], { cwd: ROOT, env: { ...process.env, LLM_BASE_URL: llm.url, LLM_MODEL: 'fake-model', LLM_API_KEY: KEY, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      p.stdout.on('data', (d) => (stdout += d));
      p.stderr.on('data', (d) => (stderr += d));
      const t = setTimeout(() => p.kill(), 120000);
      p.on('close', (status) => (clearTimeout(t), res({ status, stdout, stderr })));
    });
  const all = (r) => `${r.stdout}\n${r.stderr}`;
  const r0 = await cli(mkRoot(0), ['help']);
  ok('CLI: help فارسی', r0.status === 0 && r0.stdout.includes('npm run agent -- write'));
  const locked = await cli(mkRoot(2), ['write', '--topic', 'بازی‌وارسازی', '--slug', 'cli-a']);
  ok('CLI: با ۲ مقاله قفل است (خروج غیرصفر، بدون فایل)', locked.status !== 0 && all(locked).includes('قفل') && !existsSync(join(tmpRoots.at(-1), 'src/content/articles/cli-a')));
  const root = mkRoot(3);
  llm.state.requests.length = 0;
  const w = await cli(root, ['write', '--topic', 'بازی‌وارسازی در یادگیری', '--slug', 'cli-a', '--keywords', 'بازی‌وارسازی']);
  const f = join(root, 'src/content/articles/cli-a/index.md');
  const fileTxt = existsSync(f) ? readFileSync(f, 'utf8') : '';
  ok('CLI write: فایل پیش‌نویس با draft: true و generatedBy: agent و نسخهٔ اصلی در .agent', w.status === 0 && fileTxt.includes('draft: true') && fileTxt.includes('generatedBy: agent') && existsSync(join(root, '.agent/originals/cli-a.md')), all(w).slice(-300));
  const cliLinks = [...fileTxt.matchAll(/\]\((\/[a-z0-9\/-]+)\)/g)].map((m) => m[1]);
  ok('CLI write: ۳ تا ۵ لینک داخلی فقط از فهرست dist/llms-articles.json', cliLinks.length >= 3 && cliLinks.length <= 5 && cliLinks.every((l) => JSON.parse(readFileSync(dist('llms-articles.json'), 'utf8')).articles.some((a) => l === `/articles/${a.slug}/`) || l.startsWith('/projects/') || l.startsWith('/roadmaps/')), cliLinks.join(','));
  ok('CLI: کلید هرگز در خروجی چاپ نمی‌شود و مدل با هدر درست صدا زده شد', !all(w).includes(KEY) && llm.state.requests.length >= 6 && llm.state.requests.every((r) => r.auth === `Bearer ${KEY}`));
  const again = await cli(root, ['write', '--topic', 'x', '--slug', 'cli-a']);
  ok('CLI: روی فایل موجود نمی‌نویسد و فایل دست‌نخورده می‌ماند', again.status !== 0 && readFileSync(f, 'utf8') === fileTxt);
  const noKey = await cli(root, ['write', '--topic', 'x', '--slug', 'cli-b'], { LLM_API_KEY: '' });
  ok('CLI: بدون کلید خطای روشن و بدون فایل', noKey.status !== 0 && all(noKey).includes('LLM_API_KEY') && !existsSync(join(root, 'src/content/articles/cli-b')));
  const evil = await cli(root, ['write', '--topic', 'x', '--slug', 'cli-c'], { LLM_BASE_URL: 'http://evil.example.com/v1' });
  ok('CLI: آدرس http غیرمحلی رد می‌شود', evil.status !== 0 && !existsSync(join(root, 'src/content/articles/cli-c')));
  llm.state.opts.mode = 'badPlan';
  const bad = await cli(root, ['write', '--topic', 'x', '--slug', 'cli-d']);
  llm.state.opts.mode = 'ok';
  ok('CLI: طرح نامعتبر ← خروج غیرصفر و هیچ فایلی', bad.status !== 0 && !existsSync(join(root, 'src/content/articles/cli-d')) && all(bad).includes('هیچ فایلی'));
  // pair: ویرایش دستی و ثبت
  writeFileSync(f, fileTxt.replace('هر مرحله باید یک هدف روشن داشته باشد تا یادگیرنده بداند به کجا می‌رود.', 'جملهٔ دستی من.'));
  const pr = await cli(root, ['pair', 'cli-a']);
  const pf = join(root, 'src/content/voice/pairs/cli-a.json');
  ok('CLI pair: جفت لحن بعد از ویرایش ثبت شد', pr.status === 0 && existsSync(pf) && JSON.parse(readFileSync(pf, 'utf8')).added.some((s) => s.includes('جملهٔ دستی من')), all(pr).slice(-200));
  const tc = await cli(root, ['tone-check', 'cli-a']);
  ok('CLI tone-check اجرا می‌شود', tc.status === 0);
  // tone-update: بدون ترمینال تأییدکننده اعمال نمی‌شود
  const prof = readFileSync(join(root, 'src/content/voice/profile.md'), 'utf8');
  const tu = await cli(root, ['tone-update']);
  ok('CLI tone-update: diff را نشان می‌دهد ولی بدون تأیید (ترمینال نیست) پروفایل را عوض نمی‌کند و پیشنهاد را کنار می‌گذارد', tu.status === 0 && tu.stdout.includes('+ ') && readFileSync(join(root, 'src/content/voice/profile.md'), 'utf8') === prof && existsSync(join(root, '.agent/profile.proposed.md')), all(tu).slice(-300));
} finally {
  await browser?.close();
  await server?.close();
  await llm?.close();
  await fake?.close();
  for (const r of tmpRoots) rmSync(r, { recursive: true, force: true });
  cleanup([OUT]);
}
process.exit(R.done() ? 1 : 0);
