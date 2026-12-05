import type { ZipItem } from './zip';
import { readZip } from './zip';
import { slugOk, type Issue } from './rules';

const q = (s: string) => JSON.stringify(s);

export const MAX_FILE = 50 * 1024 * 1024; // بالاتر از این: خطا (محدودیت GitHub ۱۰۰ مگابایت است و API سنگین می‌شود)
export const WARN_TOTAL = 25 * 1024 * 1024;
export const MAX_FILES = 1500;

const JUNK = /(^|\/)(\.git|__MACOSX|node_modules|\.DS_Store|Thumbs\.db)(\/|$)/;

export interface ProjectForm {
  slug: string;
  title: string;
  summary: string;
  kind: string;
  stage: string;
  tags: string[];
  date: string;
  embedType: 'local' | 'external' | 'none';
  url: string;
  height: number;
  sandbox: '' | 'trusted' | 'strict';
  links: Array<{ label: string; url: string }>;
  cover?: string;
  coverAlt?: string;
  featured: boolean;
}

export function buildProjectYaml(f: ProjectForm): string {
  const lines = [
    `title: ${q(f.title.trim())}`,
    `summary: ${q(f.summary.trim())}`,
    `kind: ${f.kind}`,
    `stage: ${f.stage}`,
    `tags: [${f.tags.map(q).join(', ')}]`,
    `date: ${f.date}`,
    ...(f.cover ? [`cover: ${q(f.cover)}`, `coverAlt: ${q((f.coverAlt ?? '').trim())}`] : []),
    'embed:',
    `  type: ${f.embedType}`,
    ...(f.embedType === 'local' ? [`  path: "index.html"`] : []),
    ...(f.embedType === 'external' ? [`  url: ${q(f.url.trim())}`] : []),
    ...(f.embedType !== 'none' ? [`  height: ${f.height}`] : []),
    ...(f.sandbox ? [`  sandbox: ${f.sandbox}`] : []),
    ...(f.links.length ? ['links:', ...f.links.flatMap((l) => [`  - label: ${q(l.label)}`, `    url: ${q(l.url)}`])] : ['links: []']),
    'showInPortfolio: true',
    `featured: ${f.featured}`,
    'published: true',
    '',
  ];
  return lines.join('\n');
}

export const parseLinks = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [label, ...rest] = l.split('|');
      return { label: label.trim(), url: rest.join('|').trim() };
    })
    .filter((l) => l.label && /^https?:\/\//i.test(l.url));

export interface Imported {
  files: ZipItem[];
  issues: Issue[];
  total: number;
  suggestedSlug: string;
}

const norm = (p: string) => p.replace(/\\/g, '/').replace(/^\.\//, '');

/** فایل‌های پوشه (webkitdirectory) یا zip را به فهرست {path,data} تبدیل و اعتبارسنجی می‌کند. هیچ فایلی دست‌کاری نمی‌شود. */
export async function importProject(fileList: File[], zip?: File): Promise<Imported> {
  let raw: ZipItem[] = [];
  let suggested = '';
  if (zip) {
    raw = await readZip(await zip.arrayBuffer());
    suggested = zip.name.replace(/\.zip$/i, '');
  } else {
    raw = await Promise.all(fileList.map(async (f) => ({ path: (f as any).webkitRelativePath || f.name, data: new Uint8Array(await f.arrayBuffer()) })));
    suggested = (raw[0]?.path ?? '').split('/')[0] ?? '';
  }
  let files = raw.map((f) => ({ path: norm(f.path), data: f.data })).filter((f) => !JUNK.test(f.path));
  // اگر همه‌چیز زیر یک پوشهٔ بالا است، آن را حذف کن
  const tops = new Set(files.map((f) => f.path.split('/')[0]));
  if (tops.size === 1 && files.every((f) => f.path.includes('/'))) {
    const t = [...tops][0];
    suggested = suggested || t;
    files = files.map((f) => ({ path: f.path.slice(t.length + 1), data: f.data }));
  }
  const issues: Issue[] = [];
  const add = (level: Issue['level'], id: string, msg: string) => issues.push({ level, id, msg });

  const bad = files.filter((f) => f.path.includes('..') || f.path.startsWith('/') || f.path.includes('//'));
  if (bad.length) add('error', 'path', `مسیر ناامن در فایل‌ها: ${bad[0].path}`);
  if (!files.some((f) => f.path === 'index.html')) add('error', 'index', 'فایل index.html در ریشهٔ پروژه نیست.');
  if (files.length > MAX_FILES) add('error', 'count', `تعداد فایل‌ها (${files.length}) بیش از ${MAX_FILES} است.`);
  const total = files.reduce((s, f) => s + f.data.length, 0);
  const big = files.find((f) => f.data.length > MAX_FILE);
  if (big) add('error', 'big', `فایل «${big.path}» بزرگ‌تر از ۵۰ مگابایت است.`);
  if (total > WARN_TOTAL) add('warn', 'total', `حجم کل ${(total / 1048576).toFixed(1)} مگابایت است؛ مخزن GitHub را سنگین می‌کند.`);

  const dec = new TextDecoder();
  const abs = new Set<string>();
  const ext = new Set<string>();
  for (const f of files) {
    if (!/\.(html?|css|js|mjs)$/i.test(f.path) || f.data.length > 2_000_000) continue;
    const t = dec.decode(f.data);
    for (const m of t.matchAll(/(?:src|href)\s*=\s*["'](\/[^"'/][^"']*)["']|url\(\s*["']?(\/[^"')/][^"')]*)/gi)) abs.add(`${f.path} → ${m[1] ?? m[2]}`);
    for (const m of t.matchAll(/<(?:script|link|img|iframe)[^>]+(?:src|href)\s*=\s*["'](https?:\/\/[^"']+)["']/gi)) {
      if (!/rel\s*=\s*["']?(canonical|alternate)/i.test(m[0])) ext.add(`${f.path} → ${m[1]}`);
    }
  }
  if (abs.size) add('warn', 'abs', `مسیر مطلق «/…» زیر /play/<slug>/ کار نمی‌کند (مثال: ${[...abs][0]}). فایل‌ها تغییر داده نمی‌شوند؛ در خود پروژه مسیر را نسبی کنید. (${abs.size} مورد)`);
  if (ext.size) add('warn', 'ext', `وابستگی بیرونی (CDN یا سایت دیگر) هست؛ سایت pbh مستقل است و اگر آن آدرس باز نشود بازی خراب می‌شود (مثال: ${[...ext][0]}). (${ext.size} مورد)`);
  if (!issues.some((i) => i.level === 'error')) add('ok', 'ok', `${files.length} فایل، ${(total / 1024).toFixed(0)} کیلوبایت.`);
  return { files, issues, total, suggestedSlug: suggested.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') };
}

export function validateProjectForm(f: ProjectForm, hasFiles: boolean, existing: string[]): Issue[] {
  const out: Issue[] = [];
  const add = (level: Issue['level'], id: string, msg: string) => out.push({ level, id, msg });
  if (!slugOk(f.slug)) add('error', 'slug', 'نشانی (slug) باید انگلیسی، حروف کوچک و خط‌تیره باشد.');
  else if (existing.includes(f.slug)) add('warn', 'exists', 'پروژه‌ای با این نشانی از قبل هست؛ انتشار آن را جایگزین می‌کند.');
  if (f.title.trim().length < 2) add('error', 'title', 'عنوان را بنویسید.');
  const sl = [...f.summary.trim()].length;
  if (sl < 10 || sl > 200) add('error', 'summary', `خلاصه باید ۱۰ تا ۲۰۰ نویسه باشد (الان ${sl}).`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) add('error', 'date', 'تاریخ معتبر نیست.');
  if (f.embedType === 'local' && !hasFiles) add('error', 'files', 'برای نوع «فایل‌های خودم» پوشه یا zip پروژه را انتخاب کنید.');
  if (f.embedType === 'external' && !/^https:\/\/.+/i.test(f.url.trim())) add('error', 'url', 'آدرس سایت بیرونی باید با https:// شروع شود.');
  if (f.cover && !(f.coverAlt ?? '').trim()) add('error', 'cover', 'برای تصویر شاخص متن جایگزین بنویسید.');
  return out;
}
