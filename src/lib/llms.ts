// سازندهٔ خالص llms.txt (فشرده) و llms-full.txt (متن کامل) برای مدل‌های زبانی و موتورهای پاسخ (AEO).
// هیچ وابستگی به Astro/Node ندارد؛ داده را endpoint جمع می‌کند (src/lib/llms-data.ts) و اینجا فقط متن ساخته می‌شود.
// اصول: فقط آنچه واقعاً منتشر شده؛ آدرس‌ها مطلق؛ تاریخ‌ها از خود محتوا (نه زمان build)؛ ایمیل‌ها نمی‌آیند.
import { calloutsToPlain } from './callouts';
import type { LinkIndex } from './ai-prompts';

export interface LlmsData {
  /** مثل https://ashimweb.ir (بدون اسلش پایانی) */
  origin: string;
  person: { nameFa: string; nameEn: string; brand: string; headline: string; interests: string[] };
  education: Array<{ institution: string; degree: string; field: string }>;
  social: Array<{ label: string; url: string }>;
  pages: Array<{ title: string; path: string; summary: string }>;
  articles: Array<{ slug: string; title: string; description: string; summary: string | null; date: string; updated?: string; tags: string[]; body: string }>;
  projects: Array<{ slug: string; title: string; summary: string; kind: string; stage: string; tags: string[]; date: string; playable: boolean; links: Array<{ label: string; url: string }> }>;
  library: Array<{
    slug: string;
    title: string;
    kind: 'prompt' | 'skill' | 'model';
    summary: string;
    tags: string[];
    date: string;
    updated?: string;
    generatedBy: 'human' | 'agent';
    variables: string[];
    text?: string;
    model?: { url: string; provider?: string; family: string; license?: string; size?: string };
    body: string;
  }>;
  roadmaps: Array<{ slug: string; title: string; summary: string; date: string; nodes: Array<{ depth: number; title: string; summary?: string; status: 'planned' | 'writing' | 'published' }> }>;
  hasRss: boolean;
}

const KIND: Record<string, string> = { game: 'بازی', tool: 'ابزار', simulation: 'شبیه‌ساز', prototype: 'نمونهٔ اولیه', other: 'پروژه' };
const STAGE: Record<string, string> = { ready: 'آماده', beta: 'آزمایشی', prototype: 'نمونهٔ اولیه' };
const LIB_KIND: Record<string, string> = { prompt: 'پرامپت', skill: 'مهارت', model: 'مدل' };
const FAMILY: Record<string, string> = { language: 'مدل زبانی', vision: 'مدل تصویری', speech: 'مدل گفتار', embedding: 'مدل بردارسازی', other: 'مدل یادگیری ماشین' };
const STATUS: Record<string, string> = { planned: 'برنامه‌ریزی‌شده؛ هنوز منتشر نشده', writing: 'در حال نوشتن؛ هنوز منتشر نشده', published: 'منتشرشده' };

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
const day = (s: string) => String(s).slice(0, 10);

/** اعمال تابع روی خط‌های بیرون از fence کد */
function outsideFences(md: string, fn: (line: string) => string): string {
  let fence = false;
  return md
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => {
      if (/^ {0,3}(```|~~~)/.test(l)) {
        fence = !fence;
        return l;
      }
      return fence ? l : fn(l);
    })
    .join('\n');
}

/** پیوندهای نسبی (/path) را مطلق می‌کند تا متن بیرون از سایت هم معنادار باشد */
export const absolutize = (md: string, origin: string) => outsideFences(md, (l) => l.replace(/\]\((\/(?!\/)[^)\s]*)/g, (_m, p) => `](${origin}${p}`));

/** سطح تیترها را n پله پایین می‌برد (حداکثر ۶): تیتر مقاله ### است، پس ## متن می‌شود #### */
export const shiftHeadings = (md: string, n: number) => outsideFences(md, (l) => l.replace(/^(#{1,6})(?=[ \t]+\S)/, (m) => '#'.repeat(Math.min(6, m.length + n))));

const lastUpdated = (d: LlmsData) => {
  const ds = [...d.articles.flatMap((a) => [a.date, a.updated ?? '']), ...d.library.flatMap((l) => [l.date, l.updated ?? '']), ...d.projects.map((p) => p.date), ...d.roadmaps.map((r) => r.date)].map(day).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x));
  return ds.sort().pop() ?? null;
};

const intro = (d: LlmsData) => {
  const interests = d.person.interests.join('، ');
  const updated = lastUpdated(d);
  return [
    `# ${d.person.nameEn} (${d.person.brand}) — ${d.person.nameFa}`,
    '',
    `> سایت شخصی و ویترین کارهای ${d.person.nameFa}؛ ${d.person.headline}. علایق: ${interests}. سایت فارسی (راست‌به‌چپ) و استاتیک است${updated ? `؛ آخرین به‌روزرسانی محتوا: ${updated}` : ''}.`,
    '',
  ];
};

const aboutLines = (d: LlmsData) => {
  const out = [
    `- صاحب سایت: ${d.person.nameFa} (${d.person.nameEn})؛ نام اختصاری و برند: ${d.person.brand}`,
    `- حوزهٔ کار: ${d.person.headline}`,
    `- علایق: ${d.person.interests.join('، ')}`,
    ...d.education.map((e) => `- تحصیلات: ${e.degree} ${e.field}، ${e.institution}`),
    ...d.social.map((s) => `- ${s.label}: ${s.url}`),
    `- تماس: از صفحهٔ تماس سایت (${d.origin}/contact/)`,
    '- زبان محتوا: فارسی (fa)',
    '- دقت و صداقت: فقط آنچه در این فایل آمده منتشر شده است. تحلیل بازار مالی و ابزارهای آن هنوز ساخته نشده‌اند و فقط به‌عنوان مسیر آینده مطرح‌اند.',
  ];
  return out;
};

/** llms.txt: فشرده؛ فهرست صفحه‌ها، مقاله‌ها، پروژه‌ها و مسیرها با توضیح یک‌خطی (قالب llmstxt.org) */
export function buildLlmsTxt(d: LlmsData): string {
  const abs = (p: string) => `${d.origin}${p}`;
  const out = [...intro(d), '## دربارهٔ این سایت', ...aboutLines(d), ''];
  if (d.pages.length) out.push('## صفحه‌ها', ...d.pages.map((p) => `- [${p.title}](${abs(p.path)}): ${oneLine(p.summary)}`), '');
  if (d.articles.length)
    out.push('## مقاله‌ها', ...d.articles.map((a) => `- [${oneLine(a.title)}](${abs(`/articles/${a.slug}/`)}): ${oneLine(a.description)} (${day(a.updated ?? a.date)})`), '');
  if (d.projects.length)
    out.push('## پروژه‌ها', ...d.projects.map((p) => `- [${oneLine(p.title)}](${abs(`/projects/${p.slug}/`)}): ${KIND[p.kind] ?? 'پروژه'}، ${STAGE[p.stage] ?? p.stage}؛ ${oneLine(p.summary)}`), '');
  if (d.library.length)
    out.push('## کتابخانهٔ هوش مصنوعی', ...d.library.map((l) => `- [${oneLine(l.title)}](${abs(`/ai-library/${l.slug}/`)}): ${LIB_KIND[l.kind]}${l.generatedBy === 'agent' ? ' (تولیدشده با کمک هوش مصنوعی)' : ''}؛ ${oneLine(l.summary)}`), '');
  if (d.roadmaps.length) out.push('## مسیرهای یادگیری', ...d.roadmaps.map((r) => `- [${oneLine(r.title)}](${abs(`/roadmaps/${r.slug}/`)}): ${oneLine(r.summary)}`), '');
  out.push(
    '## Optional',
    `- [متن کامل برای مدل‌های زبانی](${abs('/llms-full.txt')}): متن کامل همهٔ مقاله‌ها و مشخصات پروژه‌ها و مسیرها`,
    `- [نقشهٔ سایت](${abs('/sitemap-index.xml')}): فهرست همهٔ صفحه‌ها با تاریخ به‌روزرسانی`,
    `- [فهرست ماشین‌خوان محتوا](${abs('/llms-articles.json')}): JSON مقاله‌ها، پروژه‌ها و مسیرها با نشانی و توضیح، برای ساخت لینک داخلی درست`,
    ...(d.hasRss ? [`- [خوراک RSS مقاله‌ها](${abs('/rss.xml')})`] : []),
    ''
  );
  return out.join('\n');
}

/** فهرست ماشین‌خوان محتوای منتشرشده (llms-articles.json): Studio آن را در پرامپت AI می‌گذارد تا لینک داخلی فقط به محتوای واقعی باشد */
export function buildLinkIndex(d: LlmsData): LinkIndex {
  return {
    site: d.origin,
    articles: d.articles.map((a) => ({ slug: a.slug, title: oneLine(a.title), description: oneLine(a.description), tags: a.tags })),
    projects: d.projects.map((p) => ({ slug: p.slug, title: oneLine(p.title), summary: oneLine(p.summary) })),
    roadmaps: d.roadmaps.map((r) => ({ slug: r.slug, title: oneLine(r.title), summary: oneLine(r.summary) })),
    library: d.library.map((l) => ({ slug: l.slug, title: oneLine(l.title), kind: l.kind, summary: oneLine(l.summary) })),
    pages: d.pages.map((p) => ({ title: p.title, path: p.path, summary: oneLine(p.summary) })),
  };
}

/** llms-full.txt: متن کامل محتوای منتشرشده */
export function buildLlmsFull(d: LlmsData): string {
  const abs = (p: string) => `${d.origin}${p}`;
  const out = [
    ...intro(d),
    `این فایل متن کامل محتوای منتشرشدهٔ سایت است (برای مدل‌های زبانی و موتورهای پاسخ). نسخهٔ فشرده: ${abs('/llms.txt')}`,
    '',
    '## دربارهٔ صاحب سایت',
    ...aboutLines(d),
    '',
  ];
  if (d.pages.length) {
    out.push('## صفحه‌های سایت', '');
    for (const p of d.pages) out.push(`### ${p.title}`, `- آدرس: ${abs(p.path)}`, oneLine(p.summary), '');
  }
  if (d.articles.length) {
    out.push('## مقاله‌ها', '');
    for (const a of d.articles) {
      out.push(`### ${oneLine(a.title)}`, `- آدرس: ${abs(`/articles/${a.slug}/`)}`, `- تاریخ انتشار: ${day(a.date)}${a.updated ? `؛ به‌روزرسانی: ${day(a.updated)}` : ''}`);
      if (a.tags.length) out.push(`- برچسب‌ها: ${a.tags.join('، ')}`);
      out.push(`- توضیح: ${oneLine(a.description)}`);
      out.push('', shiftHeadings(absolutize(calloutsToPlain(a.body.replace(/^\s+|\s+$/g, '')), d.origin), 2), '');
    }
  }
  if (d.projects.length) {
    out.push('## پروژه‌ها', '');
    for (const p of d.projects) {
      out.push(`### ${oneLine(p.title)}`, `- آدرس: ${abs(`/projects/${p.slug}/`)}`, `- نوع: ${KIND[p.kind] ?? 'پروژه'}؛ وضعیت: ${STAGE[p.stage] ?? p.stage}؛ تاریخ: ${day(p.date)}`);
      if (p.tags.length) out.push(`- برچسب‌ها: ${p.tags.join('، ')}`);
      if (p.playable) out.push(`- اجرای مستقیم در مرورگر: ${abs(`/play/${p.slug}/`)}`);
      for (const l of p.links) out.push(`- ${l.label}: ${l.url}`);
      out.push('', oneLine(p.summary), '');
    }
  }
  if (d.library.length) {
    out.push('## کتابخانهٔ هوش مصنوعی', '');
    for (const l of d.library) {
      out.push(`### ${oneLine(l.title)}`, `- آدرس: ${abs(`/ai-library/${l.slug}/`)}`, `- نوع: ${LIB_KIND[l.kind]}؛ تاریخ: ${day(l.date)}${l.updated ? `؛ به‌روزرسانی: ${day(l.updated)}` : ''}`);
      if (l.tags.length) out.push(`- برچسب‌ها: ${l.tags.join('، ')}`);
      if (l.generatedBy === 'agent') out.push('- تولیدشده با کمک هوش مصنوعی؛ پیش از اتکا بازبینی شود');
      if (l.variables.length) out.push(`- جاهای خالی: ${l.variables.join('، ')}`);
      if (l.model) out.push(`- منبع اصلی: ${l.model.url}`, `- نوع مدل: ${FAMILY[l.model.family] ?? l.model.family}${l.model.provider ? `؛ ارائه‌دهنده: ${l.model.provider}` : ''}${l.model.license ? `؛ مجوز: ${l.model.license}` : ''}${l.model.size ? `؛ اندازه: ${l.model.size}` : ''}`, '- این سایت مدل را نگه نمی‌دارد؛ فقط معرفی است.');
      out.push('', oneLine(l.summary), '');
      if (l.text) {
        const run = Math.max(2, ...[...l.text.matchAll(/`+/g)].map((m) => m[0].length));
        const fence = '`'.repeat(run + 1);
        out.push('متن قابل کپی:', `${fence}text`, l.text.replace(/^\s*\n/, '').replace(/\s+$/, ''), fence, '');
      }
      const body = l.body.replace(/^\s+|\s+$/g, '');
      if (body) out.push(shiftHeadings(absolutize(calloutsToPlain(body), d.origin), 2), '');
    }
  }
  if (d.roadmaps.length) {
    out.push('## مسیرهای یادگیری', '');
    for (const r of d.roadmaps) {
      out.push(`### ${oneLine(r.title)}`, `- آدرس: ${abs(`/roadmaps/${r.slug}/`)}`, `- تاریخ: ${day(r.date)}`, '', oneLine(r.summary), '', 'گره‌ها (وضعیت هر گره صادقانه آمده است):');
      for (const n of r.nodes) out.push(`${'  '.repeat(n.depth - 1)}- ${oneLine(n.title)} [${STATUS[n.status]}]${n.summary ? `: ${oneLine(n.summary)}` : ''}`);
      out.push('');
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}
