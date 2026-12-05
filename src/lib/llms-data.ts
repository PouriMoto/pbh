// جمع‌آوری داده از محتوای واقعی برای llms.txt و llms-full.txt (فقط منتشرشده‌ها)
import { getCollection } from 'astro:content';
import { person, education } from '~/config/site';
import { sections, withUrl, statusOf } from '~/config/sections';
import { loadRoadmaps } from '~/lib/graph/load';
import { deriveStatus, walk } from '~/lib/graph/schema';
import { extractSummary } from '~/lib/callouts';
import type { LlmsData } from '~/lib/llms';

const COVERED = new Set(['articles', 'projects', 'roadmaps', 'ai-library']); // فهرستشان بخش جدا دارد

export async function collectLlmsData(site: URL): Promise<LlmsData> {
  const origin = site.toString().replace(/\/$/, '');
  const articles = (await getCollection('articles', (a) => !a.data.draft)).sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
  const projects = (await getCollection('projects', (x) => x.data.published && x.data.showInPortfolio)).sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
  const library = (await getCollection('ai-library', (i) => i.data.published)).sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
  const { published, ctx } = loadRoadmaps();
  return {
    origin,
    person: { nameFa: person.nameFa, nameEn: person.nameEn, brand: person.brand, headline: person.headline, interests: [...person.interests] },
    education: education.map((e) => ({ institution: e.institution, degree: e.degree, field: e.field })),
    social: [
      { label: 'اینستاگرام', url: person.social.instagram.url },
      { label: 'تلگرام', url: person.social.telegram.url },
    ],
    pages: sections.filter((s) => statusOf(s) === 'live' && !COVERED.has(s.slug)).map((s) => ({ title: s.title, path: withUrl(s), summary: s.summary })),
    articles: articles.map((a) => ({
      slug: a.id,
      title: a.data.title,
      description: a.data.description,
      summary: extractSummary(a.body ?? ''),
      date: a.data.date.toISOString(),
      updated: a.data.updated?.toISOString(),
      tags: a.data.tags,
      body: a.body ?? '',
    })),
    library: library.map((l) => ({
      slug: l.id,
      title: l.data.title,
      kind: l.data.kind,
      summary: l.data.summary,
      tags: l.data.tags,
      date: l.data.date.toISOString(),
      updated: l.data.updated?.toISOString(),
      generatedBy: l.data.generatedBy,
      variables: l.data.variables,
      text: l.data.text,
      model: l.data.model,
      body: l.body ?? '',
    })),
    projects: projects.map((x) => ({
      slug: x.id,
      title: x.data.title,
      summary: x.data.summary,
      kind: x.data.kind,
      stage: x.data.stage,
      tags: x.data.tags,
      date: x.data.date.toISOString(),
      playable: x.data.embed.type === 'local',
      links: x.data.links,
    })),
    roadmaps: published.map(({ slug, rm }) => ({
      slug,
      title: rm.title,
      summary: rm.summary,
      date: rm.date,
      nodes: [...walk(rm.nodes ?? [])].map(({ node, depth }) => ({ depth, title: node.title, summary: node.summary, status: deriveStatus(node, ctx) })),
    })),
    hasRss: articles.length > 0,
  };
}
