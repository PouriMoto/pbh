// تست واحد جعبه‌های راهنما (callout): تجزیه‌گر خط‌به‌خط، پلاگین remark و هم‌خوانی این دو
//   node tests/unit/callouts.mjs
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import { reporter } from '../helpers/lib.mjs';

const R = reporter();
const { ok } = R;
const out = mkdtempSync(join(tmpdir(), 'callouts-unit-'));
const bundle = async (entry, name) => {
  const outfile = join(out, name);
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent', external: ['node:*'] });
  return import(pathToFileURL(outfile).href);
};
const C = await bundle('src/lib/callouts.ts', 'callouts.mjs');
const P = await bundle('src/lib/remark-callouts.ts', 'plugin.mjs');
const proc = await createMarkdownProcessor({ remarkPlugins: [P.remarkCallouts] });
const html = async (md) => (await proc.render(md, { fileURL: new URL('file:///x/src/content/articles/t/index.md') })).code;
const throws = async (md) => {
  try {
    await html(md);
    return null;
  } catch (e) {
    return String(e.message ?? e);
  }
};

const SUMMARY = ':::summary\nاین مقاله **سه نکته** دارد و [یک پیوند](/about/) هم.\n:::';
const INFO = ':::info عنوان دلخواه\nپاراگراف اول.\n\n- مورد یک\n- مورد دو\n\nپاراگراف آخر با `کد درون‌خطی`.\n:::';
const CODE = ':::code نصب\n```bash\nnpm i\n:::\n```\n:::';
const WARN = ':::warning  \nمراقب باشید.\n:::';
const DOC = `${SUMMARY}\n\n## بخش اول\n\nمتن معمولی با ::: وسط خط و نه ابتدای خط.\n\n${INFO}\n\n${CODE}\n\n${WARN}\n\n## بخش دوم\n\n\`\`\`\n:::info\nدر fence است و جعبه نیست\n:::\n\`\`\`\n`;

// ───── تجزیه‌گر خط‌به‌خط ─────
const sp = C.splitCallouts(DOC);
ok('تجزیه‌گر: چهار جعبه با نوع و عنوان درست', JSON.stringify(sp.segments.filter((s) => s.kind === 'callout').map((s) => [s.type, s.title])) === JSON.stringify([['summary', 'خلاصه'], ['info', 'عنوان دلخواه'], ['code', 'نصب'], ['warning', 'هشدار']]), JSON.stringify(sp.issues));
ok('تجزیه‌گر: «:::» داخل fence کد جعبه نمی‌شود و خطا نمی‌دهد', sp.issues.length === 0 && sp.segments.some((s) => s.kind === 'md' && s.text.includes('در fence است')));
ok('تجزیه‌گر: بدنهٔ جعبهٔ code شامل «:::» داخل fence است', sp.segments.find((s) => s.kind === 'callout' && s.type === 'code').body.includes('npm i\n:::\n```'));
ok('extractSummary: متن ساده و بدون Markdown', C.extractSummary(DOC) === 'این مقاله سه نکته دارد و یک پیوند هم.');
ok('extractSummary: بدون جعبه null است', C.extractSummary('## تیتر\n\nمتن') === null);
ok('summaryIsFirst: فقط وقتی خلاصه اولین بلوک است', C.summaryIsFirst(DOC) && !C.summaryIsFirst(`## تیتر\n\nمتن\n\n${SUMMARY}`) && !C.summaryIsFirst('متن\n\n' + SUMMARY));
ok('countCallouts', JSON.stringify(C.countCallouts(DOC)) === JSON.stringify({ summary: 1, info: 1, warning: 1, code: 1 }));
ok('calloutsToPlain: عنوان پررنگ و محتوا نقل‌قول', C.calloutsToPlain(SUMMARY).startsWith('> **خلاصه**\n>\n> این مقاله'));
const bad = [
  ['بسته‌نشده', ':::info\nمتن'],
  ['نوع ناشناخته', ':::tip\nمتن\n:::'],
  ['تودرتو', ':::info\nالف\n:::warning\nب\n:::\n:::'],
  ['پایان بدون شروع', 'متن\n\n:::'],
  ['شروع چسبیده به متن قبلی', 'متن قبل\n:::info\nب\n:::'],
  ['متن چسبیده بعد از پایان', ':::info\nالف\n:::\nمتن بعد'],
  ['فهرست چسبیده به پایان', ':::info\n- الف\n- ب\n:::'],
];
for (const [name, md] of bad) ok(`تجزیه‌گر: ${name} خطا می‌دهد`, C.splitCallouts(md).issues.length > 0);

// ───── پلاگین remark (HTML واقعی) ─────
const h = await html(DOC);
const boxes = [...h.matchAll(/<div class="callout callout-(\w+)" role="note" aria-label="([^"]*)" data-callout="(\w+)">/g)];
ok('پلاگین: چهار جعبه با class و role=note و aria-label', boxes.length === 4 && boxes.every((m) => m[1] === m[3]), String(boxes.length));
ok('پلاگین و تجزیه‌گر هم‌خوان‌اند (ترتیب، نوع، عنوان)', JSON.stringify(boxes.map((m) => [m[1], m[2]])) === JSON.stringify(sp.segments.filter((s) => s.kind === 'callout').map((s) => [s.type, s.title])));
ok('پلاگین: عنوان پیش‌فرض و عنوان دلخواه', h.includes('<p class="callout-title">خلاصه</p>') && h.includes('<p class="callout-title">عنوان دلخواه</p>') && h.includes('<p class="callout-title">نصب</p>') && h.includes('<p class="callout-title">هشدار</p>'));
ok('پلاگین: Markdown درون جعبه رندر می‌شود (strong، پیوند، فهرست، کد درون‌خطی)', h.includes('<strong>سه نکته</strong>') && h.includes('<a href="/about/">یک پیوند</a>') && h.includes('<li>مورد یک</li>') && h.includes('<code>کد درون‌خطی</code>'));
ok('پلاگین: fence داخل جعبهٔ code حفظ می‌شود (شامل خط «:::» درون کد)', /callout-code[\s\S]*<pre class="astro-code[\s\S]*npm[\s\S]*:::[\s\S]*<\/pre>\s*<\/div>/.test(h));
ok('پلاگین: «:::» داخل fence بیرون از جعبه و وسط خط دست‌نخورده می‌ماند', h.includes('::: وسط خط') && h.includes('در fence است و جعبه نیست') && (h.match(/callout-title/g) ?? []).length === 4);
ok('پلاگین: جعبهٔ warning با شکست سطر سخت (دو فاصله) درست ساخته می‌شود', /callout-warning[\s\S]*?<p>مراقب باشید\.<\/p>/.test(h));
ok('پلاگین: متن بدون جعبه دست‌نخورده است', (await html('## تیتر\n\nمتن **ساده**.')).replace(/\s+/g, '') === '<h2id="تیتر">تیتر</h2><p>متن<strong>ساده</strong>.</p>'.replace(/\s+/g, ''));
const errs = await Promise.all(bad.map(([, md]) => throws(md)));
ok('پلاگین: بسته‌نشده/ناشناخته/تودرتو/پایان‌بی‌شروع/چسبیده همه build را متوقف می‌کنند', errs.every((e) => e && e.includes('callout')), errs.map((e) => (e ?? 'null').slice(0, 50)).join(' | '));
ok('پلاگین: پیام خطا مسیر فایل را دارد', (errs[0] ?? '').includes('articles/t/index.md'));

process.exit(R.done() ? 1 : 0);
