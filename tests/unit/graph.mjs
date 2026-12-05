// تست واحد منطق گراف (schema، چیدمان، شبکه) بدون مرورگر؛ با esbuild باندل می‌شود.
//   node tests/graph-unit.mjs
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { reporter } from '../helpers/lib.mjs';

const R = reporter();
const { ok } = R;
const out = mkdtempSync(join(tmpdir(), 'graph-unit-'));
const bundle = async (entry, name) => {
  const outfile = join(out, name);
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent', external: ['node:*'] });
  return import(pathToFileURL(outfile).href);
};
const S = await bundle('src/lib/graph/schema.ts', 'schema.mjs');
const Lm = await bundle('src/lib/graph/layout.ts', 'layout.mjs');
const N = await bundle('src/lib/graph/network.ts', 'network.mjs');

const ctx = {
  articles: new Map([['pub', { draft: false }], ['dr', { draft: true }]]),
  projects: new Map([['game', { published: true }], ['hid', { published: false }]]),
};
const base = () => ({ title: 'مسیر', summary: 'خلاصهٔ مسیر آزمایشی برای تست.', date: '2026-10-26', nodes: [{ id: 'a', title: 'الف' }] });
const errs = (rm, slug = 'ok-slug') => S.validateRoadmap(slug, rm, ctx).filter((p) => p.level === 'error').map((p) => p.msg);

ok('مسیر معتبر بدون خطا', errs(base()).length === 0);
ok('slug مسیر نامعتبر', errs(base(), 'Bad Slug').length > 0);
ok('خلاصهٔ کوتاه/تاریخ بد خطا می‌دهد', errs({ ...base(), summary: 'کوتاه', date: 'x' }).length >= 2);
ok('شناسهٔ تکراری گره خطا', errs({ ...base(), nodes: [{ id: 'a', title: 'الف', children: [{ id: 'a', title: 'ب' }] }] }).some((m) => m.includes('تکراری')));
ok('شناسهٔ نامعتبر (حروف بزرگ/فاصله)', errs({ ...base(), nodes: [{ id: 'Bad Id', title: 'الف' }] }).some((m) => m.includes('شناسه')));
ok('عمق بیش از ۳ سطح خطا', errs({ ...base(), nodes: [{ id: 'a', title: 'الف', children: [{ id: 'b', title: 'ب', children: [{ id: 'c', title: 'ج', children: [{ id: 'd', title: 'د' }] }] }] }] }).some((m) => m.includes('عمق')));
ok('ارجاع به مقالهٔ ناموجود خطا', errs({ ...base(), nodes: [{ id: 'a', title: 'الف', links: { articles: ['nope'] } }] }).some((m) => m.includes('nope')));
ok('ارجاع به پروژهٔ ناموجود خطا', errs({ ...base(), nodes: [{ id: 'a', title: 'الف', links: { projects: ['nope'] } }] }).some((m) => m.includes('nope')));
ok('منبع بیرونی با آدرس غیر http خطا', errs({ ...base(), nodes: [{ id: 'a', title: 'الف', links: { resources: [{ label: 'x', url: 'javascript:alert(1)' }] } }] }).length > 0);
ok('قاعدهٔ صداقت: status=published بدون محتوا خطا', errs({ ...base(), nodes: [{ id: 'a', title: 'الف', status: 'published' }] }).some((m) => m.includes('published')));
ok('status=published با مقالهٔ منتشرشده مجاز', errs({ ...base(), nodes: [{ id: 'a', title: 'الف', status: 'published', links: { articles: ['pub'] } }] }).length === 0);
ok('status=published با مقالهٔ پیش‌نویس رد می‌شود', errs({ ...base(), nodes: [{ id: 'a', title: 'الف', status: 'published', links: { articles: ['dr'] } }] }).length > 0);
ok('آیکون نامعتبر خطا', errs({ ...base(), icon: 'foo' }).length > 0);
ok('بیش از ۱۲۰ گره خطا', errs({ ...base(), nodes: Array.from({ length: 121 }, (_, i) => ({ id: `n${i}`, title: 'x' })) }).some((m) => m.includes('120')));
ok('مسیر بدون گره خطا', errs({ ...base(), nodes: [] }).length > 0);

const st = (n) => S.deriveStatus(n, ctx);
ok('وضعیت خودکار: مقالهٔ منتشرشده → published', st({ id: 'a', title: 'x', links: { articles: ['pub'] } }) === 'published');
ok('وضعیت خودکار: پروژهٔ منتشرشده → published؛ منتشرنشده → planned', st({ id: 'a', title: 'x', links: { projects: ['game'] } }) === 'published' && st({ id: 'a', title: 'x', links: { projects: ['hid'] } }) === 'planned');
ok('وضعیت خودکار: فقط پیش‌نویس → writing؛ هیچ → planned', st({ id: 'a', title: 'x', links: { articles: ['dr'] } }) === 'writing' && st({ id: 'a', title: 'x' }) === 'planned');
ok('وضعیت دستی بر خودکار غلبه می‌کند', st({ id: 'a', title: 'x', status: 'planned', links: { articles: ['pub'] } }) === 'planned');
const rmCov = { ...base(), nodes: [{ id: 'a', title: 'x', links: { articles: ['pub'] }, children: [{ id: 'b', title: 'y' }] }, { id: 'c', title: 'z', links: { articles: ['dr'] } }] };
const cv = S.coverage(rmCov, ctx);
ok('پوشش: ۳ گره، ۱ منتشرشده، ۱ در حال نوشتن، ۱ برنامه‌ریزی، ۳۳٪', cv.total === 3 && cv.published === 1 && cv.writing === 1 && cv.planned === 1 && cv.percent === 33, JSON.stringify(cv));
ok('گرهٔ بدون محتوا ایندکس نمی‌شود؛ با متن کافی یا منبع می‌شود', !S.nodeIndexable({ id: 'a', title: 'x' }, ctx) && S.nodeIndexable({ id: 'a', title: 'x', body: 'این یک متن به اندازهٔ کافی بلند برای ایندکس شدن صفحهٔ گره است.' }, ctx) && S.nodeIndexable({ id: 'a', title: 'x', links: { resources: [{ label: 'a', url: 'https://example.org' }] } }, ctx));

const nodes = Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, title: `گره ${i}`, children: Array.from({ length: i % 4 }, (_, j) => ({ id: `s${i}c${j}`, title: `شاخه ${j}` })) }));
const L1 = Lm.layoutRoadmap(nodes, 'rtl');
const L2 = Lm.layoutRoadmap(nodes, 'rtl');
ok('چیدمان مسیر قطعی است', JSON.stringify(L1) === JSON.stringify(L2));
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
let ov = 0;
for (let i = 0; i < L1.items.length; i++) for (let j = i + 1; j < L1.items.length; j++) if (overlap(L1.items[i], L1.items[j])) ov++;
ok('هیچ دو گره‌ای روی هم نیستند', ov === 0, `overlaps=${ov}`);
ok('همهٔ گره‌ها داخل کادر هستند', L1.items.every((it) => it.x >= 0 && it.x + it.w <= L1.width && it.y >= 0 && it.y + it.h <= L1.height));
ok('در RTL اولین شاخه سمت راست و در LTR سمت چپ است', L1.items.find((i) => i.id === 's1c0').side === 'right' && Lm.layoutRoadmap(nodes, 'ltr').items.find((i) => i.id === 's1c0').side === 'left');
ok('تعداد یال‌ها = شاخه‌ها + (ستون−۱)', L1.edges.length === nodes.reduce((s, n) => s + n.children.length, 0) + nodes.length - 1);

const arts = [
  { slug: 'a1', title: 'مقاله ۱', tags: ['t1', 'big'], related: ['p1'], draft: false },
  { slug: 'a2', title: 'مقاله ۲', tags: ['t1'], related: [], draft: false },
  { slug: 'ad', title: 'پیش‌نویس', tags: ['t1'], related: ['p1'], draft: true },
];
const projs = [
  { slug: 'p1', title: 'پروژه ۱', tags: ['big'], kind: 'game', published: true, showInPortfolio: true },
  { slug: 'ph', title: 'پنهان', tags: [], kind: 'game', published: true, showInPortfolio: false },
  { slug: 'pu', title: 'منتشرنشده', tags: [], kind: 'game', published: false, showInPortfolio: true },
];
const rms = [{ slug: 'r1', rm: { ...base(), nodes: [{ id: 'x', title: 'موضوع پر', links: { articles: ['a1'] } }, { id: 'y', title: 'موضوع برنامه‌ریزی' }, { id: 'z', title: 'موضوع در حال نوشتن', links: { articles: ['ad'] } }] } }];
const ctx2 = { articles: new Map(arts.map((a) => [a.slug, { draft: a.draft }])), projects: new Map(projs.filter((p) => p.showInPortfolio).map((p) => [p.slug, { published: p.published }])) };
const net = N.buildNetwork({ articles: arts, projects: projs, roadmaps: rms, ctx: ctx2, manual: { nodes: [{ id: 'ux', title: 'UX', kind: 'skill' }, { id: 'friend', title: 'فرد', kind: 'person' }, { id: 'ok-person', title: 'فرد با رضایت', kind: 'person', consent: true }], edges: [{ from: 'article:a1', to: 'manual:ux' }, { from: 'article:a1', to: 'manual:ghost' }] } });
const ids = new Set(net.nodes.map((n) => n.id));
ok('شبکه: پیش‌نویس، پروژهٔ پنهان و منتشرنشده نیستند', !ids.has('article:ad') && !ids.has('project:ph') && !ids.has('project:pu') && ids.has('article:a1') && ids.has('project:p1'));
ok('شبکه: موضوع «برنامه‌ریزی‌شده» نیست ولی «محتوادار» و «در حال نوشتن» هست', !ids.has('topic:r1/y') && ids.has('topic:r1/x') && ids.has('topic:r1/z'));
ok('شبکه: گرهٔ فرد بدون consent رد و با consent پذیرفته می‌شود', !ids.has('manual:friend') && ids.has('manual:ok-person') && net.problems.some((p) => p.includes('friend')));
ok('شبکه: یال دستی به گرهٔ ناموجود مشکل گزارش می‌شود', net.problems.some((p) => p.includes('manual:ghost')));
ok('شبکه: یال related مقاله→پروژه و یال برچسب مشترک هست', net.edges.some((e) => e.type === 'related_to' && e.source === 'article:a1') && net.edges.some((e) => e.type === 'tag'));
ok('شبکه: یال تکراری ساخته نمی‌شود', new Set(net.edges.map((e) => [e.source, e.target].sort().join('|') + e.type)).size === net.edges.length);
const big = Array.from({ length: 8 }, (_, i) => ({ slug: `m${i}`, title: `م${i}`, tags: ['common'], related: [], draft: false }));
const net2 = N.buildNetwork({ articles: big, projects: [], roadmaps: [], ctx: { articles: new Map(), projects: new Map() }, manual: { nodes: [], edges: [] } });
ok('برچسب خیلی عمومی (بیش از ۶ مورد) یال نمی‌سازد', net2.edges.filter((e) => e.type === 'tag').length === 0);
const lay1 = N.layoutNetwork(net.nodes, net.edges);
const lay2 = N.layoutNetwork(net.nodes, net.edges);
ok('چیدمان شبکه قطعی است (بذر ثابت)', JSON.stringify(lay1) === JSON.stringify(lay2));
ok('چیدمان شبکه: همهٔ گره‌ها در کادر', lay1.every((n) => n.x >= 0 && n.x <= 1000 && n.y >= 0 && n.y <= 700));

process.exit(R.done() ? 1 : 0);
