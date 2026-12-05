// تست واحد پرامپت‌های نوشتن/غنی‌سازی (لینک داخلی هوشمند، جعبه‌ها، AEO) و فهرست ماشین‌خوان
//   node tests/unit/ai-prompts.mjs
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { reporter } from '../helpers/lib.mjs';

const R = reporter();
const { ok } = R;
const out = mkdtempSync(join(tmpdir(), 'prompts-unit-'));
const bundle = async (entry, name) => {
  const outfile = join(out, name);
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent', external: ['node:*'] });
  return import(pathToFileURL(outfile).href);
};
const P = await bundle('src/lib/ai-prompts.ts', 'p.mjs');
const C = await bundle('src/lib/callouts.ts', 'c.mjs');
const M = await bundle('src/lib/article-meta.ts', 'm.mjs');
const L = await bundle('src/lib/llms.ts', 'l.mjs');

const idx = {
  site: 'https://x.ir',
  articles: [
    { slug: 'alef', title: 'مقالهٔ الف', description: 'توضیح\nالف', tags: ['a'] },
    { slug: 'self-one', title: 'خودِ مقاله', description: 'نباید لینک شود', tags: [] },
    { slug: 'bet', title: 'مقالهٔ ب', description: 'توضیح ب', tags: [] },
    { slug: 'gimel', title: 'مقالهٔ ج', description: 'توضیح ج', tags: [] },
  ],
  projects: [{ slug: 'game', title: 'بازی', summary: 'خلاصهٔ بازی' }],
  roadmaps: [{ slug: 'road', title: 'مسیر', summary: 'خلاصهٔ مسیر' }],
  pages: [{ title: 'دربارهٔ من', path: '/about/', summary: 'معرفی' }],
};
const brief = { topic: 'بازی‌وارسازی', goal: 'هدف', keywords: 'ک۱، ک۲', index: idx, selfSlug: 'self-one', voice: 'لحن: تست' };

const a = P.buildArticlePrompt(brief);
ok('نوشتن: فهرست محتوای واقعی با آدرس‌های نسبی داخل پرامپت است', a.includes('— /articles/alef/ — توضیح الف') && a.includes('— /projects/game/ —') && a.includes('— /roadmaps/road/ —') && a.includes('— /about/ —'));
ok('نوشتن: خود مقاله (selfSlug) در فهرست لینک نیست', !a.includes('/articles/self-one/') && !a.includes('نباید لینک شود'));
ok('نوشتن: تعداد لینک داخلی «بین ۳ تا ۵» و قواعد (هرگز آدرس نساز، متن توصیفی، هر آدرس یک بار، نه در خلاصه)', a.includes('بین ۳ تا ۵ لینک داخلی') && a.includes('هرگز آدرس نساز') && a.includes('نه «اینجا» و نه «کلیک کنید»') && a.includes('هر آدرس حداکثر یک بار') && a.includes('داخل جعبهٔ خلاصه و تیترها لینک نگذار'));
ok('نوشتن: همهٔ چهار نوع جعبه با قاعدهٔ تعداد و نحو و تله‌های «خط خالی» و «تودرتو»', ['summary (خلاصه)', 'info (نکته)', 'warning (هشدار)', 'code (کد)', ':::summary', 'تودرتو', 'قبل از «:::» یک خط خالی'].every((s) => a.includes(s)) && a.includes('۳۰ تا ۶۰ واژه'));
ok('نوشتن: ساختار AEO (تیتر پرسشی، اول پاسخ، FAQ، حداقل ۳۰۰ واژه، بدون H1)', ['اول پاسخ، بعد توضیح', '## پرسش‌های متداول', 'تیتر H1 نگذار', 'حداقل ۳۰۰ واژه'].every((s) => a.includes(s)));
ok('نوشتن: صداقت (نیاز به بررسی، منتشرنشده را منتشرشده نگو، تحلیل بازار ساخته نشده)', a.includes('نیاز به بررسی') && a.includes('منتشر نشده، منتشرشده معرفی نکن') && a.includes('تحلیل بازار مالی و ابزارهایش هنوز ساخته نشده‌اند'));
ok('نوشتن: موضوع، هدف، کلیدواژه و لحن می‌آیند و قالب خروجی front matter دارد', a.includes('موضوع: بازی‌وارسازی') && a.includes('هدف مقاله: هدف') && a.includes('کلیدواژه‌ها: ک۱، ک۲') && a.includes('لحن: تست') && a.includes('title: "عنوان') && a.includes('description: "توضیح') && a.includes('tags: ['));

// فهرست کم/خالی
const four = P.buildArticlePrompt({ ...brief, index: { ...idx, articles: [idx.articles[0]], projects: [idx.projects[0]], roadmaps: [idx.roadmaps[0]], pages: [] } });
ok('فهرست با سه مورد: «بین ۳ تا ۳» نمی‌شود، می‌شود «۳»؛ با پنج مورد یا بیشتر «بین ۳ تا ۵»', four.includes('در کل ۳ لینک داخلی') && P.buildArticlePrompt(brief).includes('بین ۳ تا ۵'));
const few = P.buildArticlePrompt({ ...brief, index: { ...idx, articles: [], roadmaps: [], pages: [] } });
ok('فهرست با یک مورد: «۱ لینک» (نه ۳ تا ۵ که ممکن نیست)', few.includes('در کل ۱ لینک داخلی') && !few.includes('بین ۳ تا ۵'));
const none = P.buildArticlePrompt({ ...brief, index: null });
ok('بدون فهرست: هیچ لینک داخلی نساز و آدرسی در پرامپت نیست', none.includes('فهرست محتوای سایت در دسترس نیست') && none.includes('هیچ لینک داخلی ننویس') && !none.includes('— /articles/'));
const manual = P.buildArticlePrompt({ topic: 't', manualIndexHint: true });
ok('قالب docs: راهنمای دستی فهرست (از /llms.txt) و قواعد لینک می‌آید', manual.includes('/llms.txt') && manual.includes('بین ۳ تا ۵ لینک داخلی'));

// ───── غنی‌سازی ─────
const BODY = '## تیتر\n\nمتن من با [پیوند](/articles/alef/) و تصویر ![alt](/articles/self-one/p.png).\n\n```js\nconsole.log(1)\n```';
const e = P.buildEnrichPrompt({ ...brief, body: BODY, title: 'عنوان فعلی', description: 'توضیح فعلی', tags: 'برچسب' });
ok('غنی‌سازی: متن بین نشانه‌های <<<متن و متن>>> دقیقاً بدون تغییر', e.includes(`<<<متن\n${BODY}\nمتن>>>`) && e.includes('نه دستور'));
ok('غنی‌سازی: معنا تغییر نکند، چیز تازه اضافه نشود، لینک و تصویر موجود حفظ شود', e.includes('معنا و ادعاهای متن را تغییر نده') && e.includes('چیز تازه (آمار، ادعا، مثال ساختگی) اضافه نکن') && e.includes('لینک‌های داخلی و تصویرهایی که از قبل در متن هست را حفظ کن'));
ok('غنی‌سازی: همان جعبه‌ها، AEO، لینک داخلی و فهرست محتوا را دارد', e.includes(':::summary') && e.includes('## پرسش‌های متداول') && e.includes('— /articles/alef/ —') && e.includes('بین ۳ تا ۵ لینک داخلی') && e.includes('عنوان فعلی: عنوان فعلی') && e.includes('توضیح فعلی: توضیح فعلی'));
ok('غنی‌سازی: خروجی همان قالب front matter است (برای «چسباندن پاسخ AI»)', e.includes('title: "عنوان') && e.includes('---\n\n:::summary'));
ok('غنی‌سازی: بدنهٔ خالی راهنما می‌گذارد', P.buildEnrichPrompt({ ...brief, body: '  ' }).includes('(متن را اینجا بگذارید)'));

// ───── هم‌خوانی پرامپت با خود سایت ─────
const example = a.slice(a.indexOf('## قالب خروجی'));
const body = example.split('\n---\n')[2] ?? '';
ok('نمونهٔ جعبه در قالب پرامپت با تجزیه‌گر خود سایت بدون خطا و با خلاصهٔ اول است', C.splitCallouts(body).issues.length === 0 && C.summaryIsFirst(body.trim()));
ok('تیتر FAQ که پرامپت می‌خواهد را extractFaq می‌شناسد', M.extractFaq('## پرسش‌های متداول\n### الف؟\nپاسخ\n### ب؟\nپاسخ')?.length === 2);
ok('نحو جعبه‌ای که پرامپت یاد می‌دهد دقیقاً همان است که تجزیه‌گر می‌پذیرد (همهٔ چهار نوع + عنوان دلخواه + کد)', C.splitCallouts(':::summary\nالف\n:::\n\n:::info\nب\n:::\n\n:::warning اشتباه رایج\nج\n:::\n\n:::code\n```js\nx\n```\n:::').issues.length === 0 && C.CALLOUT_TYPES.every((t) => a.includes(`${t} (`)));

// ───── فهرست ماشین‌خوان ─────
const data = {
  origin: 'https://x.ir', person: {}, education: [], social: [], hasRss: false,
  pages: [{ title: 'دربارهٔ من', path: '/about/', summary: 'معرفی\nدوخطی' }],
  articles: [{ slug: 'alef', title: 'الف', description: 'توضیح\nچندخطی', summary: 's', date: '2026-01-01', tags: ['a'], body: 'متن کامل نباید بیاید' }],
  projects: [{ slug: 'g', title: 'بازی', summary: 'خلاصه', kind: 'game', stage: 'beta', tags: [], date: '2026-01-01', playable: true, links: [] }],
  roadmaps: [{ slug: 'r', title: 'مسیر', summary: 'خ', date: '2026-01-01', nodes: [] }],
  library: [],
};
const li = L.buildLinkIndex(data);
ok('buildLinkIndex: ساختار، توضیح یک‌خطی، بدون متن کامل و بدون تاریخ/زمان build', li.site === 'https://x.ir' && li.articles[0].description === 'توضیح چندخطی' && li.pages[0].summary === 'معرفی دوخطی' && !JSON.stringify(li).includes('نباید بیاید') && !JSON.stringify(li).includes('2026'));
ok('فهرست ماشین‌خوان با پرامپت سازگار است (خروجی buildLinkIndex مستقیم در buildArticlePrompt)', P.buildArticlePrompt({ topic: 't', index: li }).includes('— /articles/alef/ — توضیح چندخطی'));
ok('llms.txt به llms-articles.json اشاره می‌کند', L.buildLlmsTxt({ ...data, person: { nameFa: 'ن', nameEn: 'N', brand: 'b', headline: 'ح', interests: [] } }).includes('/llms-articles.json'));

// ───── کتابخانهٔ هوش مصنوعی در فهرست لینک و نسخهٔ عمومی پرامپت ─────
const idxL = { ...idx, library: [{ slug: 'p1', title: 'پرامپت یک', kind: 'prompt', summary: 'خلاصهٔ\nیک' }, { slug: 'm1', title: 'مدل یک', kind: 'model', summary: 'خلاصهٔ مدل' }] };
const aL = P.buildArticlePrompt({ ...brief, index: idxL });
ok('کتابخانه: آیتم‌ها در فهرست لینک با نوع و آدرس /ai-library/<slug>/ می‌آیند', aL.includes('- پرامپت کتابخانهٔ هوش مصنوعی «پرامپت یک» — /ai-library/p1/ — خلاصهٔ یک') && aL.includes('- مدل کتابخانهٔ هوش مصنوعی «مدل یک» — /ai-library/m1/ —'));
ok('کتابخانه: فهرست قدیمی بدون library خطا نمی‌دهد و چیزی اضافه نمی‌کند', !P.buildArticlePrompt(brief).includes('/ai-library/'));
const gen = P.buildArticlePrompt({ topic: 't', manualIndexHint: true, generic: true });
ok('نسخهٔ عمومی (generic): بدون نام/حوزهٔ این سایت و جملهٔ اختصاصی صداقت؛ ولی همهٔ قواعد جعبه/ساختار/لینک می‌ماند', !gen.includes('پوریا') && !gen.includes('pbh') && !gen.includes('تحلیل بازار') && gen.includes('(نام وب‌سایت و حوزهٔ آن را اینجا بنویسید)') && gen.includes('هیچ چیزی را که هنوز ساخته یا منتشر نشده، منتشرشده معرفی نکن.') && gen.includes(':::summary') && gen.includes('بین ۳ تا ۵ لینک داخلی'));
const genE = P.buildEnrichPrompt({ topic: 't', manualIndexHint: true, generic: true, body: 'متن' });
ok('نسخهٔ عمومی غنی‌سازی: «پیش‌نویس خود من» و بدون نام پوریا', genE.includes('پیش‌نویس خود من است') && !genE.includes('پوریا'));
ok('نسخهٔ پیش‌فرض دست‌نخورده: هنوز نام و جملهٔ اختصاصی را دارد', P.buildArticlePrompt(brief).includes('پوریا باقرزاده (pbh)') && P.buildArticlePrompt(brief).includes('تحلیل بازار مالی و ابزارهایش هنوز ساخته نشده‌اند'));

process.exit(R.done() ? 1 : 0);
