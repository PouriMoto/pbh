// لینک داخلی: نامزدهای مرتبط (BM25) و اجرای قاعدهٔ «فقط از فهرست واقعی، ۳ تا ۵ عدد، هر آدرس یک بار»
import { LINKS_MAX, LINKS_MIN, type AgentLink, type LinkIndex } from '~/lib/ai-prompts';
import { libraryPath } from '~/lib/ai-library';
import { Bm25 } from './bm25';
import { oneLine } from './text';

export function allTargets(index: LinkIndex | null, selfSlug?: string): AgentLink[] {
  if (!index) return [];
  return [
    ...index.articles.filter((a) => a.slug !== selfSlug).map((a) => ({ path: `/articles/${a.slug}/`, title: oneLine(a.title), description: `${oneLine(a.description)} ${a.tags.join(' ')}`.trim() })),
    ...index.projects.map((p) => ({ path: `/projects/${p.slug}/`, title: oneLine(p.title), description: oneLine(p.summary) })),
    ...index.roadmaps.map((r) => ({ path: `/roadmaps/${r.slug}/`, title: oneLine(r.title), description: oneLine(r.summary) })),
    ...(index.library ?? []).map((l) => ({ path: libraryPath(l.slug), title: oneLine(l.title), description: oneLine(l.summary) })),
  ];
}

/** نامزدها: مرتبط‌ترین‌ها؛ اگر کمتر از ۳ مورد مرتبط بود با مقاله‌ها و بقیهٔ فهرست تا ۳ تکمیل می‌شود (فقط از موجودی واقعی). */
export function linkCandidates(index: LinkIndex | null, query: string, selfSlug?: string, max = LINKS_MAX): AgentLink[] {
  const all = allTargets(index, selfSlug);
  if (!all.length) return [];
  const hits = new Bm25(all, (x) => `${x.title} ${x.title} ${x.description}`).search(query, max).map((h) => h.item);
  const out = [...hits];
  for (const t of all) {
    if (out.length >= Math.min(LINKS_MIN, all.length)) break;
    if (!out.includes(t)) out.push(t);
  }
  return out.slice(0, max);
}

const norm = (p: string) => p.split(/[#?]/)[0].replace(/\/?$/, '/');

export interface EnforceResult {
  body: string;
  kept: string[];
  removed: string[];
}

/**
 * هر پیوند داخلی که در فهرست نیست، به خود مقاله می‌رود، تکراری است، در خلاصه/تیتر است یا از سقف ۵ بیشتر است، به متن ساده تبدیل می‌شود.
 * بلوک‌های کد دست‌نخورده می‌مانند. هیچ پیوندی ساخته نمی‌شود.
 */
export function enforceLinks(body: string, index: LinkIndex | null, selfSlug: string): EnforceResult {
  const valid = new Set<string>([...(index?.articles ?? []).filter((a) => a.slug !== selfSlug).map((a) => `/articles/${a.slug}/`), ...(index?.projects ?? []).map((p) => `/projects/${p.slug}/`), ...(index?.roadmaps ?? []).map((r) => `/roadmaps/${r.slug}/`), ...(index?.library ?? []).map((l) => libraryPath(l.slug)), ...(index?.pages ?? []).map((p) => norm(p.path))]);
  const kept: string[] = [];
  const removed: string[] = [];
  let inFence = false;
  let inSummary = false;
  const out = body.split('\n').map((line) => {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      return line;
    }
    if (inFence) return line;
    if (/^:::\s*summary\b/i.test(line)) inSummary = true;
    else if (/^:::\s*$/.test(line)) inSummary = false;
    const heading = /^#{1,6}\s/.test(line);
    return line.replace(/(!?)\[([^\]]*)\]\((\/(?!\/)[^)\s]*)\)/g, (m, bang: string, text: string, href: string) => {
      if (bang) return m;
      const p = norm(href);
      const ok = valid.has(p) && !kept.includes(p) && kept.length < LINKS_MAX && !inSummary && !heading;
      if (ok) {
        kept.push(p);
        return m;
      }
      removed.push(p);
      return text;
    });
  });
  return { body: out.join('\n'), kept, removed };
}
