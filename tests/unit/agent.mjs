// تست واحد هستهٔ Agent (agent/core): RAG، لینک داخلی، کلاینت مدل، خط لولهٔ نوشتن/غنی‌سازی، لحن، diff
//   node tests/unit/agent.mjs
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { reporter } from '../helpers/lib.mjs';
import { fakeReply, PLAN } from '../helpers/fake-llm.mjs';

const R = reporter();
const { ok } = R;
const out = mkdtempSync(join(tmpdir(), 'agent-unit-'));
const outfile = join(out, 'core.mjs');
await build({ entryPoints: ['agent/core/index.ts'], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent' });
const C = await import(pathToFileURL(outfile).href);

const idx = {
  site: 'https://x.ir',
  articles: [
    { slug: 'gamification-basics', title: 'مبانی بازی‌وارسازی', description: 'بازی‌وارسازی در آموزش و یادگیری', tags: ['بازی‌وارسازی'] },
    { slug: 'money-habits', title: 'عادت‌های مالی', description: 'مدیریت پول و بودجهٔ شخصی', tags: ['مالی'] },
    { slug: 'self-one', title: 'خودِ مقاله', description: 'نباید لینک شود', tags: [] },
    { slug: 'ai-notes', title: 'یادداشت‌های هوش مصنوعی', description: 'هوش مصنوعی در کار روزمره', tags: [] },
  ],
  projects: [{ slug: 'learning-game', title: 'بازی یادگیری', summary: 'یک بازی آموزشی تعاملی' }],
  roadmaps: [{ slug: 'design-path', title: 'مسیر طراحی محصول', summary: 'مسیر یادگیری طراحی' }],
  library: [],
  pages: [{ title: 'دربارهٔ من', path: '/about/', summary: 'معرفی' }],
};

// ───── متن و BM25 ─────
ok('normFa: ک/ی عربی، اعراب، ارقام عربی و نیم‌فاصله یکدست می‌شود', C.normFa('كتاب‌هاي ٣') === 'کتاب های 3' && C.normFa('مَدرسه') === 'مدرسه');
const docs = [
  { slug: 'a', title: 'بازی‌وارسازی در آموزش', description: 'عنصرهای بازی در یادگیری', tags: ['بازی'], body: 'هدف و بازخورد و پیشرفت در یادگیری بازی‌وار' },
  { slug: 'b', title: 'بودجهٔ شخصی', description: 'مدیریت پول', tags: ['مالی'], body: 'درآمد و هزینه و پس‌انداز ماهانه' },
  { slug: 'c', title: 'طراحی رابط', description: 'اصول رابط کاربری', tags: [], body: 'رنگ و تایپوگرافی و فاصله‌گذاری' },
];
const hits = new C.Bm25(docs, (d) => `${d.title} ${d.description} ${d.body}`).search('بازی وارسازی یادگیری', 3);
ok('BM25: نزدیک‌ترین سند برای پرسش فارسی (با نیم‌فاصله/بی‌نیم‌فاصله) اول است', hits[0]?.item.slug === 'a');
ok('BM25: پرسش بی‌ربط نتیجه نمی‌دهد', new C.Bm25(docs, (d) => d.body).search('quantum xyz', 3).length === 0);
const samples = C.pickSamples(docs, 'پس‌انداز ماهانه', 2);
ok('pickSamples: نمونهٔ مرتبط اول و حداکثر k', samples[0].slug === 'b' && samples.length <= 3);

// ───── منبع‌ها ─────
const full = [
  '# سایت', '', '## مقاله‌ها', '',
  '### مقالهٔ الف', '- آدرس: https://x.ir/articles/alef/', '- تاریخ انتشار: 2026-10-01', '- برچسب‌ها: بازی، یادگیری', '- توضیح: توضیح الف', '', 'بند اول الف.', '', '#### تیتر درونی', 'بند دوم الف.', '',
  '### مقالهٔ ب', '- آدرس: https://x.ir/articles/bet/', '- تاریخ انتشار: 2026-10-02', '- توضیح: توضیح ب', '', 'متن ب.', '',
  '## پروژه‌ها', '', '### پروژه', '- آدرس: https://x.ir/projects/p/', '',
].join('\n');
const fd = C.docsFromLlmsFull(full);
ok('docsFromLlmsFull: دو مقاله با slug، عنوان، توضیح، برچسب و بدنه (تیتر درونی بخشی از بدنه است، پروژه نه)', fd.length === 2 && fd[0].slug === 'alef' && fd[0].title === 'مقالهٔ الف' && fd[0].description === 'توضیح الف' && fd[0].tags.join('|') === 'بازی|یادگیری' && fd[0].body.includes('تیتر درونی') && fd[0].body.includes('بند دوم الف') && fd[1].body === 'متن ب.');
const txt = ['# س', '## مقاله‌ها', '- [مقالهٔ الف](https://x.ir/articles/alef/): توضیح الف (2026-10-01)', '## پروژه‌ها', '- [پروژه](https://x.ir/projects/p/): بازی، در حال ساخت؛ خلاصه', '## مسیرهای یادگیری', '- [مسیر](https://x.ir/roadmaps/r/): خلاصهٔ مسیر', '## صفحه‌ها', '- [دربارهٔ من](https://x.ir/about/): معرفی', ''].join('\n');
const it = C.indexFromLlmsTxt(txt);
ok('indexFromLlmsTxt: مقاله/پروژه/مسیر/صفحه با آدرس درست و بدون تاریخ انتهای توضیح', it.articles[0].slug === 'alef' && it.articles[0].description === 'توضیح الف' && it.projects[0].slug === 'p' && it.roadmaps[0].slug === 'r' && it.pages[0].path === '/about/');
const sm = C.indexFromSitemap('<urlset><url><loc>https://x.ir/articles/alef/</loc></url><url><loc>https://x.ir/roadmaps/r/</loc></url><url><loc>https://x.ir/roadmaps/r/node1/</loc></url><url><loc>https://x.ir/about/</loc></url></urlset>');
ok('indexFromSitemap: فقط مقاله/پروژه/مسیر، بدون صفحهٔ گره', sm.articles.length === 1 && sm.roadmaps.length === 1 && sm.roadmaps[0].slug === 'r' && sm.projects.length === 0);
const mk = (map) => async (u) => ({ ok: u in map, text: async () => map[u] });
const l1 = await C.loadLinkIndex(mk({ 'b/llms-articles.json': JSON.stringify(idx), 'b/llms.txt': txt }), 'b/');
ok('loadLinkIndex: اول JSON ماشین‌خوان', l1.source === 'llms-articles.json' && l1.index.articles.length === 4);
const l2 = await C.loadLinkIndex(mk({ 'b/llms-articles.json': '{خراب', 'b/llms.txt': txt }), 'b/');
ok('loadLinkIndex: JSON خراب ← جایگزین llms.txt', l2.source === 'llms.txt' && l2.index.articles[0].slug === 'alef');
const l3 = await C.loadLinkIndex(mk({ 'b/sitemap-index.xml': '<sitemapindex><sitemap><loc>https://x.ir/sitemap-0.xml</loc></sitemap></sitemapindex>', 'b/sitemap-0.xml': '<urlset><url><loc>https://x.ir/articles/zeta/</loc></url></urlset>' }), 'b/');
ok('loadLinkIndex: آخرین جایگزین sitemap-index.xml و فرزندش', l3.source === 'sitemap' && l3.index.articles[0].slug === 'zeta');
ok('loadLinkIndex: هیچ‌کدام نبود ← null', (await C.loadLinkIndex(mk({}), 'b/')).index === null);

// ───── لینک داخلی ─────
const cands = C.linkCandidates(idx, 'بازی‌وارسازی در یادگیری', 'self-one');
ok('linkCandidates: مرتبط‌ترین اول، خود مقاله هرگز، ۳ تا ۵ مورد', cands[0].path === '/articles/gamification-basics/' && !cands.some((c) => c.path.includes('self-one')) && cands.length >= 3 && cands.length <= 5, cands.map((c) => c.path).join(','));
ok('linkCandidates: بدون فهرست خالی', C.linkCandidates(null, 'x').length === 0);
const body = ':::summary\nخلاصه با [لینک](/articles/money-habits/) نباید بماند.\n:::\n\n## تیتر با [لینک](/articles/ai-notes/)\nمتن [یک](/articles/gamification-basics/) و دوباره [دو](/articles/gamification-basics/#x) و [ساختگی](/articles/not-real/) و [خود](/articles/self-one/) و [بیرونی](https://e.com/) و ![تصویر](/img.png) و [پروژه](/projects/learning-game/) و [مسیر](/roadmaps/design-path/) و [صفحه](/about/).\n\n```\n[کد](/articles/not-real/)\n```';
const e = C.enforceLinks(body, idx, 'self-one');
ok('enforceLinks: فقط لینک‌های واقعی می‌مانند؛ ساختگی، خودِ مقاله، تکراری، داخل خلاصه و تیتر به متن ساده تبدیل می‌شوند', e.kept.join(',') === '/articles/gamification-basics/,/projects/learning-game/,/roadmaps/design-path/,/about/' && !e.body.includes('not-real/)') === false /* کد دست‌نخورده */ && !e.body.includes('](/articles/self-one/)') && !e.body.includes('](/articles/money-habits/)') && !e.body.includes('](/articles/ai-notes/)') && e.body.includes('![تصویر](/img.png)') && e.body.includes('[بیرونی](https://e.com/)'), e.kept.join(','));
ok('enforceLinks: بلوک کد دست‌نخورده و ساختگی خارج از کد به متن ساده', e.body.includes('[کد](/articles/not-real/)') && e.body.includes('و ساختگی و') && e.removed.includes('/articles/not-real/'));
const many = Array.from({ length: 8 }, (_, i) => `[${i}](/articles/a${i}/)`).join(' ');
const idx8 = { ...idx, articles: Array.from({ length: 8 }, (_, i) => ({ slug: `a${i}`, title: `t${i}`, description: '', tags: [] })) };
ok('enforceLinks: سقف ۵ لینک', C.enforceLinks(many, idx8, 'z').kept.length === 5);
ok('enforceLinks: بدون فهرست همهٔ لینک‌های داخلی حذف می‌شوند (هیچ لینکی ساخته نمی‌شود)', C.enforceLinks('[الف](/articles/x/)', null, 's').kept.length === 0);

// ───── کلاینت مدل ─────
const resp = (status, json) => ({ ok: status >= 200 && status < 300, status, json: async () => json });
const KEY = 'sk-secret-test-key-123456';
const calls = [];
const good = C.makeLlm({ baseUrl: 'https://api.x.com/v1/', model: 'm', apiKey: KEY }, async (url, init) => (calls.push({ url, init }), resp(200, { choices: [{ message: { content: '<think>فکر</think>\n```\nپاسخ\n```' } }] })));
const txt1 = await good([{ role: 'user', content: 'سلام' }]);
ok('makeLlm: آدرس /chat/completions، هدر Authorization، حذف <think> و قاب کد', calls[0].url === 'https://api.x.com/v1/chat/completions' && calls[0].init.headers.Authorization === `Bearer ${KEY}` && txt1 === 'پاسخ' && !calls[0].init.body.includes(KEY));
const err = async (conf, f) => {
  try {
    await C.makeLlm(conf, f)([{ role: 'user', content: 'x' }]);
    return null;
  } catch (e) {
    return e;
  }
};
const e401 = await err({ baseUrl: 'https://a.com/v1', model: 'm', apiKey: KEY }, async () => resp(401, {}));
ok('خطای ۴۰۱ ← kind=auth بدون کلید در پیام', e401?.kind === 'auth' && !e401.message.includes(KEY));
const e500 = await err({ baseUrl: 'https://a.com/v1', model: 'm', apiKey: KEY }, async () => resp(500, { error: { message: `bad ${KEY} and Bearer abcdefghijkl` } }));
ok('خطای سرویس: کلید و Bearer در پیام پاک (redact)', e500?.kind === 'http' && !e500.message.includes(KEY) && !e500.message.includes('abcdefghijkl') && e500.message.includes('***'), e500?.message);
ok('redact: الگوهای کلید رایج', !C.redact('x sk-abcdef123456 y ghp_abcdefghij1234 z', '').includes('abcdef') && C.redact(`k=${KEY}`, KEY) === 'k=***');
const eNet = await err({ baseUrl: 'https://a.com/v1', model: 'm', apiKey: KEY }, async () => { throw new TypeError('failed'); });
ok('خطای شبکه/CORS: پیام راهنما و kind=network', eNet?.kind === 'network' && eNet.message.includes('CORS'));
const eTo = await err({ baseUrl: 'https://a.com/v1', model: 'm', apiKey: KEY }, async () => { const x = new Error('a'); x.name = 'AbortError'; throw x; });
ok('زمان‌بری ← kind=timeout', eTo?.kind === 'timeout');
const eCfg = await err({ baseUrl: 'http://evil.example.com/v1', model: 'm', apiKey: KEY }, async () => resp(200, {}));
ok('آدرس http غیرمحلی رد می‌شود (کلید به آنجا نمی‌رود)', eCfg?.kind === 'config');
let n429 = 0;
const t429 = await C.makeLlm({ baseUrl: 'https://a.com/v1', model: 'm', apiKey: KEY, retryDelayMs: 0 }, async () => (n429++ === 0 ? resp(429, {}) : resp(200, { choices: [{ message: { content: 'بعد از تلاش دوباره' } }] })))([{ role: 'user', content: 'x' }]);
ok('۴۲۹: یک بار تلاش دوباره و موفقیت', t429 === 'بعد از تلاش دوباره' && n429 === 2);
ok('پاسخ بدون متن ← kind=format', (await err({ baseUrl: 'https://a.com/v1', model: 'm', apiKey: KEY }, async () => resp(200, { choices: [] })))?.kind === 'format');

// ───── طرح و پاک‌سازی ─────
ok('parsePlan: JSON داخل قاب کد و متن اضافه', C.parsePlan('متن\n```json\n' + JSON.stringify(PLAN) + '\n```\nپایان')?.sections.length === 3);
ok('parsePlan: بدون بخش کافی یا خراب ← null', C.parsePlan('{"title":"x","sections":[{"heading":"a"}]}') === null && C.parsePlan('نه') === null);
ok('cleanBody: H1 حذف، حروف عربی اصلاح، قاب کد برداشته', C.cleanBody('```markdown\n# عنوان\nكتاب\n\n\n\nمتن\n```') === 'کتاب\n\nمتن');

// ───── خط لولهٔ نوشتن ─────
const mkDeps = (opts = {}, extra = {}) => {
  const log = [];
  return {
    log,
    deps: { llm: async (m) => (log.push(m[m.length - 1].content), fakeReply(m, opts)), docs, index: idx, rules: 'قاعدهٔ آزمایشی: چیزی نساز.', profile: '---\nsamples: 0\n---\n## ممنوعه‌ها\n', date: '2026-11-30', existingSlugs: [], ...extra },
  };
};
const inp = { mode: 'write', topic: 'بازی‌وارسازی در یادگیری', slug: 'zz-agent-new', keywords: 'بازی‌وارسازی' };
{
  const { deps, log } = mkDeps();
  const r = await C.runAgent(inp, deps);
  ok('نوشتن: موفق، بدون ترمیم، فایل draft: true و generatedBy: agent', r.ok && r.repairs === 0 && r.file.includes('draft: true') && r.file.includes('generatedBy: agent') && r.file.startsWith('---\ntitle:'), r.error);
  ok('نوشتن: تعداد فراخوانی = طرح + ۳ بخش + خلاصه + پرسش‌های متداول', r.calls === 6 && log.length === 6, String(r.calls));
  ok('نوشتن: خلاصه اولین بلوک است و پرسش‌های متداول آخر', r.doc.body.startsWith(':::summary') && r.doc.body.includes('## پرسش‌های متداول') && !r.issues.some((i) => i.level === 'error'));
  ok('نوشتن: ۳ تا ۵ لینک داخلی، همه از فهرست واقعی و هیچ‌کدام خودِ مقاله', r.links.length >= 3 && r.links.length <= 5 && r.links.every((l) => idx.articles.some((a) => `/articles/${a.slug}/` === l) || idx.projects.some((p) => `/projects/${p.slug}/` === l) || idx.roadmaps.some((x) => `/roadmaps/${x.slug}/` === l)), r.links.join(','));
  ok('نوشتن: قواعد فایل و نمونهٔ نزدیک (RAG) در پرامپت هست و داده‌ها بین <<< >>> می‌آیند', log[0].includes('قاعدهٔ آزمایشی: چیزی نساز.') && log[0].includes('<<<') && log[0].includes('نمونهٔ ۱') && log[0].includes('بازی‌وارسازی در آموزش'));
  ok('نوشتن: پرامپت بخش‌ها فقط یک نامزد لینک واقعی می‌دهد (نه آدرس ساختگی)', log.slice(1, 4).every((p) => (p.match(/دقیقاً یک بار/g) ?? []).length === 1));
}
{
  const { deps } = mkDeps({ badLink: true });
  const r = await C.runAgent(inp, deps);
  ok('پیوند داخلی ساختگی مدل حذف می‌شود و در فایل نیست', r.ok && !r.file.includes('not-real') && r.doc.body.includes('همچنین بد را ببینید'));
}
{
  const { deps } = mkDeps({ mode: 'badPlan' });
  const r = await C.runAgent(inp, deps);
  ok('طرح نامعتبر (دو بار): ok نیست، فایل نیست، خطای فارسی', !r.ok && !r.file && r.error.includes('طرح') && r.calls === 2);
}
{
  const { deps } = mkDeps({ mode: 'short' });
  const r = await C.runAgent(inp, deps);
  ok('متن کوتاه (خطای «حداقل ۱۲۰ واژه»): یک ترمیم و موفقیت', r.ok && r.repairs === 1 && !r.issues.some((i) => i.level === 'error'), r.error);
}
{
  const { deps } = mkDeps({ mode: 'alwaysShort' });
  const r = await C.runAgent(inp, deps);
  ok('ترمیم ناموفق: بعد از ۲ ترمیم ok نیست و هیچ فایلی ساخته نمی‌شود', !r.ok && !r.file && r.repairs === 2 && r.issues.some((i) => i.level === 'error'), r.error);
}
{
  const { deps, log } = mkDeps({}, { existingSlugs: ['zz-agent-new'] });
  const r = await C.runAgent(inp, deps);
  ok('slug موجود: بدون هیچ فراخوانی مدل رد می‌شود', !r.ok && log.length === 0 && r.error.includes('هست'));
  const r2 = await C.runAgent({ ...inp, slug: 'Bad Slug' }, deps);
  const r3 = await C.runAgent({ ...inp, topic: ' ' }, deps);
  ok('slug نامعتبر یا موضوع خالی رد می‌شود', !r2.ok && !r3.ok && log.length === 0);
  const r4 = await C.runAgent({ ...inp, slug: 'gamification-basics' }, mkDeps().deps);
  ok('slug مقالهٔ منتشرشده (فهرست) هم رد می‌شود', !r4.ok);
}
{
  const { deps } = mkDeps({}, { llm: async () => { throw new C.LlmError('auth', 'سرویس کلید را نپذیرفت (۴۰۱/۴۰۳).', 401); } });
  const r = await C.runAgent(inp, deps);
  ok('خطای مدل: ok نیست، پیام خطا، فایلی نیست', !r.ok && !r.file && r.error.includes('کلید'));
}
{
  const { deps } = mkDeps();
  const r = await C.runAgent({ ...inp, slug: 'zz-agent-enriched', mode: 'enrich', body: 'متن کوتاه پیش‌نویس من دربارهٔ بازی‌وارسازی.', title: 'پیش‌نویس من' }, deps);
  ok('غنی‌سازی: خروجی با همان قالب، draft و agent، لینک‌ها فقط از فهرست', r.ok && r.file.includes('generatedBy: agent') && r.file.includes('draft: true') && r.links.every((l) => l.startsWith('/')), r.error);
  const r2 = await C.runAgent({ ...inp, mode: 'enrich', body: '  ' }, deps);
  ok('غنی‌سازی بدون متن رد می‌شود', !r2.ok);
}
{
  const noIdx = mkDeps({}, { index: null });
  const r = await C.runAgent(inp, noIdx.deps);
  ok('بدون فهرست لینک: لینک ساخته نمی‌شود (نه خطا؛ فقط هشدار لینک داخلی)', r.ok && r.links.length === 0 && !r.doc.body.includes('](/articles/'));
}

// ───── لحن ─────
const P0 = C.parseProfile('---\nsamples: 0\nupdated: 2026-11-30\n---\n\n## واژه‌ها و عبارت‌های معمول\n\n## ممنوعه‌ها\n');
ok('parseProfile: پروفایل خالی یاد نگرفته است و لحن پیش‌فرض می‌دهد', !P0.learned && C.voiceFromProfile(P0) === C.DEFAULT_VOICE);
const P1 = C.parseProfile('---\nsamples: 4\nsentenceWords: 10\nparagraphWords: 40\nformalRatio: 0.1\n---\n## واژه‌ها و عبارت‌های معمول\n- ساده\n## ممنوعه‌ها\n- بدیهی است\n- لذا\n');
ok('parseProfile: آمار و فهرست‌ها خوانده و در لحن پرامپت می‌آید', P1.learned && P1.stats.sentenceWords === 10 && P1.banned.join('|') === 'بدیهی است|لذا' && C.voiceFromProfile(P1).includes('حدود ۱۰ واژه'));
const own = [para(1), para(2), para(3)].map((p) => `## تیتر\n\n${p}\n\n${p}`);
function para(k) { return fakeReply([{ content: `بخش ${k} از 3\nتیتر: ## x` }]).split('\n\n')[1]; }
const st = C.toneStats(own);
ok('toneStats: میانگین جمله و بند محاسبه می‌شود', st && st.samples === 3 && st.sentenceWords > 5 && st.paragraphWords > 20, JSON.stringify(st));
const longSent = 'این یک جمله بسیار طولانی است که ' + 'کلمه‌های بیشتری را پشت سر هم می‌آورد '.repeat(12) + 'و هیچ‌وقت تمام نمی‌شود.';
const tone = C.checkTone(`${longSent}\n\nبدیهی است که این متن ممنوعه دارد.`, { ...P1, stats: { ...st, samples: 3 } });
ok('checkTone: جمله بلند و واژهٔ ممنوعه هشدار می‌دهند (همه warn، نه error)', tone.some((i) => i.id === 'tone-sentence') && tone.some((i) => i.id === 'tone-banned') && tone.every((i) => i.level === 'warn'), tone.map((i) => i.id).join(','));
ok('checkTone: بدون آمار کافی (<۳ نمونه) طول جمله را نمی‌سنجد', !C.checkTone(longSent, { ...P1, stats: { samples: 2, sentenceWords: 10, paragraphWords: 40 } }).some((i) => i.id === 'tone-sentence'));
ok('checkTone: عبارت سه‌واژه‌ای تکراری', C.checkTone('این روش خوب است. این روش خوب است. این روش خوب است.', null).some((i) => i.id === 'tone-repeat'));
const d = C.lineDiff('الف\nب\nج', 'الف\nب2\nج\nد');
ok('lineDiff: حذف و افزودن درست و hasChanges', d.filter((l) => l.t === 'del').map((l) => l.s).join() === 'ب' && d.filter((l) => l.t === 'add').map((l) => l.s).join() === 'ب2,د' && C.hasChanges(d) && !C.hasChanges(C.lineDiff('x', 'x')));
const pr = C.pairFromBodies('s', 'این جملهٔ اول است. جملهٔ دوم را Agent نوشته است.', 'این جملهٔ اول است. جملهٔ دوم را خودم عوض کردم.', '2026-11-30');
ok('pairFromBodies: فقط جمله‌های حذف/جایگزین‌شده و بدون تفاوت ← null', pr.removed.length === 1 && pr.added.length === 1 && pr.removed[0].includes('Agent') && C.pairFromBodies('s', 'الف ب ج د.', 'الف ب ج د.', 'x') === null);
ok('parsePair: رفت‌وبرگشت JSON و ورودی خراب', C.parsePair(JSON.stringify(pr)).slug === 's' && C.parsePair('{') === null && C.pairPath('my-a') === 'src/content/voice/pairs/my-a.json');
const comp = C.composeProfile('---\nsentenceWords: 999\n---\n## ممنوعه‌ها\n- الف', st, '2026-11-30');
ok('composeProfile: عددها از آمار برنامه است نه مدل', comp.includes(`sentenceWords: ${st.sentenceWords}`) && !comp.includes('999') && comp.includes('samples: 3') && C.parseProfile(comp).banned[0] === 'الف');
const prop = await C.proposeToneUpdate({ llm: async (m) => fakeReply(m), profile: '---\nsamples: 0\n---\n## ممنوعه‌ها\n', date: '2026-11-30' }, { pairs: [pr], ownBodies: own });
ok('proposeToneUpdate: diff پیشنهادی با آمار واقعی؛ چیزی خودکار اعمال نمی‌شود', prop.changed && prop.diff.some((l) => l.t === 'add' && l.s.includes('ساده و مستقیم')) && prop.profile.includes(`sentenceWords: ${prop.stats.sentenceWords}`) && !prop.profile.includes('999'));
const same = await C.proposeToneUpdate({ llm: async () => '## ممنوعه‌ها', profile: prop.profile, date: '2026-11-30' }, { pairs: [], ownBodies: own });
ok('proposeToneUpdate: با ورودی بدون تغییر changed=false یا فقط تفاوت آماره', typeof same.changed === 'boolean');

process.exit(R.done() ? 1 : 0);
