import type { ArticleForm } from './rules';

const q = (s: string) => JSON.stringify(s); // رشتهٔ JSON در YAML معتبر است
const arr = (a: string[]) => `[${a.map(q).join(', ')}]`;

export interface ArticleDoc extends ArticleForm {
  draft: boolean;
  generatedBy: 'human' | 'agent';
  updated?: string;
}

export function buildArticleFile(f: ArticleDoc): string {
  const fm = [
    '---',
    `title: ${q(f.title.trim())}`,
    `description: ${q(f.description.trim())}`,
    `date: ${f.date}`,
    ...(f.updated ? [`updated: ${f.updated}`] : []),
    `tags: ${arr(f.tags)}`,
    ...(f.cover ? [`cover: ${q(f.cover)}`, `coverAlt: ${q((f.coverAlt ?? '').trim())}`] : []),
    `related: ${arr(f.related)}`,
    `draft: ${f.draft}`,
    `generatedBy: ${f.generatedBy}`,
    '---',
    '',
  ].join('\n');
  return fm + f.body.replace(/\r\n/g, '\n').trim() + '\n';
}

/** خواندن فایل‌هایی که خود Studio یا Agent با همین قالب می‌سازند (کلید: مقدار، آرایه‌ها JSON). */
export function parseArticleFile(text: string): Partial<ArticleDoc> | null {
  const m = text.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return null;
  const data: Record<string, unknown> = {};
  for (const line of m[1].split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const kv = line.match(/^([A-Za-z]+):\s*(.*)$/);
    if (!kv) continue;
    const v = kv[2].trim();
    try {
      data[kv[1]] = v.startsWith('"') || v.startsWith('[') ? JSON.parse(v) : v === 'true' ? true : v === 'false' ? false : v;
    } catch {
      data[kv[1]] = v.replace(/^["']|["']$/g, '');
    }
  }
  return {
    title: String(data.title ?? ''),
    description: String(data.description ?? ''),
    date: String(data.date ?? '').slice(0, 10),
    updated: data.updated ? String(data.updated).slice(0, 10) : undefined,
    tags: Array.isArray(data.tags) ? (data.tags as string[]) : [],
    cover: data.cover ? String(data.cover) : undefined,
    coverAlt: data.coverAlt ? String(data.coverAlt) : undefined,
    related: Array.isArray(data.related) ? (data.related as string[]) : [],
    draft: data.draft === true,
    generatedBy: data.generatedBy === 'agent' ? 'agent' : 'human',
    body: m[2].trim(),
  };
}

// ───── Copy-for-AI ─────
// پرامپت‌های نوشتن/غنی‌سازی در src/lib/ai-prompts.ts هستند (همراه فهرست محتوای سایت برای لینک داخلی).
/** جای اتصال «پروفایل لحن». فعلاً ثابت و عمومی است. */
export const voiceBlock = () => 'لحن: فارسی روان و صمیمی ولی حرفه‌ای؛ جمله‌های کوتاه تا متوسط؛ بدون اغراق و بدون کلیشه.';

/** پاسخ چسبانده‌شدهٔ AI را به فرم تبدیل می‌کند (با یا بدون قاب ```). */
export function parseAiResponse(text: string): Partial<ArticleDoc> | null {
  let t = text.trim().replace(/^```[a-z]*\n/i, '').replace(/\n```$/, '');
  if (!t.startsWith('---')) return { body: t };
  const doc = parseArticleFile(t);
  return doc ? { ...doc, date: undefined, draft: undefined, generatedBy: 'agent' as const } : null;
}
