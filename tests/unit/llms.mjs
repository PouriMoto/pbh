// تست واحد سازندهٔ llms.txt / llms-full.txt و استخراج FAQ و خلاصه
//   node tests/unit/llms.mjs
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { reporter } from '../helpers/lib.mjs';

const R = reporter();
const { ok } = R;
const out = mkdtempSync(join(tmpdir(), 'llms-unit-'));
const bundle = async (entry, name) => {
  const outfile = join(out, name);
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent', external: ['node:*'] });
  return import(pathToFileURL(outfile).href);
};
const L = await bundle('src/lib/llms.ts', 'llms.mjs');
const M = await bundle('src/lib/article-meta.ts', 'meta.mjs');

const BODY = [
  ':::summary',
  'خلاصهٔ مقاله با [پیوند](/about/).',
  ':::',
  '',
  '## بخش اول',
  '',
  'متن و [مقالهٔ دیگر](/articles/b/) و [بیرونی](https://example.org/x) و ![تصویر](/articles/a/pic.png).',
  '',
  '```bash',
  '# این کامنت است نه تیتر',
  'echo "[x](/y)"',
  '```',
  '',
  '### زیربخش',
  '',
  ':::warning',
  'مراقب باش.',
  ':::',
].join('\n');

const data = (over = {}) => ({
  origin: 'https://x.ir',
  person: { nameFa: 'نام', nameEn: 'Name', brand: 'nm', headline: 'حوزهٔ کار', interests: ['الف', 'ب'] },
  education: [{ institution: 'دانشگاه', degree: 'کارشناسی', field: 'مواد' }],
  social: [{ label: 'تلگرام', url: 'https://t.me/x' }],
  pages: [{ title: 'دربارهٔ من', path: '/about/', summary: 'معرفی\nدو خطی' }],
  articles: [{ slug: 'a', title: 'مقالهٔ الف', description: 'توضیح\nچندخطی', summary: 'خلاصهٔ مقاله', date: '2026-10-01T00:00:00.000Z', updated: '2026-11-02T00:00:00.000Z', tags: ['t1', 't2'], body: BODY }],
  projects: [{ slug: 'g', title: 'بازی', summary: 'خلاصهٔ بازی', kind: 'game', stage: 'beta', tags: ['x'], date: '2026-09-01T00:00:00.000Z', playable: true, links: [{ label: 'کد', url: 'https://github.com/x' }] }],
  library: [],
  roadmaps: [{ slug: 'r', title: 'مسیر', summary: 'خلاصهٔ مسیر', date: '2026-08-01', nodes: [{ depth: 1, title: 'ریشه', status: 'published' }, { depth: 2, title: 'فرزند', summary: 'توضیح گره', status: 'planned' }, { depth: 2, title: 'دیگر', status: 'writing' }] }],
  hasRss: true,
  ...over,
});

// ───── llms.txt ─────
const t = L.buildLlmsTxt(data());
const lines = t.split('\n');
ok('llms.txt: H1 اول، سپس نقل‌قول خلاصه (قالب llmstxt.org)', lines[0].startsWith('# Name (nm)') && lines[2].startsWith('> ') && lines[2].includes('حوزهٔ کار'));
const heads = lines.filter((l) => l.startsWith('## '));
ok('llms.txt: ترتیب بخش‌ها', heads.join('|') === '## دربارهٔ این سایت|## صفحه‌ها|## مقاله‌ها|## پروژه‌ها|## مسیرهای یادگیری|## Optional', heads.join('|'));
ok('llms.txt: آخرین به‌روزرسانی از تاریخ خود محتوا (updated مقاله) است نه زمان build', lines[2].includes('آخرین به‌روزرسانی محتوا: 2026-11-02'));
ok('llms.txt: همهٔ پیوندها مطلق‌اند (هیچ ](/ نسبی نیست)', !t.includes('](/') && t.includes('](https://x.ir/articles/a/)') && t.includes('](https://x.ir/projects/g/)') && t.includes('](https://x.ir/roadmaps/r/)'));
ok('llms.txt: توضیح چندخطی یک‌خطی می‌شود و تاریخ مقاله می‌آید', t.includes('- [مقالهٔ الف](https://x.ir/articles/a/): توضیح چندخطی (2026-11-02)') && t.includes('معرفی دو خطی'));
ok('llms.txt: پروژه با نوع و وضعیت', t.includes('بازی، آزمایشی؛ خلاصهٔ بازی'));
ok('llms.txt: جمله‌ٔ صداقت دربارهٔ تحلیل بازار هست', t.includes('تحلیل بازار مالی و ابزارهای آن هنوز ساخته نشده‌اند'));
ok('llms.txt: ایمیل نمی‌آید', !/@/.test(t));
ok('llms.txt: Optional شامل llms-full، sitemap و RSS', t.includes('](https://x.ir/llms-full.txt)') && t.includes('](https://x.ir/sitemap-index.xml)') && t.includes('](https://x.ir/rss.xml)'));
const t2 = L.buildLlmsTxt(data({ articles: [], projects: [], roadmaps: [], hasRss: false }));
ok('llms.txt: بخش خالی اصلاً نمی‌آید و RSS بدون مقاله نیست', !t2.includes('## مقاله‌ها') && !t2.includes('## پروژه‌ها') && !t2.includes('## مسیرهای') && !t2.includes('rss.xml') && t2.includes('## صفحه‌ها'));
ok('llms.txt: بدون هیچ تاریخی جملهٔ «آخرین به‌روزرسانی» نمی‌آید', !t2.includes('آخرین به‌روزرسانی'));

// ───── llms-full.txt ─────
const f = L.buildLlmsFull(data());
ok('llms-full: متن کامل و جعبه‌ها به نقل‌قول تبدیل شده‌اند و «:::» ندارد', f.includes('> **خلاصه**\n>\n> خلاصهٔ مقاله با [پیوند](https://x.ir/about/).') && f.includes('> **هشدار**') && !f.includes(':::'));
ok('llms-full: سطح تیترهای متن زیر تیتر مقاله می‌رود (## → ####، ### → #####)', f.includes('\n#### بخش اول\n') && f.includes('\n##### زیربخش\n') && f.includes('\n### مقالهٔ الف\n'));
ok('llms-full: پیوند نسبی مطلق شد ولی بیرونی و تصویر درست‌اند', f.includes('](https://x.ir/articles/b/)') && f.includes('](https://example.org/x)') && f.includes('![تصویر](https://x.ir/articles/a/pic.png)'));
ok('llms-full: داخل fence کد هیچ تغییری نمی‌کند (کامنت # و پیوند نسبی)', f.includes('```bash\n# این کامنت است نه تیتر\necho "[x](/y)"\n```'));
ok('llms-full: فراداده (آدرس، تاریخ، به‌روزرسانی، برچسب، توضیح)', f.includes('- آدرس: https://x.ir/articles/a/') && f.includes('- تاریخ انتشار: 2026-10-01؛ به‌روزرسانی: 2026-11-02') && f.includes('- برچسب‌ها: t1، t2') && f.includes('- توضیح: توضیح چندخطی'));
ok('llms-full: پروژه (اجرای مستقیم و پیوندها) و مسیر با وضعیت صادقانهٔ گره‌ها', f.includes('- اجرای مستقیم در مرورگر: https://x.ir/play/g/') && f.includes('- کد: https://github.com/x') && f.includes('- ریشه [منتشرشده]') && f.includes('  - فرزند [برنامه‌ریزی‌شده؛ هنوز منتشر نشده]: توضیح گره') && f.includes('  - دیگر [در حال نوشتن؛ هنوز منتشر نشده]'));
ok('llms-full: دربارهٔ صاحب سایت (تحصیلات، پروفایل) بدون ایمیل و بدون سه خط خالی پیاپی', f.includes('تحصیلات: کارشناسی مواد، دانشگاه') && f.includes('- تلگرام: https://t.me/x') && !/@/.test(f) && !/\n\n\n/.test(f) && f.endsWith('\n'));

// ───── ابزارهای کمکی ─────
ok('absolutize: // و https دست‌نخورده', L.absolutize('[a](//cdn.x/y) [b](https://q.ir/z) [c](/p)', 'https://x.ir') === '[a](//cdn.x/y) [b](https://q.ir/z) [c](https://x.ir/p)');
ok('shiftHeadings: سقف ۶ و «#» بدون فاصله تیتر نیست', L.shiftHeadings('#### الف\n#هشتگ', 3) === '###### الف\n#هشتگ');

// ───── FAQ ─────
const FAQ = '## مقدمه\n\nمتن\n\n## پرسش‌های متداول\n\n### الف چیست؟\n\nجواب **الف** با [پیوند](/x).\n\nبند دوم.\n\n### ب چیست؟\n\n:::info\nجواب ب\n:::\n\n## جمع‌بندی\n\n### این پرسش نیست؟\n\nمتن';
const faq = M.extractFaq(FAQ);
ok('extractFaq: فقط زیر تیتر پرسش‌های متداول و تا تیتر ## بعدی', faq?.length === 2 && faq[0].q === 'الف چیست؟' && faq[1].q === 'ب چیست؟');
ok('extractFaq: پاسخ متن ساده است (بدون Markdown)، بندها به‌هم می‌چسبند، callout باز می‌شود', faq[0].a === 'جواب الف با پیوند. بند دوم.' && faq[1].a === 'جواب ب');
ok('extractFaq: واریانت‌های تیتر (سوالات متداول، سؤال‌های رایج)', M.extractFaq('## سوالات متداول\n### الف؟\nپ\n### ب؟\nپ')?.length === 2 && M.extractFaq('## سؤال‌های رایج\n### الف؟\nپ\n### ب؟\nپ')?.length === 2);
ok('extractFaq: کمتر از دو جفت یا بدون بخش: null (چیزی ساخته نمی‌شود)', M.extractFaq('## پرسش‌های متداول\n### الف؟\nپ') === null && M.extractFaq('## مقدمه\n### الف؟\nپ\n### ب؟\nپ') === null);
ok('extractFaq: تیتر داخل fence کد نادیده گرفته می‌شود', M.extractFaq('## پرسش‌های متداول\n```\n### الف؟\n```\n### ب؟\nپ') === null);
ok('plainWordCount: نشانه‌ها و خط‌های ::: شمرده نمی‌شوند', M.plainWordCount(':::info\nیک دو **سه**\n:::') === 3);

// ───── کتابخانهٔ هوش مصنوعی ─────
const LIB = [
  { slug: 'p1', title: 'پرامپت یک', kind: 'prompt', summary: 'خلاصهٔ\nپرامپت', tags: ['t'], date: '2026-11-14T00:00:00.000Z', updated: '2026-11-20T00:00:00.000Z', generatedBy: 'agent', variables: ['موضوع', 'مخاطب'], text: 'خط اول\n```js\nx\n```\nخط آخر\n\n', body: ':::summary\nخلاصهٔ توضیح با [پیوند](/about/).\n:::\n\n## چطور؟\n\nمتن.' },
  { slug: 'm1', title: 'مدل یک', kind: 'model', summary: 'خلاصهٔ مدل', tags: [], date: '2026-11-10', generatedBy: 'human', variables: [], model: { url: 'https://huggingface.co/x/y', provider: 'سازنده', family: 'vision', license: 'mit', size: '1B' }, body: '' },
];
const tl = L.buildLlmsTxt(data({ library: LIB }));
ok('llms.txt: بخش کتابخانه بعد از پروژه‌ها با نوع و نشان AI و آدرس مطلق', tl.split('\n').filter((l) => l.startsWith('## ')).join('|') === '## دربارهٔ این سایت|## صفحه‌ها|## مقاله‌ها|## پروژه‌ها|## کتابخانهٔ هوش مصنوعی|## مسیرهای یادگیری|## Optional' && tl.includes('- [پرامپت یک](https://x.ir/ai-library/p1/): پرامپت (تولیدشده با کمک هوش مصنوعی)؛ خلاصهٔ پرامپت') && tl.includes('- [مدل یک](https://x.ir/ai-library/m1/): مدل؛ خلاصهٔ مدل'));
ok('llms.txt: آخرین به‌روزرسانی شامل تاریخ آیتم‌های کتابخانه هم می‌شود', tl.includes('آخرین به‌روزرسانی محتوا: 2026-11-20'));
ok('llms.txt: بدون کتابخانه بخشش نمی‌آید', !L.buildLlmsTxt(data()).includes('## کتابخانهٔ هوش مصنوعی'));
const fl = L.buildLlmsFull(data({ library: LIB }));
ok('llms-full: متن قابل کپی در fence با طول بیشتر از بیشینهٔ ``` داخل متن، بدون خط خالی ابتدا/انتها', fl.includes('````text\nخط اول\n```js\nx\n```\nخط آخر\n````'));
ok('llms-full: فراداده (جاهای خالی، نشان AI) و توضیح Markdown با جعبه به نقل‌قول و تیتر پایین‌تر و پیوند مطلق', fl.includes('- جاهای خالی: موضوع، مخاطب') && fl.includes('- تولیدشده با کمک هوش مصنوعی؛ پیش از اتکا بازبینی شود') && fl.includes('> **خلاصه**\n>\n> خلاصهٔ توضیح با [پیوند](https://x.ir/about/).') && fl.includes('\n#### چطور؟\n'));
ok('llms-full: مدل با منبع اصلی، مشخصات و جملهٔ «نگه نمی‌دارد»؛ بدون fence متن', fl.includes('- منبع اصلی: https://huggingface.co/x/y') && fl.includes('- نوع مدل: مدل تصویری؛ ارائه‌دهنده: سازنده؛ مجوز: mit؛ اندازه: 1B') && fl.includes('- این سایت مدل را نگه نمی‌دارد؛ فقط معرفی است.') && (fl.match(/````text/g) ?? []).length === 1);
const li2 = L.buildLinkIndex(data({ library: LIB }));
ok('buildLinkIndex: library با نوع و خلاصهٔ یک‌خطی و بدون text/body', li2.library.length === 2 && li2.library[0].summary === 'خلاصهٔ پرامپت' && li2.library[0].kind === 'prompt' && !JSON.stringify(li2.library).includes('خط اول'));

process.exit(R.done() ? 1 : 0);
