// بارگذاری مسیرها و فهرست محتوا از فایل‌ها (فقط در build/Node؛ همین ماژول در astro.config.ts هم استفاده می‌شود)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { validateRoadmap, nodeIndexable, walk, type Problem, type RefCtx, type Roadmap } from './schema';

const data = (...p: string[]) => join(process.cwd(), 'src', 'content', ...p);

const readAll = (d: string, exts: string[]) => {
  const p = data(d);
  if (!existsSync(p)) return [] as Array<{ slug: string; text: string }>;
  return readdirSync(p)
    .filter((f) => exts.some((e) => f.endsWith(e)) && !f.startsWith('.'))
    .map((f) => ({ slug: f.replace(/\.[^.]+$/, ''), text: readFileSync(join(p, f), 'utf8') }));
};

/** مقاله‌ها و پروژه‌ها هرکدام پوشهٔ خودشان را دارند: articles/<slug>/index.md ، projects/<slug>/project.yaml */
export function readEntities(kind: 'articles' | 'projects' | 'ai-library'): Array<{ slug: string; text: string }> {
  const base = data(kind);
  if (!existsSync(base)) return [];
  const names = kind === 'projects' ? ['project.yaml', 'project.yml'] : ['index.md', 'index.mdx'];
  const out: Array<{ slug: string; text: string }> = [];
  for (const d of readdirSync(base, { withFileTypes: true })) {
    if (!d.isDirectory() || d.name.startsWith('.')) continue;
    const f = names.map((n) => join(base, d.name, n)).find((p) => existsSync(p));
    if (f) out.push({ slug: d.name, text: readFileSync(f, 'utf8') });
  }
  return out;
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? ''));

export interface ArticleIdx {
  slug: string;
  title: string;
  date: string;
  updated?: string;
  tags: string[];
  related: string[];
  draft: boolean;
}
export interface ProjectIdx {
  slug: string;
  title: string;
  date: string;
  tags: string[];
  kind: string;
  published: boolean;
  showInPortfolio: boolean;
}

export interface LibraryIdx {
  slug: string;
  title: string;
  kind: string;
  date: string;
  updated?: string;
  published: boolean;
}

/** آیتم‌های کتابخانهٔ هوش مصنوعی (فقط فراداده؛ برای شمارش، lastmod و تست‌ها) */
export function loadLibraryIndex(): LibraryIdx[] {
  return readEntities('ai-library').map(({ slug, text }) => {
    const m = text.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---/);
    const fm = (m ? (yaml.load(m[1]) as Record<string, unknown>) : {}) ?? {};
    return { slug, title: String(fm.title ?? slug), kind: String(fm.kind ?? ''), date: iso(fm.date), updated: fm.updated ? iso(fm.updated) : undefined, published: fm.published !== false };
  });
}

export function loadContentIndex(): { articles: ArticleIdx[]; projects: ProjectIdx[]; ctx: RefCtx } {
  const articles: ArticleIdx[] = readEntities('articles').map(({ slug, text }) => {
    const m = text.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---/);
    const fm = (m ? (yaml.load(m[1]) as Record<string, unknown>) : {}) ?? {};
    return { slug, title: String(fm.title ?? slug), date: iso(fm.date), updated: fm.updated ? iso(fm.updated) : undefined, tags: (fm.tags as string[]) ?? [], related: (fm.related as string[]) ?? [], draft: fm.draft === true };
  });
  const projects: ProjectIdx[] = readEntities('projects').map(({ slug, text }) => {
    const fm = (yaml.load(text) as Record<string, unknown>) ?? {};
    return { slug, title: String(fm.title ?? slug), date: iso(fm.date), tags: (fm.tags as string[]) ?? [], kind: String(fm.kind ?? 'other'), published: fm.published !== false, showInPortfolio: fm.showInPortfolio !== false };
  });
  const ctx: RefCtx = {
    articles: new Map(articles.map((a) => [a.slug, { draft: a.draft }])),
    projects: new Map(projects.filter((p) => p.showInPortfolio).map((p) => [p.slug, { published: p.published }])),
  };
  return { articles, projects, ctx };
}

export interface LoadedRoadmap {
  slug: string;
  rm: Roadmap;
  problems: Problem[];
}

export function loadRoadmaps(): { all: LoadedRoadmap[]; published: LoadedRoadmap[]; ctx: RefCtx } {
  const { ctx } = loadContentIndex();
  const all: LoadedRoadmap[] = readAll('roadmaps', ['.yaml', '.yml']).map(({ slug, text }) => {
    let rm: Roadmap;
    try {
      rm = yaml.load(text) as Roadmap;
    } catch (e) {
      return { slug, rm: {} as Roadmap, problems: [{ level: 'error', msg: `YAML خراب است: ${(e as Error).message.split('\n')[0]}` } as Problem] };
    }
    if (rm && typeof rm === 'object') rm.date = iso(rm.date);
    return { slug, rm, problems: validateRoadmap(slug, rm, ctx) };
  });
  return { all, published: all.filter((r) => r.rm?.published !== false), ctx };
}

/** در صورت خطا، build را با پیام روشن می‌شکند. */
export function assertRoadmaps() {
  const res = loadRoadmaps();
  const bad = res.all.filter((r) => r.problems.some((p) => p.level === 'error'));
  if (bad.length) {
    throw new Error(
      'مسیرهای یادگیری خطا دارند:\n' + bad.map((r) => `  • ${r.slug}.yaml\n` + r.problems.filter((p) => p.level === 'error').map((p) => `      - ${p.msg}`).join('\n')).join('\n')
    );
  }
  return res;
}

/**
 * تاریخ آخرین تغییر واقعی هر صفحه برای <lastmod> در sitemap (از خود محتوا، نه زمان build؛ تاریخ ساختگی بدتر از نبودن است).
 * فقط صفحه‌هایی که منشأ تاریخ دارند: مقاله، پروژه، مسیر و فهرست‌هایشان و صفحهٔ اصلی.
 */
export function lastmodByPath(): Map<string, string> {
  const m = new Map<string, string>();
  const max = (a?: string, b?: string) => (!a ? b : !b ? a : a > b ? a : b);
  const ok = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : undefined);
  let maxA: string | undefined, maxP: string | undefined, maxR: string | undefined, maxL: string | undefined;
  const { articles, projects } = loadContentIndex();
  for (const a of articles) {
    if (a.draft) continue;
    const d = ok(a.updated) ?? ok(a.date);
    if (!d) continue;
    m.set(`/articles/${a.slug}/`, d);
    maxA = max(maxA, d);
  }
  for (const p of projects) {
    if (!p.published || !p.showInPortfolio) continue;
    const d = ok(p.date);
    if (!d) continue;
    m.set(`/projects/${p.slug}/`, d);
    maxP = max(maxP, d);
  }
  try {
    for (const { slug, rm } of loadRoadmaps().published) {
      const d = ok(rm.date);
      if (!d) continue;
      m.set(`/roadmaps/${slug}/`, d);
      maxR = max(maxR, d);
    }
  } catch {
    /* خطای مسیر را assertRoadmaps گزارش می‌کند */
  }
  for (const l of loadLibraryIndex()) {
    if (!l.published) continue;
    const d = ok(l.updated) ?? ok(l.date);
    if (!d) continue;
    m.set(`/ai-library/${l.slug}/`, d);
    maxL = max(maxL, d);
  }
  if (maxL) m.set('/ai-library/', maxL);
  if (maxA) m.set('/articles/', maxA);
  if (maxP) m.set('/projects/', maxP);
  if (maxR) m.set('/roadmaps/', maxR);
  const all = max(max(max(maxA, maxP), maxR), maxL);
  if (all) m.set('/', all);
  return m;
}

/** مسیر صفحه‌های گرهٔ کم‌محتوا (noindex) برای حذف از sitemap */
export function roadmapNoindexPaths(): string[] {
  try {
    const { published, ctx } = loadRoadmaps();
    const out: string[] = [];
    for (const { slug, rm } of published) for (const { node } of walk(rm.nodes ?? [])) if (!nodeIndexable(node, ctx)) out.push(`/roadmaps/${slug}/${node.id}/`);
    return out;
  } catch {
    return [];
  }
}

export interface ManualGraph {
  nodes: Array<{ id: string; title: string; kind: string; url?: string; consent?: boolean }>;
  edges: Array<{ from: string; to: string; type?: string }>;
}
export function loadManualGraph(): ManualGraph {
  const p = data('graph.yaml');
  if (!existsSync(p)) return { nodes: [], edges: [] };
  const g = (yaml.load(readFileSync(p, 'utf8')) as Partial<ManualGraph>) ?? {};
  return { nodes: g.nodes ?? [], edges: g.edges ?? [] };
}
