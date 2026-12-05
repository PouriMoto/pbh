// تست واحد فایل کتابخانهٔ AI: رفت‌وبرگشت بایت‌به‌بایت با حالت‌های سخت، قواعد، رمزهای داخل متن، لینک داخلی
//   node tests/unit/library-file.mjs
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { reporter } from '../helpers/lib.mjs';

const R = reporter();
const { ok } = R;
const out = mkdtempSync(join(tmpdir(), 'lib-unit-'));
const bundle = async (entry, name) => {
  const outfile = join(out, name);
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent', external: ['node:*'] });
  return import(pathToFileURL(outfile).href);
};
const L = await bundle('src/lib/library-file.ts', 'l.mjs');
const K = await bundle('src/lib/links-check.ts', 'k.mjs');

const base = (o = {}) => ({ ...L.emptyLibrary(), kind: 'prompt', title: 'پرامپت آزمایشی', slug: 'zz-test', summary: 'یک خلاصهٔ آزمایشی به اندازهٔ کافی.', date: '2026-11-29', tags: ['آزمون'], text: 'متن آزمایشی که بیش از سی نویسه است، برای اعتبارسنجی.', body: ':::summary\nتوضیح.\n:::', ...o });
const norm = (t) => t.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
const rt = (text) => L.parseLibraryFile(L.buildLibraryFile(base({ text }))).text;

// ───── ۱) رفت‌وبرگشت متن قابل کپی ─────
const cases = {
  'ساده': 'متن ساده\nخط دوم',
  'تورفتگی اول متن': '  شروع با دو فاصله\n    چهار فاصله\nپایان',
  'خط خالی اول': '\n\nبعد از دو خط خالی، متنی که کافی است تا از سی نویسه بگذرد',
  'فاصله‌دار خالی اول': '   \nخط واقعی که طولانی است و از سی نویسه می‌گذرد برای تست',
  'خط ::: و ---': ':::summary\nداخل جعبه\n:::\n---\n...\nپایان متن آزمایشی',
  'fence کد': 'قبل\n```js\nconst a = 1;\n```\nبعد از بلوک کد برای طول کافی',
  'تب': 'ستون\tیک\n\tتورفته با تب\nپایان خط با تب\t',
  'emoji و ZWNJ': 'سلام 😀 می‌خواهم 🚀 با نیم‌فاصله و ارقام ۱۲۳\nخط بعد',
  'کولن و آکولاد و # ': 'key: value\n- آیتم\n# عنوان نه کامنت\n{ "a": [1, 2] }\n"نقل" و \'تک\' و | و > و & و * و !',
  'خط فقط فاصله وسط': 'بالا\n      \nپایین متن آزمایشی طولانی',
  'پایان با فاصله': 'خط آخر با دو فاصله  ',
  'CRLF': 'خط یک\r\nخط دو\r\nخط سه برای طول',
  'یک خط بلند': 'الف'.repeat(900),
  'خالی بین بندها': 'بند اول\n\n\n\nبند دوم بعد از سه خط خالی',
};
for (const [name, text] of Object.entries(cases)) ok(`رفت‌وبرگشت متن: ${name}`, rt(text) === norm(text));
ok('پایان‌های خط انتهای متن حذف می‌شود (قرارداد `|-`)', rt('متن\n\n\n') === 'متن');
const header = (t) => L.buildLibraryFile(base({ text: t })).split('\n').find((l) => l.startsWith('text:'));
ok('متن ساده: `|-`', header('ساده\nدو') === 'text: |-');
ok('فاصلهٔ اول متن: `|2-`', header('  فاصله\nدو') === 'text: |2-');
ok('خط خالی اول: `|2-`', header('\nبعد\nدو') === 'text: |2-');

// ───── ۲) ساختار فایل و رفت‌وبرگشت کل فرم ─────
const f1 = base({ variables: ['موضوع', 'مخاطب'], published: false, generatedBy: 'agent', body: ':::summary\nخلاصه\n:::\n\n## بخش\nمتن' });
const p1 = L.parseLibraryFile(L.buildLibraryFile(f1));
ok('پرامپت: همهٔ فیلدها برمی‌گردد', p1.title === f1.title && p1.kind === 'prompt' && p1.summary === f1.summary && p1.date === '2026-11-29' && p1.published === false && p1.generatedBy === 'agent' && JSON.stringify(p1.tags) === '["آزمون"]' && JSON.stringify(p1.variables) === JSON.stringify(f1.variables) && p1.body === f1.body);
const fm = base({ kind: 'model', text: '', body: '', model: { url: 'https://huggingface.co/x/y', provider: 'ساز', family: 'vision', license: 'MIT', size: '7B' } });
const pm = L.parseLibraryFile(L.buildLibraryFile(fm));
ok('مدل: فقط model نوشته می‌شود (بدون text) و برمی‌گردد', pm.kind === 'model' && pm.model.url === 'https://huggingface.co/x/y' && pm.model.family === 'vision' && pm.model.size === '7B' && !L.buildLibraryFile(fm).includes('text:'));
ok('فایل خراب → null', L.parseLibraryFile('بدون front matter') === null && L.parseLibraryFile('---\n: : [\n---\n') === null);
ok('فایل‌های موجود پروژه خوانده می‌شوند (text با `|`)', L.parseLibraryFile('---\ntitle: "الف ب ج"\nkind: prompt\nsummary: "خلاصه‌ای بلند"\ndate: 2026-11-14\ntext: |\n  خط یک\n  خط دو\n---\nبدنه\n').text === 'خط یک\nخط دو\n');

// ───── ۳) قواعد ─────
const ctx = { existingSlugs: ['taken'], editing: false, index: null };
const errs = (f, c = ctx) => L.validateLibrary(f, c).filter((i) => i.level === 'error').map((i) => i.id);
const warns = (f, c = ctx) => L.validateLibrary(f, c).filter((i) => i.level === 'warn').map((i) => i.id);
ok('فرم سالم: بدون خطا', errs(base()).length === 0);
ok('عنوان کوتاه', errs(base({ title: 'ab' })).includes('title'));
ok('slug نامعتبر', errs(base({ slug: 'Bad Slug' })).includes('slug'));
ok('slug تکراری (جدید) خطا، در ویرایش خطا نیست', errs(base({ slug: 'taken' })).includes('slug-dup') && !errs(base({ slug: 'taken' }), { ...ctx, editing: true }).includes('slug-dup'));
ok('slug «example» رزرو است', errs(base({ slug: 'example' })).includes('slug'));
ok('خلاصهٔ کوتاه و بلند', errs(base({ summary: 'کوتاه' })).includes('summary') && errs(base({ summary: 'ا'.repeat(201) })).includes('summary'));
ok('متن قابل کپی کوتاه: خطا', errs(base({ text: 'کوتاه' })).includes('text'));
ok('مدل: آدرس http یا نامعتبر خطا، https درست', errs(base({ kind: 'model', model: { ...L.emptyModel(), url: 'http://x.com/m' } })).includes('model-url') && errs(base({ kind: 'model', model: { ...L.emptyModel(), url: 'نه' } })).includes('model-url') && !errs(base({ kind: 'model', model: { ...L.emptyModel(), url: 'https://x.com/m' } })).includes('model-url'));
ok('نویسهٔ کنترلی: خطا', errs(base({ text: 'متن با کنترل \u0007 نامرئی که از سی نویسه می‌گذرد' })).includes('ctrl'));
ok('جعبهٔ خراب در توضیح: خطا', errs(base({ body: ':::summary\nبدون پایان' })).includes('callout'));
ok('بدون :::summary: هشدار', warns(base({ body: 'فقط یک بند' })).includes('no-summary') && !warns(base()).includes('no-summary'));

// رمز و توکن
const fake = {
  ghp: 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8',
  pat: 'github_pat_' + '11ABCDEFG0abcdefghijklmnopqrstuv',
  sk: 'sk-' + 'proj-abcdefghijklmnopqrstuvwxyz0123456789',
  aws: 'AKIA' + 'ABCDEFGHIJKLMNOP',
  jwt: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnopqrstuvwx',
  bearer: 'Bearer ' + 'abcdefghijklmnopqrstuvwxyz0123456789',
  pk: '-----BEGIN ' + 'RSA PRIVATE KEY-----',
  gen: 'api_key = "' + 'abcd1234efgh5678ijkl' + '"',
};
for (const [k, v] of Object.entries(fake)) {
  const f = base({ text: `پرامپت با مقدار ${v} داخل متن که طولانی است` });
  const issues = L.validateLibrary(f, ctx);
  const sec = issues.filter((i) => i.id === 'secret');
  const leaked = sec.some((i) => i.msg.includes(v) || i.msg.includes(v.slice(4, 20)));
  ok(`رمز نوع ${k}: خطا و پیام فقط نوع را می‌گوید، نه خود رمز`, sec.length >= 1 && !leaked);
}
ok('رمز در توضیح/خلاصه هم گرفته می‌شود', errs(base({ body: `کلید ${fake.ghp}` })).includes('secret') && errs(base({ summary: `خلاصه با ${fake.sk} داخل` })).includes('secret'));
ok('متن عادی مثل «api_key: (کلید شما)» رمز حساب نمی‌شود', !errs(base({ text: 'در تنظیمات api_key: (کلید خودتان را اینجا بگذارید) را پر کنید و ادامه دهید' })).includes('secret'));
ok('findSecrets خروجی فقط نام نوع است', L.findSecrets(fake.ghp).every((n) => !n.includes('ghp_')));

// اطلاعات شخصی
ok('ایمیل و موبایل: هشدار (نه خطا)', warns(base({ text: 'تماس: someone@example.com و برای تست طولانی‌تر شدن متن' })).includes('email') && warns(base({ text: 'موبایل ۰۹۱۲۳۴۵۶۷۸۹ برای تست و طولانی‌تر شدن متن آزمایشی' })).includes('phone') && !errs(base({ text: 'تماس: someone@example.com و برای تست طولانی‌تر شدن متن' })).length);

// ───── ۴) لینک داخلی ─────
const idx = { site: 'x', articles: [{ slug: 'real', title: 't', description: 'd', tags: [] }], projects: [], roadmaps: [], pages: [], library: [{ slug: 'lib-a', title: 't', kind: 'prompt', summary: 's' }] };
const cx = { ...ctx, index: idx };
ok('لینک به مقالهٔ موجود: هشدار ندارد', !warns(base({ body: ':::summary\nx\n:::\n[الف](/articles/real/)' }), cx).includes('internal-broken'));
ok('لینک به مقالهٔ ناموجود: هشدار', warns(base({ body: ':::summary\nx\n:::\n[الف](/articles/nope/)' }), cx).includes('internal-broken'));
ok('لینک به خود آیتم: هشدار', warns(base({ slug: 'zz-test', body: ':::summary\nx\n:::\n[الف](/ai-library/zz-test/)' }), cx).includes('internal-broken'));
ok('links-check: آدرس کامل دامنه به مسیر تبدیل می‌شود', JSON.stringify(K.extractInternalLinks('[a](https://ashimweb.ir/articles/real/) و ![i](/x.png)')) === '["/articles/real/"]');
ok('links-check: تکراری', K.hasDuplicateLinks(['/a/', '/a/#x']) && !K.hasDuplicateLinks(['/a/', '/b/']));

process.exit(R.done() ? 1 : 0);
