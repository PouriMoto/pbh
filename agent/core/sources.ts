// خواندن محتوای منتشرشدهٔ سایت: فهرست لینک (JSON ← llms.txt ← sitemap) و متن مقاله‌ها برای RAG
import type { LinkIndex } from '~/lib/ai-prompts';
import type { RagDoc } from './types';

const one = (s: string) => s.replace(/\s+/g, ' ').trim();
const slugOf = (url: string, kind: string) => url.match(new RegExp(`/${kind}/([a-z0-9]+(?:-[a-z0-9]+)*)/?(?:[#?].*)?$`))?.[1] ?? '';

/** مقاله‌ها از llms-full.txt (بخش «مقاله‌ها»؛ هر مقاله با «### عنوان» شروع می‌شود، تیترهای بدنه ≥ ####) */
export function docsFromLlmsFull(text: string): RagDoc[] {
  const t = text.replace(/\r\n/g, '\n');
  const start = t.search(/^## مقاله‌ها\s*$/m);
  if (start < 0) return [];
  const rest = t.slice(start).replace(/^## مقاله‌ها\s*\n/, '');
  const end = rest.search(/^## (?!#)/m);
  const sect = end < 0 ? rest : rest.slice(0, end);
  const docs: RagDoc[] = [];
  for (const chunk of sect.split(/^### /m).slice(1)) {
    const lines = chunk.split('\n');
    const title = one(lines[0]);
    const slug = slugOf(lines.find((l) => l.startsWith('- آدرس:')) ?? '', 'articles');
    if (!title || !slug) continue;
    const description = one((lines.find((l) => l.startsWith('- توضیح:')) ?? '').replace('- توضیح:', ''));
    const tags = one((lines.find((l) => l.startsWith('- برچسب‌ها:')) ?? '').replace('- برچسب‌ها:', ''))
      .split(/[،,]/)
      .map((x) => x.trim())
      .filter(Boolean);
    const bi = lines.findIndex((l, i) => i > 0 && l.trim() === '' && !lines.slice(1, i).some((x) => !x.startsWith('- ') && x.trim()));
    docs.push({ slug, title, description, tags, body: lines.slice(bi < 0 ? lines.length : bi + 1).join('\n').trim() });
  }
  return docs;
}

const LINE = /^- \[([^\]]+)\]\(([^)\s]+)\)(?::\s*(.*))?$/;
const path = (u: string) => {
  try {
    return new URL(u, 'https://x.invalid').pathname;
  } catch {
    return u;
  }
};

/** جایگزین ۱: llms.txt */
export function indexFromLlmsTxt(text: string, site = ''): LinkIndex {
  const idx: LinkIndex = { site, articles: [], projects: [], roadmaps: [], library: [], pages: [] };
  let sec = '';
  for (const raw of text.replace(/\r\n/g, '\n').split('\n')) {
    if (raw.startsWith('## ')) {
      sec = raw.slice(3).trim();
      continue;
    }
    const m = raw.match(LINE);
    if (!m) continue;
    const [, title, url, descRaw = ''] = m;
    const desc = one(descRaw);
    if (sec === 'مقاله‌ها') {
      const slug = slugOf(url, 'articles');
      if (slug) idx.articles.push({ slug, title: one(title), description: desc.replace(/\s*\([^)]*\)\s*$/, ''), tags: [] });
    } else if (sec === 'پروژه‌ها') {
      const slug = slugOf(url, 'projects');
      if (slug) idx.projects.push({ slug, title: one(title), summary: desc });
    } else if (sec === 'مسیرهای یادگیری') {
      const slug = slugOf(url, 'roadmaps');
      if (slug) idx.roadmaps.push({ slug, title: one(title), summary: desc });
    } else if (sec === 'صفحه‌ها') idx.pages.push({ title: one(title), path: path(url), summary: desc });
  }
  return idx;
}

/** جایگزین ۲: sitemap (فقط آدرس؛ عنوان از روی slug حدس زده می‌شود و توضیح خالی است) */
export function indexFromSitemap(xml: string, site = ''): LinkIndex {
  const idx: LinkIndex = { site, articles: [], projects: [], roadmaps: [], library: [], pages: [] };
  const seen = new Set<string>();
  for (const m of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
    const p = path(m[1]);
    if (seen.has(p)) continue;
    seen.add(p);
    const a = p.match(/^\/articles\/([a-z0-9]+(?:-[a-z0-9]+)*)\/$/);
    const pr = p.match(/^\/projects\/([a-z0-9]+(?:-[a-z0-9]+)*)\/$/);
    const r = p.match(/^\/roadmaps\/([a-z0-9]+(?:-[a-z0-9]+)*)\/$/);
    if (a) idx.articles.push({ slug: a[1], title: a[1].replace(/-/g, ' '), description: '', tags: [] });
    else if (pr) idx.projects.push({ slug: pr[1], title: pr[1].replace(/-/g, ' '), summary: '' });
    else if (r) idx.roadmaps.push({ slug: r[1], title: r[1].replace(/-/g, ' '), summary: '' });
  }
  return idx;
}

export const isLinkIndex = (j: any): j is LinkIndex => !!j && Array.isArray(j.articles) && Array.isArray(j.projects) && Array.isArray(j.roadmaps) && Array.isArray(j.pages);

type Get = (url: string) => Promise<{ ok: boolean; text: () => Promise<string> }>;
export interface IndexLoad {
  index: LinkIndex | null;
  source: 'llms-articles.json' | 'llms.txt' | 'sitemap' | 'none';
}

/** فهرست لینک: اول JSON ماشین‌خوان، بعد llms.txt، بعد sitemap-index.xml. `base` با / تمام می‌شود. */
export async function loadLinkIndex(get: Get, base: string): Promise<IndexLoad> {
  const tryGet = async (u: string) => {
    try {
      const r = await get(base + u);
      return r.ok ? await r.text() : null;
    } catch {
      return null;
    }
  };
  const j = await tryGet('llms-articles.json');
  if (j) {
    try {
      const o = JSON.parse(j);
      if (isLinkIndex(o)) return { index: o, source: 'llms-articles.json' };
    } catch {}
  }
  const t = await tryGet('llms.txt');
  if (t) {
    const idx = indexFromLlmsTxt(t);
    if (idx.articles.length + idx.projects.length + idx.roadmaps.length) return { index: idx, source: 'llms.txt' };
  }
  const sm = await tryGet('sitemap-index.xml');
  if (sm) {
    let xml = sm;
    for (const m of sm.matchAll(/<loc>\s*([^<\s]+\.xml)\s*<\/loc>/g)) {
      const child = await tryGet(path(m[1]).replace(/^\//, ''));
      if (child) xml += '\n' + child;
    }
    const idx = indexFromSitemap(xml);
    if (idx.articles.length + idx.projects.length + idx.roadmaps.length) return { index: idx, source: 'sitemap' };
  }
  return { index: null, source: 'none' };
}
