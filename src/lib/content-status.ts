// شمارش آیتم‌های منتشرشده در زمان build (بدون وابستگی به astro:content تا در astro.config.ts هم کار کند).
import { loadContentIndex, loadRoadmaps, loadManualGraph, readEntities } from './graph/load';
import { buildNetwork, NETWORK_MIN } from './graph/network';

export type CollectionName = 'projects' | 'articles' | 'tools' | 'roadmaps' | 'network' | 'ai-library';

export function publishedCount(name: CollectionName): number {
  if (name === 'roadmaps') return loadRoadmaps().published.length;
  if (name === 'network') {
    const { articles, projects, ctx } = loadContentIndex();
    // فقط مسیرهای بدون خطا؛ خطاها بعداً با پیام روشن در assertRoadmaps گزارش می‌شوند
    const valid = loadRoadmaps().published.filter((r) => !r.problems.some((p) => p.level === 'error'));
    let n = 0;
    try {
      n = buildNetwork({ articles, projects, roadmaps: valid, ctx, manual: loadManualGraph() }).nodes.length;
    } catch {
      n = 0;
    }
    return n >= NETWORK_MIN ? n : 0;
  }
  if (name === 'ai-library') {
    return readEntities('ai-library').map((e) => e.text).filter((t) => !/^published:\s*false\s*$/m.test(t.split(/^---\s*$/m)[1] ?? '')).length;
  }
  if (name === 'articles') {
    return readEntities('articles').map((e) => e.text).filter((t) => !/^draft:\s*true\s*$/m.test(t.split(/^---\s*$/m)[1] ?? '')).length;
  }
  const items = readEntities('projects').map((e) => e.text).filter((t) => !/^(published|showInPortfolio):\s*false\s*$/m.test(t));
  if (name === 'tools') return items.filter((t) => /^kind:\s*["']?tool["']?\s*$/m.test(t)).length;
  return items.length;
}
