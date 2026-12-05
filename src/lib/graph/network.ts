// ساخت گراف شبکه از محتوا + چیدمان قطعی (d3-force در زمان build؛ در مرورگر هیچ شبیه‌سازی‌ای اجرا نمی‌شود)
import { forceSimulation, forceLink, forceManyBody, forceCenter, forceCollide, type SimulationNodeDatum } from 'd3-force';
import { deriveStatus, walk, type RefCtx, type Roadmap } from './schema';
import type { ArticleIdx, ProjectIdx, ManualGraph } from './load';

export const NETWORK_MIN = 12;
export type NetKind = 'article' | 'project' | 'topic' | 'roadmap' | 'skill' | 'tool' | 'concept' | 'person';

export interface NetNode {
  id: string;
  kind: NetKind;
  title: string;
  href?: string;
  external?: boolean;
  x?: number;
  y?: number;
}
export interface NetEdge {
  source: string;
  target: string;
  type: string;
}

export interface NetInput {
  articles: ArticleIdx[];
  projects: ProjectIdx[];
  roadmaps: Array<{ slug: string; rm: Roadmap }>;
  ctx: RefCtx;
  manual: ManualGraph;
}

export function buildNetwork(inp: NetInput): { nodes: NetNode[]; edges: NetEdge[]; problems: string[] } {
  const nodes = new Map<string, NetNode>();
  const edges: NetEdge[] = [];
  const problems: string[] = [];
  const edgeKey = new Set<string>();
  const addEdge = (source: string, target: string, type: string) => {
    if (source === target) return;
    const k = [source, target].sort().join('|') + type;
    if (edgeKey.has(k)) return;
    edgeKey.add(k);
    edges.push({ source, target, type });
  };

  const arts = inp.articles.filter((a) => !a.draft);
  const projs = inp.projects.filter((p) => p.published && p.showInPortfolio);
  for (const a of arts) nodes.set(`article:${a.slug}`, { id: `article:${a.slug}`, kind: 'article', title: a.title, href: `/articles/${a.slug}/` });
  for (const p of projs) nodes.set(`project:${p.slug}`, { id: `project:${p.slug}`, kind: 'project', title: p.title, href: `/projects/${p.slug}/` });

  for (const a of arts) for (const r of a.related) if (nodes.has(`project:${r}`)) addEdge(`article:${a.slug}`, `project:${r}`, 'related_to');

  for (const { slug, rm } of inp.roadmaps) {
    const hub = `roadmap:${slug}`;
    nodes.set(hub, { id: hub, kind: 'roadmap', title: rm.title, href: `/roadmaps/${slug}/` });
    let prev: string | undefined;
    for (const n of rm.nodes) {
      const topics = [n, ...(n.children ?? [])];
      for (const t of topics) {
        const st = deriveStatus(t, inp.ctx);
        if (st === 'planned') continue; // فقط چیزی که وجود دارد یا در حال نوشتن است
        const id = `topic:${slug}/${t.id}`;
        nodes.set(id, { id, kind: 'topic', title: t.title, href: `/roadmaps/${slug}/${t.id}/` });
        addEdge(id, hub, 'part_of');
        for (const s of t.links?.articles ?? []) if (nodes.has(`article:${s}`)) addEdge(id, `article:${s}`, 'teaches');
        for (const s of t.links?.projects ?? []) if (nodes.has(`project:${s}`)) addEdge(id, `project:${s}`, 'uses');
        if (t === n) {
          if (prev) addEdge(prev, id, 'next_step');
          prev = id;
        }
      }
    }
  }

  // برچسب مشترک (برچسب‌های خیلی عمومی نادیده گرفته می‌شوند)
  const byTag = new Map<string, string[]>();
  for (const a of arts) for (const t of a.tags) (byTag.get(t) ?? byTag.set(t, []).get(t)!).push(`article:${a.slug}`);
  for (const p of projs) for (const t of p.tags) (byTag.get(t) ?? byTag.set(t, []).get(t)!).push(`project:${p.slug}`);
  for (const [, ids] of byTag) if (ids.length >= 2 && ids.length <= 6) for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) addEdge(ids[i], ids[j], 'tag');

  // دستی
  for (const m of inp.manual.nodes) {
    if (!['skill', 'tool', 'concept', 'person'].includes(m.kind)) {
      problems.push(`گرهٔ دستی «${m.id}»: kind نامعتبر است.`);
      continue;
    }
    if (m.kind === 'person' && m.consent !== true) {
      problems.push(`گرهٔ فرد «${m.id}» بدون consent: true مجاز نیست.`);
      continue;
    }
    nodes.set(`manual:${m.id}`, { id: `manual:${m.id}`, kind: m.kind as NetKind, title: m.title, href: m.url, external: !!m.url });
  }
  for (const e of inp.manual.edges) {
    if (!nodes.has(e.from)) problems.push(`یال دستی: گرهٔ «${e.from}» وجود ندارد.`);
    else if (!nodes.has(e.to)) problems.push(`یال دستی: گرهٔ «${e.to}» وجود ندارد.`);
    else addEdge(e.from, e.to, e.type ?? 'related_to');
  }
  return { nodes: [...nodes.values()], edges, problems };
}

/** چیدمان قطعی (بذر ثابت) در کادر ۱۰۰۰×۷۰۰ */
export function layoutNetwork(nodes: NetNode[], edges: NetEdge[]) {
  const W = 1000;
  const H = 700;
  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
  type SN = NetNode & SimulationNodeDatum;
  const sn: SN[] = nodes.map((n, i) => ({ ...n, x: W / 2 + Math.cos((i / nodes.length) * Math.PI * 2) * 220, y: H / 2 + Math.sin((i / nodes.length) * Math.PI * 2) * 220 }));
  const sim = forceSimulation<SN>(sn)
    .randomSource(rnd)
    .force('link', forceLink<SN, NetEdge & { source: string; target: string }>(edges.map((e) => ({ ...e }))).id((d) => d.id).distance(110).strength(0.45))
    .force('charge', forceManyBody().strength(-420))
    .force('center', forceCenter(W / 2, H / 2))
    .force('collide', forceCollide(46))
    .stop();
  for (let i = 0; i < 320; i++) sim.tick();
  const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  return sn.map((n) => ({ ...n, x: Math.round(clamp(n.x!, 60, W - 60)), y: Math.round(clamp(n.y!, 50, H - 50)) })) as NetNode[];
}

export function networkNodeCount(inp: NetInput) {
  return buildNetwork(inp).nodes.length;
}
