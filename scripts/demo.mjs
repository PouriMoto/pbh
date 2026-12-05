// محتوای نمونه (demo/) را موقتاً به src/content می‌آورد تا همهٔ بخش‌های سایت را ببینید؛ و دقیقاً همان را برمی‌دارد.
//   npm run demo:on    نمونه‌ها را کپی می‌کند (ماندگار تا demo:off)
//   npm run demo:off   همان فایل‌ها و بلوک sections.ts را برمی‌دارد
//   npm run demo:dev   روشن + سرور dev؛ با بستن سرور (Ctrl+C) خودکار خاموش می‌شود
//   node scripts/demo.mjs guard   فقط در CI: اگر ردی از demo مانده باشد build را می‌شکند
// فایل‌های دست‌نویس شما هرگز بازنویسی نمی‌شوند: اگر مقصدی از قبل باشد، هیچ‌چیز کپی نمی‌شود.
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, rmdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(process.env.PBH_ROOT ?? resolve(dirname(fileURLToPath(import.meta.url)), '..'));
const SRC = join(ROOT, 'demo/content');
const DST = join(ROOT, 'src/content');
const MAN = join(ROOT, '.demo-manifest.json');
const SEC = join(ROOT, 'src/config/sections.ts');
const BLOCK = join(ROOT, 'demo/sections-block.txt');
const OPEN = 'export const sections: Section[] = [\n';
const RE_BLOCK = /\n?  \/\/ demo:start[\s\S]*?\/\/ demo:end\n/;

const say = (s) => console.log(s);
const die = (s) => {
  console.error(`خطا: ${s}`);
  process.exit(1);
};
const walk = (d, base = d) => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  return statSync(p).isDirectory() ? walk(p, base) : [relative(base, p).split('\\').join('/')];
});
const topLevel = new Set(['articles', 'projects', 'roadmaps', 'ai-library', 'pages']);

function on() {
  if (existsSync(MAN)) return say('نمونه‌ها از قبل روشن‌اند. برای برداشتن: npm run demo:off');
  if (!existsSync(SRC)) die('پوشهٔ demo/content پیدا نشد.');
  const files = walk(SRC);
  const clash = files.filter((f) => existsSync(join(DST, f)));
  if (clash.length) die(`این مقصدها از قبل هست و بازنویسی نمی‌شود؛ هیچ‌چیز کپی نشد:\n  ${clash.join('\n  ')}`);
  const sec = readFileSync(SEC, 'utf8');
  if (sec.includes('demo:start')) die('بلوک demo در sections.ts از قبل هست؛ اول npm run demo:off را بزنید یا آن را دستی بردارید.');
  if (!sec.includes(OPEN)) die('ابتدای آرایهٔ sections در sections.ts پیدا نشد.');
  for (const f of files) {
    mkdirSync(dirname(join(DST, f)), { recursive: true });
    cpSync(join(SRC, f), join(DST, f));
  }
  writeFileSync(SEC, sec.replace(OPEN, OPEN + readFileSync(BLOCK, 'utf8')), 'utf8');
  writeFileSync(MAN, JSON.stringify({ files, sections: true, at: new Date().toISOString() }, null, 2) + '\n', 'utf8');
  say(`نمونه‌ها روشن شد (${files.length} فایل + دو بخش در sections.ts). برای دیدن: npm run dev  — برای برداشتن: npm run demo:off`);
}

function off() {
  if (!existsSync(MAN)) return say('نمونه‌ای روشن نیست.');
  const { files } = JSON.parse(readFileSync(MAN, 'utf8'));
  for (const f of files) {
    if (f.includes('..') || f.startsWith('/')) die(`مسیر ناامن در فهرست: ${f}`);
    rmSync(join(DST, f), { force: true });
    // پوشه‌های خالیِ ساخته‌شده را بردار؛ ریشهٔ مجموعه‌ها (articles، …) می‌ماند
    let d = dirname(join(DST, f));
    while (d !== DST && !topLevel.has(relative(DST, d)) && existsSync(d) && readdirSync(d).length === 0) {
      rmdirSync(d);
      d = dirname(d);
    }
  }
  const sec = readFileSync(SEC, 'utf8');
  writeFileSync(SEC, sec.replace(RE_BLOCK, '\n').replace(/\n\n(\s*\{\n\s+slug)/, '\n$1'), 'utf8');
  rmSync(MAN, { force: true });
  say('نمونه‌ها برداشته شد؛ سایت به حالت واقعی برگشت.');
}

function guard() {
  if (!(process.env.CI === 'true' || process.env.GITHUB_ACTIONS === 'true')) return;
  const left = [];
  for (const c of topLevel) {
    const d = join(DST, c);
    if (existsSync(d)) for (const n of readdirSync(d)) if (n.startsWith('demo-')) left.push(`src/content/${c}/${n}`);
  }
  const g = join(DST, 'graph.yaml');
  if (existsSync(g) && readFileSync(g, 'utf8').split('\n')[0].includes('demo-sample')) left.push('src/content/graph.yaml');
  if (readFileSync(SEC, 'utf8').includes('demo:start')) left.push('src/config/sections.ts (بلوک demo)');
  if (left.length) die(`محتوای نمونه (demo) نباید منتشر شود. اول npm run demo:off را بزنید.\n  ${left.join('\n  ')}`);
}

const cmd = process.argv[2];
if (cmd === 'on') on();
else if (cmd === 'off') off();
else if (cmd === 'guard') guard();
else if (cmd === 'dev') {
  on();
  const child = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'dev'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
  process.on('SIGINT', () => {});
  child.on('exit', () => {
    off();
    process.exit(0);
  });
} else die('استفاده: node scripts/demo.mjs on | off | dev | guard');
