// خط فرمان Agent: همان agent/core روی کامپیوتر خودتان (برای مدل محلی هم کار می‌کند).
//   npm run agent -- help
import { build } from 'esbuild';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';

const CODE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const argv = process.argv.slice(2);
const cmd = argv[0] && !argv[0].startsWith('--') ? argv[0] : 'help';
const rest = argv.slice(cmd === argv[0] ? 1 : 0);
const opt = {};
const pos = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) {
    const k = rest[i].slice(2);
    const nxt = rest[i + 1];
    if (nxt == null || nxt.startsWith('--')) opt[k] = true;
    else (opt[k] = nxt), i++;
  } else pos.push(rest[i]);
}
const ROOT = resolve(opt.root ?? process.cwd());
const out = (s = '') => process.stdout.write(s + '\n');
const die = (s) => {
  process.stderr.write(`خطا: ${s}\n`);
  process.exit(1);
};
const fa = (n) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);

const HELP = `Agent نویسندهٔ سایت (خط فرمان)

  npm run agent -- write  --topic "موضوع" --slug my-slug [--audience ..] [--goal ..] [--keywords ..]
  npm run agent -- enrich --file draft.md --slug my-slug [--topic ..]
  npm run agent -- tone-check <slug>
  npm run agent -- tone-update          (diff نشان می‌دهد؛ فقط با تأیید y اعمال می‌شود)
  npm run agent -- pair <slug>          (بعد از ویرایش پیش‌نویس Agent و نهایی‌شدن، جفت لحن را ثبت می‌کند)

متغیرهای محیطی (یا فایل .env): LLM_BASE_URL، LLM_MODEL، LLM_API_KEY
اختیاری: --site https://دامنه  (برای فهرست لینک وقتی dist/ نیست)، --force (بی‌اعتنا به قفل ۳ مقاله)، --root <پوشهٔ پروژه>
خروجی نوشتن: src/content/articles/<slug>/index.md با draft: true و generatedBy: agent. روی فایل موجود نمی‌نویسد.`;

if (cmd === 'help' || opt.help) {
  out(HELP);
  process.exit(0);
}

// ── .env (بدون بازنویسی متغیرهای موجود)
for (const f of ['.env', '.env.local']) {
  const p = join(ROOT, f);
  if (!existsSync(p)) continue;
  for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] == null) process.env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
  }
}

// ── بارگذاری هستهٔ TypeScript (باندل موقت با esbuild)
const tmp = mkdtempSync(join(tmpdir(), 'pbh-agent-'));
const outfile = join(tmp, 'core.mjs');
await build({ entryPoints: [join(CODE_ROOT, 'agent/core/index.ts')], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent', tsconfig: join(CODE_ROOT, 'tsconfig.json') });
const core = await import(pathToFileURL(outfile).href);

const read = (rel) => (existsSync(join(ROOT, rel)) ? readFileSync(join(ROOT, rel), 'utf8') : '');
const today = () => new Date().toISOString().slice(0, 10);

function loadArticles() {
  const dir = join(ROOT, 'src/content/articles');
  if (!existsSync(dir)) return [];
  const list = [];
  for (const slug of readdirSync(dir)) {
    const d = join(dir, slug);
    if (!statSync(d).isDirectory() || slug === 'example') continue;
    const f = ['index.md', 'index.mdx'].map((n) => join(d, n)).find(existsSync);
    const doc = f && core.parseArticleFile(readFileSync(f, 'utf8'));
    if (doc) list.push({ slug, ...doc });
  }
  return list;
}

async function loadIndex() {
  const fileGet = (base) => async (u) => {
    const p = join(ROOT, base, u.slice(0));
    return { ok: existsSync(p), text: async () => readFileSync(p, 'utf8') };
  };
  if (!opt.site && existsSync(join(ROOT, 'dist'))) {
    const r = await core.loadLinkIndex(async (u) => fileGet('')(u), 'dist/');
    if (r.index) return r;
  }
  const site = opt.site ?? process.env.SITE_URL ?? (read('public/CNAME').trim() ? `https://${read('public/CNAME').trim()}` : '');
  if (site) return core.loadLinkIndex((u) => fetch(u), site.replace(/\/+$/, '') + '/');
  return { index: null, source: 'none' };
}

function llm() {
  const baseUrl = process.env.LLM_BASE_URL ?? '';
  const model = process.env.LLM_MODEL ?? '';
  const apiKey = process.env.LLM_API_KEY ?? '';
  if (!baseUrl || !model || !apiKey) die('LLM_BASE_URL، LLM_MODEL و LLM_API_KEY را در محیط یا فایل .env بگذارید.');
  if (!core.endpointOk(baseUrl.replace(/\/+$/, ''))) die('LLM_BASE_URL باید https باشد (یا http://localhost برای مدل محلی).');
  return core.makeLlm({ baseUrl, model, apiKey });
}

const confirm = async (q) => {
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const a = await new Promise((r) => rl.question(q, r));
  rl.close();
  return /^(y|yes|ب|بله)$/i.test(a.trim());
};

const ownPublished = (arts) => arts.filter((a) => !a.draft && a.generatedBy !== 'agent');
const printIssues = (title, list) => {
  const l = list.filter((i) => i.level !== 'ok');
  if (!l.length) return;
  out(`\n${title}:`);
  for (const i of l) out(`  ${i.level === 'error' ? '✗' : '!'} ${i.msg}`);
};

if (cmd === 'write' || cmd === 'enrich') {
  const slug = String(opt.slug ?? '');
  if (!slug || slug === 'true') die('--slug لازم است (انگلیسی، حروف کوچک، خط‌تیره).');
  const arts = loadArticles();
  const own = ownPublished(arts).length;
  if (own < 3 && !opt.force) die(`Agent تا ${fa(3)} مقالهٔ منتشرشدهٔ خودتان قفل است (الان ${fa(own)}). اول با Studio بنویسید؛ برای آزمایش --force بزنید.`);
  let body, title, description, tags;
  if (cmd === 'enrich') {
    if (!opt.file || opt.file === true) die('--file لازم است.');
    const raw = readFileSync(resolve(ROOT, String(opt.file)), 'utf8');
    const doc = core.parseArticleFile(raw);
    ({ body, title, description, tags } = doc && doc.body ? doc : { body: raw });
  }
  const topic = String(opt.topic ?? title ?? '');
  if (!topic || topic === 'true') die('--topic لازم است.');
  const { index, source } = await loadIndex();
  out(`فهرست لینک: ${source}${index ? '' : ' (در دسترس نیست؛ لینک داخلی ساخته نمی‌شود)'}`);
  const dest = join(ROOT, 'src/content/articles', slug, 'index.md');
  if (existsSync(dest) || existsSync(dest.replace(/\.md$/, '.mdx'))) die('این مقاله از قبل هست؛ Agent روی فایل موجود نمی‌نویسد.');
  const r = await core.runAgent(
    { mode: cmd, topic, slug, audience: opt.audience, goal: opt.goal, keywords: opt.keywords, body, title, description, tags },
    {
      llm: llm(),
      docs: arts.filter((a) => !a.draft).map((a) => ({ slug: a.slug, title: a.title ?? '', description: a.description ?? '', tags: a.tags ?? [], body: a.body ?? '' })),
      index,
      rules: read('src/content/voice/rules.md'),
      profile: read('src/content/voice/profile.md'),
      date: today(),
      existingSlugs: arts.map((a) => a.slug),
      onProgress: (m) => out(`… ${m}`),
    }
  );
  printIssues('ایرادها', r.issues);
  printIssues('بررسی لحن', r.tone);
  if (!r.ok) die(`${r.error} (هیچ فایلی نوشته نشد)`);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, r.file, 'utf8');
  mkdirSync(join(ROOT, '.agent/originals'), { recursive: true });
  writeFileSync(join(ROOT, '.agent/originals', `${slug}.md`), r.file, 'utf8');
  out(`\nپیش‌نویس نوشته شد: src/content/articles/${slug}/index.md (draft: true)`);
  out(`فراخوانی مدل: ${fa(r.calls)} | ترمیم: ${fa(r.repairs)} | لینک داخلی: ${r.links.length ? r.links.join('، ') : 'ندارد'}`);
  out('بخوانید و ویرایش کنید؛ وقتی نهایی شد «pair» را بزنید تا تغییراتتان برای یادگیری لحن ثبت شود.');
} else if (cmd === 'tone-check') {
  const slug = pos[0];
  const a = loadArticles().find((x) => x.slug === slug);
  if (!a) die('مقاله پیدا نشد: npm run agent -- tone-check <slug>');
  const issues = core.checkTone(a.body ?? '', core.parseProfile(read('src/content/voice/profile.md')));
  if (!issues.length) out('مورد لحنی پیدا نشد.');
  else printIssues('بررسی لحن', issues);
} else if (cmd === 'tone-update') {
  const arts = loadArticles();
  const own = ownPublished(arts);
  if (own.length < 3 && !opt.force) die(`برای به‌روزرسانی لحن حداقل ${fa(3)} مقالهٔ منتشرشدهٔ خودتان لازم است (الان ${fa(own.length)}).`);
  const pdir = join(ROOT, 'src/content/voice/pairs');
  const pairs = existsSync(pdir) ? readdirSync(pdir).filter((f) => f.endsWith('.json')).map((f) => core.parsePair(readFileSync(join(pdir, f), 'utf8'))).filter(Boolean) : [];
  const profile = read('src/content/voice/profile.md');
  const prop = await core.proposeToneUpdate({ llm: llm(), profile, date: today() }, { pairs, ownBodies: own.map((a) => a.body ?? '') });
  if (!prop.changed) {
    out('پروفایل تغییری نمی‌کند.');
    process.exit(0);
  }
  out('\nتغییرات پیشنهادی پروفایل لحن:\n');
  for (const l of prop.diff) if (l.t !== 'same') out(`${l.t === 'add' ? '+' : '-'} ${l.s}`);
  if (await confirm('\nاین تغییرات اعمال شود؟ (y/N) ')) {
    writeFileSync(join(ROOT, 'src/content/voice/profile.md'), prop.profile, 'utf8');
    out('پروفایل به‌روز شد. در git قابل بازگشت است.');
  } else {
    mkdirSync(join(ROOT, '.agent'), { recursive: true });
    writeFileSync(join(ROOT, '.agent/profile.proposed.md'), prop.profile, 'utf8');
    out('اعمال نشد. پیشنهاد در .agent/profile.proposed.md ماند.');
  }
} else if (cmd === 'pair') {
  const slug = pos[0];
  const orig = join(ROOT, '.agent/originals', `${slug}.md`);
  if (!slug || !existsSync(orig)) die('پیش‌نویس اصلی Agent برای این مقاله روی این کامپیوتر نیست (.agent/originals).');
  const a = loadArticles().find((x) => x.slug === slug);
  if (!a) die('مقالهٔ نهایی پیدا نشد.');
  const p = core.pairFromBodies(slug, core.parseArticleFile(readFileSync(orig, 'utf8')).body ?? '', a.body ?? '', today());
  if (!p) {
    out('تفاوتی بین پیش‌نویس Agent و نسخهٔ نهایی نیست؛ جفتی ثبت نشد.');
    process.exit(0);
  }
  mkdirSync(join(ROOT, 'src/content/voice/pairs'), { recursive: true });
  writeFileSync(join(ROOT, core.pairPath(slug)), JSON.stringify(p, null, 2) + '\n', 'utf8');
  out(`جفت ثبت شد: ${core.pairPath(slug)} (${fa(p.removed.length)} جملهٔ حذف/تغییرکرده، ${fa(p.added.length)} جملهٔ جایگزین)`);
} else die(`دستور ناشناخته: ${cmd}. «npm run agent -- help» را بزنید.`);
