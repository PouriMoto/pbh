// فایل آیتم کتابخانهٔ AI (src/content/ai-library/<slug>/index.md): ساخت، خواندن و قواعد. خالص و بدون DOM.
// متن قابل کپی بایت‌به‌بایت در یک بلوک YAML (`|-`، یا `|2-` وقتی اول متن فاصله/خط خالی است) ذخیره و با js-yaml خوانده می‌شود.
import yaml from 'js-yaml';
import { extractSummary, splitCallouts } from './callouts';
import type { LinkIndex } from './ai-prompts';
import { brokenInternalLinks, extractInternalLinks, hasDuplicateLinks } from './links-check';

export type LibKind = 'prompt' | 'skill' | 'model';
export interface LibModel {
  url: string;
  provider: string;
  family: 'language' | 'vision' | 'speech' | 'embedding' | 'other';
  license: string;
  size: string;
}
export interface LibraryForm {
  kind: LibKind;
  title: string;
  slug: string;
  summary: string;
  tags: string[];
  date: string;
  updated?: string;
  published: boolean;
  generatedBy: 'human' | 'agent';
  text: string;
  variables: string[];
  model: LibModel;
  /** توضیح Markdown زیر front matter */
  body: string;
}
export interface LibIssue {
  level: 'error' | 'warn' | 'ok';
  id: string;
  msg: string;
}

export const emptyModel = (): LibModel => ({ url: '', provider: '', family: 'language', license: '', size: '' });
export const emptyLibrary = (): LibraryForm => ({
  kind: 'prompt',
  title: '',
  slug: '',
  summary: '',
  tags: [],
  date: '',
  published: true,
  generatedBy: 'human',
  text: '',
  variables: [],
  model: emptyModel(),
  body: '',
});

const q = (s: string) => JSON.stringify(s); // رشتهٔ JSON در YAML معتبر است
const arr = (a: string[]) => `[${a.map(q).join(', ')}]`;
const IND = '  ';

/** متن چندخطی را به‌صورت بلوک YAML می‌نویسد. پایان‌های خط (\n) انتهای متن حذف می‌شود (`|-`). */
export function yamlBlock(key: string, text: string): string {
  const t = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  const lines = t.split('\n');
  // خط خالی یا فاصله‌دار پیش از اولین خط واقعی، یا فاصله در اول اولین خط واقعی ← نشانگر تورفتگی صریح لازم است
  const firstReal = lines.findIndex((l) => l.trim() !== '');
  const needsIndicator = firstReal > 0 || (firstReal === 0 && /^[ \t]/.test(lines[0])) || firstReal === -1;
  const head = `${key}: |${needsIndicator ? '2' : ''}-`;
  return [head, ...lines.map((l) => (l === '' ? '' : IND + l))].join('\n');
}

export function buildLibraryFile(f: LibraryForm): string {
  const isModel = f.kind === 'model';
  const fm: string[] = [
    '---',
    `title: ${q(f.title.trim())}`,
    `kind: ${f.kind}`,
    `summary: ${q(f.summary.trim())}`,
    `tags: ${arr(f.tags)}`,
    `date: ${f.date}`,
    ...(f.updated ? [`updated: ${f.updated}`] : []),
    `published: ${f.published}`,
    `generatedBy: ${f.generatedBy}`,
  ];
  if (!isModel) {
    if (f.variables.length) fm.push('variables:', ...f.variables.map((v) => `${IND}- ${q(v)}`));
    fm.push(yamlBlock('text', f.text));
  } else {
    fm.push('model:', `${IND}url: ${q(f.model.url.trim())}`);
    if (f.model.provider.trim()) fm.push(`${IND}provider: ${q(f.model.provider.trim())}`);
    fm.push(`${IND}family: ${f.model.family}`);
    if (f.model.license.trim()) fm.push(`${IND}license: ${q(f.model.license.trim())}`);
    if (f.model.size.trim()) fm.push(`${IND}size: ${q(f.model.size.trim())}`);
  }
  fm.push('---', '');
  const body = f.body.replace(/\r\n/g, '\n').trim();
  return fm.join('\n') + (body ? body + '\n' : '');
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'string' ? v.slice(0, 10) : '');
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

/** خواندن فایلی که Studio، Agent یا خود شما نوشته‌اید. اگر ساختار خراب باشد null. */
export function parseLibraryFile(text: string): Partial<LibraryForm> | null {
  const m = text.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return null;
  let d: Record<string, unknown>;
  try {
    const parsed = yaml.load(m[1]);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    d = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  const kind = d.kind === 'skill' || d.kind === 'model' ? d.kind : 'prompt';
  const mod = (d.model && typeof d.model === 'object' ? d.model : {}) as Record<string, unknown>;
  const fam = str(mod.family);
  return {
    kind,
    title: str(d.title),
    summary: str(d.summary),
    tags: Array.isArray(d.tags) ? d.tags.map(str) : [],
    date: iso(d.date),
    updated: d.updated ? iso(d.updated) : undefined,
    published: d.published !== false,
    generatedBy: d.generatedBy === 'agent' ? 'agent' : 'human',
    text: kind === 'model' ? '' : str(d.text),
    variables: Array.isArray(d.variables) ? d.variables.map(str) : [],
    model: {
      url: str(mod.url),
      provider: str(mod.provider),
      family: (['language', 'vision', 'speech', 'embedding', 'other'].includes(fam) ? fam : 'language') as LibModel['family'],
      license: str(mod.license),
      size: str(mod.size),
    },
    body: m[2].trim(),
  };
}

// ───── رمز و توکن داخل متن ─────
const SECRET_PATTERNS: Array<[string, RegExp]> = [
  ['توکن GitHub', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
  ['کلید API (قالب sk-)', /\bsk-[A-Za-z0-9_-]{20,}/],
  ['کلید دسترسی AWS', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['کلید API گوگل', /\bAIza[0-9A-Za-z_-]{35}/],
  ['توکن Slack', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['توکن JWT', /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/],
  ['سربرگ Bearer', /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/],
  ['کلید خصوصی', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['رمز یا کلید نوشته‌شده', /\b(?:api[_-]?key|secret|token|passw(?:or)?d)\b[ \t]*[:=][ \t]*["']?[A-Za-z0-9_\-/+=]{16,}/i],
];
/** فقط «نوع» رمزهای پیداشده را برمی‌گرداند، هرگز خود رمز را. */
export function findSecrets(text: string): string[] {
  const out: string[] = [];
  for (const [name, re] of SECRET_PATTERNS) if (re.test(text) && !out.includes(name)) out.push(name);
  return out;
}

const toAscii = (s: string) => s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u0085\u2028\u2029\uFEFF]/;
const slugOk = (s: string) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s);

export interface LibraryCheckCtx {
  existingSlugs: string[];
  /** ویرایش آیتم موجود: slug تکراری خطا نیست */
  editing: boolean;
  index: LinkIndex | null;
}

export function validateLibrary(f: LibraryForm, ctx: LibraryCheckCtx): LibIssue[] {
  const out: LibIssue[] = [];
  const add = (level: LibIssue['level'], id: string, msg: string) => out.push({ level, id, msg });
  const tl = [...f.title.trim()].length;
  if (tl < 3) add('error', 'title', 'عنوان خیلی کوتاه است (حداقل ۳ نویسه).');
  else add('ok', 'title', 'عنوان درست است.');

  if (!slugOk(f.slug)) add('error', 'slug', 'نشانی (slug) باید انگلیسی، با حروف کوچک و خط‌تیره باشد؛ مثل my-prompt.');
  else if (f.slug === 'example') add('error', 'slug', 'نشانی «example» رزرو است؛ نام دیگری بگذارید.');
  else if (!ctx.editing && ctx.existingSlugs.includes(f.slug)) add('error', 'slug-dup', 'آیتمی با همین نشانی از قبل هست؛ نشانی دیگری بگذارید یا آن را از فهرست باز کنید.');
  else add('ok', 'slug', 'نشانی معتبر است.');

  const sl = [...f.summary.trim()].length;
  if (sl < 10) add('error', 'summary', 'خلاصه خیلی کوتاه است (حداقل ۱۰ نویسه).');
  else if (sl > 200) add('error', 'summary', 'خلاصه بیش از ۲۰۰ نویسه است و ساخته نمی‌شود.');
  else add('ok', 'summary', 'طول خلاصه مناسب است.');

  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date) || Number.isNaN(Date.parse(f.date))) add('error', 'date', 'تاریخ معتبر نیست (قالب 2026-11-29).');

  if (f.kind === 'model') {
    let ok = false;
    try {
      ok = new URL(f.model.url.trim()).protocol === 'https:';
    } catch {
      ok = false;
    }
    if (!ok) add('error', 'model-url', 'آدرس منبع اصلی مدل باید یک لینک https معتبر باشد (مثلاً صفحهٔ مدل در Hugging Face).');
  } else {
    const n = [...f.text.trim()].length;
    if (n < 30) add('error', 'text', `متن قابل کپی ${n} نویسه است؛ دست‌کم ۳۰ نویسه لازم است.`);
    else add('ok', 'text', 'متن قابل کپی هست.');
    if (f.variables.some((v) => !v.trim())) add('warn', 'vars', 'یک «جای خالی» خالی است؛ حذفش کنید.');
  }

  // نویسهٔ کنترلی: YAML آن را نمی‌پذیرد و فایل خراب می‌شود
  const all = [f.title, f.summary, f.text, f.body, ...f.variables, ...f.tags, f.model.url, f.model.provider, f.model.license, f.model.size].join('\n');
  if (CTRL_RE.test(all)) add('error', 'ctrl', 'در متن نویسهٔ کنترلی نامرئی هست (مثلاً از کپی از PDF)؛ متن را یک بار در یک ویرایشگر ساده بچسبانید و دوباره کپی کنید.');

  // رمز و توکن: خطا (پیام فقط نوع را می‌گوید)
  const fields: Array<[string, string]> = [
    ['عنوان', f.title],
    ['خلاصه', f.summary],
    ['متن قابل کپی', f.text],
    ['توضیح', f.body],
    ['جای‌های خالی', f.variables.join('\n')],
    ['مشخصات مدل', Object.values(f.model).join('\n')],
  ];
  for (const [label, val] of fields) for (const kind of findSecrets(val)) add('error', 'secret', `در «${label}» چیزی شبیه ${kind} پیدا شد. رمز و توکن هرگز نباید در مخزن عمومی بیاید؛ آن را بردارید (و اگر واقعی بود، همین الان آن را در سرویس مربوط باطل کنید).`);

  // اطلاعات شخصی: هشدار
  const ascii = toAscii(all);
  if (/[\w.+-]+@[\w-]+\.[\w.-]+/.test(ascii)) add('warn', 'email', 'در متن چیزی شبیه آدرس ایمیل هست؛ مطمئن شوید می‌خواهید عمومی شود.');
  if (/(?<![\d])(?:\+98|0098|0)?9\d{9}(?![\d])/.test(ascii.replace(/[\s-]/g, ''))) add('warn', 'phone', 'در متن چیزی شبیه شمارهٔ موبایل هست؛ مطمئن شوید می‌خواهید عمومی شود.');

  // توضیح Markdown
  const co = splitCallouts(f.body);
  for (const i of co.issues.slice(0, 4)) add('error', 'callout', `جعبهٔ راهنما در توضیح (خط ${i.line}): ${i.msg}`);
  if (f.body.trim() && co.issues.length === 0 && !extractSummary(f.body)) add('warn', 'no-summary', 'توضیح، بلوک خلاصه (:::summary) ندارد؛ دو سه جمله خلاصه برای خوانندهٔ کم‌حوصله و موتور جست‌وجو مفید است.');
  if (!f.body.trim()) add('warn', 'no-body', 'توضیحی ننوشته‌اید؛ یک یا دو بند دربارهٔ کاربرد و روش استفاده بنویسید.');

  // لینک داخلی ناموجود: هشدار
  const noCode = `${f.body}\n${f.text}`.replace(/```[\s\S]*?```/g, '');
  const internal = extractInternalLinks(noCode);
  if (ctx.index && internal.length) {
    const broken = brokenInternalLinks(internal, ctx.index, { kind: 'ai-library', slug: f.slug });
    if (broken.length) add('warn', 'internal-broken', `پیوند داخلی به محتوایی که منتشر نشده یا وجود ندارد: ${broken.slice(0, 3).join('، ')}`);
    if (hasDuplicateLinks(internal)) add('warn', 'internal-dup', 'یک آدرس داخلی را بیش از یک بار لینک کرده‌اید.');
  }
  if (f.tags.length === 0) add('warn', 'tags', 'حداقل یک برچسب بگذارید.');
  return out;
}

/** فایل‌های قابل commit (فقط یک فایل: index.md) */
export const libraryPath = (slug: string) => `src/content/ai-library/${slug}/index.md`;
