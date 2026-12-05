// قاعدهٔ «لینک داخلی» (مشترک بین قواعد مقاله و قواعد کتابخانه). خالص و بدون DOM.
import type { LinkIndex } from './ai-prompts';

export type InternalKind = 'articles' | 'projects' | 'roadmaps' | 'ai-library';

/** پیوندهای داخلی متن (بدون بلوک‌های کد). آدرس کامل دامنهٔ سایت هم به مسیر تبدیل می‌شود. */
export function extractInternalLinks(noCode: string): string[] {
  return [...noCode.matchAll(/(?<!!)\[[^\]]*\]\(\s*(\/(?!\/)[^)\s]*|https?:\/\/(?:www\.)?ashimweb\.ir[^)\s]*)/gi)].map((m) => m[1].replace(/^https?:\/\/(?:www\.)?ashimweb\.ir/i, ''));
}

/** پیوندهایی که به محتوای ناموجود می‌روند (یا به خود آیتم). فهرست قدیمی‌تر بدون کتابخانه، آن نوع را بررسی نمی‌کند. */
export function brokenInternalLinks(internal: string[], index: LinkIndex | null, self: { kind: InternalKind; slug: string }, knownProjects: string[] = []): string[] {
  if (!index) return [];
  const have: Record<InternalKind, Set<string> | null> = {
    articles: new Set(index.articles.map((a) => a.slug)),
    projects: new Set([...index.projects.map((p) => p.slug), ...knownProjects]),
    roadmaps: new Set(index.roadmaps.map((r) => r.slug)),
    'ai-library': index.library ? new Set(index.library.map((l) => l.slug)) : null,
  };
  const broken = new Set<string>();
  for (const href of internal) {
    const m = href.match(/^\/(articles|projects|roadmaps|ai-library)\/([^/#?]+)/);
    if (!m) continue;
    const kind = m[1] as InternalKind;
    const slug = m[2];
    if (kind === self.kind && slug === self.slug) broken.add(`${href} (خود همین مورد)`);
    else if (have[kind] && !have[kind]!.has(slug)) broken.add(href);
  }
  return [...broken];
}

/** آدرسی که بیش از یک بار لینک شده؟ */
export const hasDuplicateLinks = (internal: string[]) => new Set(internal.map((h) => h.split(/[#?]/)[0])).size < internal.length;
