// قواعد سئو و سبک برای مقالهٔ فارسی (قطعی، بدون مدل)
import { extractSummary, splitCallouts, summaryIsFirst } from '~/lib/callouts';
import { LINKS_MAX, LINKS_MIN, faDigits as fa, type LinkIndex } from '~/lib/ai-prompts';
import { extractInternalLinks, brokenInternalLinks, hasDuplicateLinks } from '~/lib/links-check';

export interface Issue {
  level: 'error' | 'warn' | 'ok';
  id: string;
  msg: string;
}

export interface ArticleForm {
  title: string;
  slug: string;
  description: string;
  date: string;
  tags: string[];
  cover?: string;
  coverAlt?: string;
  related: string[];
  body: string;
}

const stripMd = (s: string) =>
  s
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^:::.*$/gm, ' ')
    .replace(/[#>*_~\-|]/g, ' ');

export const wordCount = (s: string) => stripMd(s).split(/\s+/).filter(Boolean).length;
export const slugOk = (s: string) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s);

export function validateArticle(f: ArticleForm, knownProjects: string[] = [], index: LinkIndex | null = null): Issue[] {
  const out: Issue[] = [];
  const add = (level: Issue['level'], id: string, msg: string) => out.push({ level, id, msg });
  const tl = [...f.title.trim()].length;
  if (tl < 5) add('error', 'title', 'عنوان خیلی کوتاه است (حداقل ۵ نویسه).');
  else if (tl < 20 || tl > 70) add('warn', 'title', `طول عنوان ${tl} نویسه است؛ برای نتیجهٔ جست‌وجو ۲۰ تا ۷۰ مناسب‌تر است.`);
  else add('ok', 'title', 'طول عنوان مناسب است.');

  if (!slugOk(f.slug)) add('error', 'slug', 'نشانی (slug) باید انگلیسی، با حروف کوچک و خط‌تیره باشد؛ مثل my-first-article.');
  else add('ok', 'slug', 'نشانی معتبر است.');

  const dl = [...f.description.trim()].length;
  if (dl < 20) add('error', 'desc', 'توضیح متا خیلی کوتاه است (حداقل ۲۰ نویسه).');
  else if (dl > 200) add('error', 'desc', 'توضیح متا بیش از ۲۰۰ نویسه است و ساخته نمی‌شود.');
  else if (dl < 70 || dl > 160) add('warn', 'desc', `طول توضیح متا ${dl} نویسه است؛ ۷۰ تا ۱۶۰ بهتر است.`);
  else add('ok', 'desc', 'طول توضیح متا مناسب است.');

  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date) || Number.isNaN(Date.parse(f.date))) add('error', 'date', 'تاریخ معتبر نیست (قالب 2026-10-24).');

  if (f.tags.length === 0) add('warn', 'tags', 'حداقل یک برچسب بگذارید.');
  else if (f.tags.length > 5) add('warn', 'tags', 'بیش از ۵ برچسب زیاد است.');

  if (f.cover && !(f.coverAlt ?? '').trim()) add('error', 'cover', 'برای تصویر شاخص متن جایگزین (alt) بنویسید.');

  const body = f.body;
  // جعبه‌های راهنما (:::summary و …): خطای نحوی build را می‌شکند؛ پس اینجا خطا است
  const co = splitCallouts(body);
  for (const i of co.issues.slice(0, 4)) add('error', 'callout', `جعبهٔ راهنما (خط ${i.line}): ${i.msg}`);
  if (co.issues.length === 0) {
    const sum = extractSummary(body);
    if (!sum) add('warn', 'summary', 'خلاصهٔ ابتدای مقاله (:::summary) ندارید؛ برای خوانندهٔ کم‌حوصله و فهم موتور جست‌وجو دو سه جمله خلاصه بنویسید.');
    else {
      const sw = sum.split(/\s+/).filter(Boolean).length;
      if (!summaryIsFirst(body)) add('warn', 'summary-pos', 'خلاصه (:::summary) باید اولین بلوک متن، قبل از اولین تیتر باشد.');
      else if (sw < 15 || sw > 80) add('warn', 'summary-len', `خلاصه ${sw} واژه است؛ ۱۵ تا ۸۰ واژه مناسب است.`);
      else add('ok', 'summary', 'خلاصهٔ ابتدای مقاله هست.');
    }
  }
  const words = wordCount(body);
  if (words < 120) add('error', 'words', `متن فقط ${words} واژه است؛ حداقل ۱۲۰ واژه لازم است.`);
  else if (words < 300) add('warn', 'words', `متن ${words} واژه است؛ برای مقالهٔ کامل حدود ۳۰۰ واژه یا بیشتر بهتر است.`);
  else add('ok', 'words', `${words} واژه.`);

  const noCode = body.replace(/```[\s\S]*?```/g, '');
  const heads = [...noCode.matchAll(/^(#{1,6})\s+\S/gm)].map((m) => m[1].length);
  if (heads.includes(1)) add('error', 'h1', 'در متن تیتر H1 (یک #) نگذارید؛ عنوان خودش H1 صفحه است. از ## شروع کنید.');
  if (heads.filter((h) => h === 2).length < 2) add('warn', 'h2', 'حداقل دو تیتر ## برای ساختار متن بگذارید.');
  for (let i = 1; i < heads.length; i++) if (heads[i] - heads[i - 1] > 1) { add('warn', 'hskip', 'سطح تیترها پرش دارد (مثلاً ## بعد از ####).'); break; }

  if ([...noCode.matchAll(/!\[\s*\]\(/g)].length) add('error', 'alt', 'تصویری بدون متن جایگزین (alt) هست.');
  if (/\]\(\s*javascript:/i.test(body)) add('error', 'js-link', 'پیوند javascript: مجاز نیست.');
  if (/<\/?(script|iframe|style|object|embed)\b/i.test(noCode)) add('error', 'html', 'تگ‌های script/iframe/style مجاز نیستند.');
  // لینک داخلی: ۳ تا ۵ (هم‌راستا با پرامپت AI) و فقط به محتوایی که واقعاً وجود دارد
  const internal = extractInternalLinks(noCode);
  const n = internal.length;
  if (n === 0) add('warn', 'internal', `پیوند داخلی ندارید؛ ${fa(LINKS_MIN)} تا ${fa(LINKS_MAX)} پیوند به مقاله‌ها و پروژه‌های دیگر سایت پیشنهاد می‌شود.`);
  else if (n < LINKS_MIN) add('warn', 'internal', `فقط ${fa(n)} پیوند داخلی دارید؛ ${fa(LINKS_MIN)} تا ${fa(LINKS_MAX)} پیشنهاد می‌شود.`);
  else if (n > LINKS_MAX) add('warn', 'internal', `${fa(n)} پیوند داخلی زیاد است؛ ${fa(LINKS_MIN)} تا ${fa(LINKS_MAX)} مناسب است.`);
  else add('ok', 'internal', `${fa(n)} پیوند داخلی دارید.`);
  if (index) {
    const broken = brokenInternalLinks(internal, index, { kind: 'articles', slug: f.slug }, knownProjects).map((x) => x.replace('(خود همین مورد)', '(خود همین مقاله)'));
    if (broken.length) add('warn', 'internal-broken', `پیوند داخلی به محتوایی که منتشر نشده یا وجود ندارد: ${broken.slice(0, 3).join('، ')}`);
    if (hasDuplicateLinks(internal)) add('warn', 'internal-dup', 'یک آدرس داخلی را بیش از یک بار لینک کرده‌اید؛ هر آدرس یک بار کافی است.');
  }

  const longPara = noCode.split(/\n\s*\n/).some((p) => wordCount(p) > 120);
  if (longPara) add('warn', 'para', 'یک بند بیش از ۱۲۰ واژه است؛ آن را بشکنید.');

  // سبک فارسی
  const all = `${f.title}\n${f.description}\n${body}`;
  if (/[كي]/.test(all)) add('warn', 'ar-letters', 'حروف عربی «ك» یا «ي» دارید؛ به «ک» و «ی» فارسی تبدیل کنید.');
  if (/(^|\s)ن?می\s+[\u0600-\u06FF]{2,}/.test(all)) add('warn', 'zwnj', 'بعد از «می» نیم‌فاصله بگذارید (مثلاً «می‌کنم» نه «می کنم»).');
  if (/ {2,}[^\s]/.test(noCode.replace(/^\s+/gm, ''))) add('warn', 'spaces', 'فاصلهٔ دوبل در متن هست.');
  if (/\s[،؛؟!:.](?=\s|$)/.test(noCode)) add('warn', 'punct', 'قبل از علامت نگارشی فاصله نگذارید.');

  const missing = f.related.filter((r) => knownProjects.length && !knownProjects.includes(r));
  if (missing.length) add('warn', 'related', `پروژه‌های مرتبط ناشناخته: ${missing.join('، ')}`);
  return out;
}
