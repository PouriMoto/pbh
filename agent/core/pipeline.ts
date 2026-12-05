// خط لولهٔ Agent: نمونه‌یابی (RAG) ← طرح ← بخش‌به‌بخش ← مونتاژ ← اعتبارسنجی با قواعد Studio ← حداکثر ۲ ترمیم ← فایل مقاله
// هر خطا یعنی هیچ فایلی ساخته نمی‌شود (ok: false). کد خالص است: مدل و داده‌ها تزریق می‌شوند.
import { AGENT_SYSTEM, buildEnrichPrompt, buildFaqPrompt, buildPlanPrompt, buildRepairPrompt, buildSectionPrompt, buildSummaryPrompt, buildDistillPrompt, faDigits, LINKS_MAX, LINKS_MIN, type AgentCtx, type AgentLink, type AgentPlan, type Brief, type DistillPair } from '~/lib/ai-prompts';
import { validateArticle, slugOk } from '../../dashboard/client/rules';
import { buildArticleFile, parseArticleFile, type ArticleDoc } from '../../dashboard/client/article';
import { Bm25 } from './bm25';
import { enforceLinks, linkCandidates } from './links';
import { checkTone, composeProfile, lineDiff, hasChanges, parseProfile, toneStats, voiceFromProfile, type DiffLine } from './tone';
import { fixLetters, oneLine, plain } from './text';
import type { AgentDeps, AgentInput, AgentResult, Issue, Msg, RagDoc } from './types';

const sys = (user: string): Msg[] => [
  { role: 'system', content: AGENT_SYSTEM },
  { role: 'user', content: user },
];

/** JSON از پاسخ مدل (حتی با متن اضافه یا قاب کد) */
export function extractJson(s: string): unknown | null {
  const t = s.replace(/```[a-z]*\n?/gi, '');
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    return JSON.parse(t.slice(a, b + 1));
  } catch {
    return null;
  }
}

export function parsePlan(s: string): AgentPlan | null {
  const o = extractJson(s) as any;
  if (!o || typeof o.title !== 'string' || !Array.isArray(o.sections)) return null;
  const sections = o.sections
    .map((x: any) => ({ heading: oneLine(String(x?.heading ?? '').replace(/^#+\s*/, '')), points: Array.isArray(x?.points) ? x.points.map((p: unknown) => oneLine(String(p))).filter(Boolean) : [] }))
    .filter((x: { heading: string }) => x.heading);
  if (sections.length < 2 || sections.length > 8) return null;
  return {
    title: oneLine(o.title),
    description: oneLine(String(o.description ?? '')),
    tags: Array.isArray(o.tags) ? o.tags.map((t: unknown) => oneLine(String(t))).filter(Boolean).slice(0, 5) : [],
    sections,
    faq: Array.isArray(o.faq) ? o.faq.map((q: unknown) => oneLine(String(q))).filter(Boolean).slice(0, 4) : [],
  };
}

/** متن بخش: تیتر H1 حذف، قاب کد دور کل برداشته، حروف عربی اصلاح */
export function cleanBody(s: string): string {
  let t = fixLetters(s.replace(/\r\n/g, '\n')).trim();
  const m = t.match(/^```(?:markdown|md)?\n([\s\S]*?)\n```$/);
  if (m) t = m[1];
  return t
    .split('\n')
    .filter((l) => !/^#\s+\S/.test(l))
    .join('\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const clampDesc = (d: string) => {
  const t = oneLine(d);
  if ([...t].length <= 160) return t;
  const cut = [...t].slice(0, 157).join('');
  return cut.replace(/\s+\S*$/, '') + '…';
};

const excerpt = (d: RagDoc) => plain(d.body).replace(/\s+/g, ' ').trim().slice(0, 700);

export function pickSamples(docs: RagDoc[], query: string, k = 3): RagDoc[] {
  if (!docs.length) return [];
  const hits = new Bm25(docs, (d) => `${d.title} ${d.title} ${d.tags.join(' ')} ${d.description} ${d.body}`).search(query, k).map((h) => h.item);
  for (const d of docs) if (hits.length < Math.min(k, 2) && !hits.includes(d)) hits.push(d); // با نمونهٔ کم هم لحن را بگیر
  return hits;
}

/** مرحلهٔ مشترک نوشتن و غنی‌سازی: پاک‌سازی، اجرای قاعدهٔ لینک، اعتبارسنجی، ترمیم (≤۲)، ساخت فایل */
async function finalize(inp: AgentInput, deps: AgentDeps, ctx: AgentCtx, brief: Brief, meta: { title: string; description: string; tags: string[]; body: string }, cands: AgentLink[], calls: { n: number }): Promise<AgentResult> {
  const maxRepairs = deps.maxRepairs ?? 2;
  const profile = parseProfile(deps.profile);
  let { title, description, tags, body } = meta;
  const prep = () => {
    const e = enforceLinks(cleanBody(body), deps.index, inp.slug);
    body = e.body;
    description = clampDesc(fixLetters(description));
    title = fixLetters(title);
    return e;
  };
  let enf = prep();
  const form = () => ({ title, slug: inp.slug, description, date: deps.date, tags, related: [] as string[], body });
  let issues: Issue[] = [];
  let repairs = 0;
  for (;;) {
    issues = validateArticle(form(), [], deps.index);
    const errors = issues.filter((i) => i.level === 'error');
    // ایراد قابل ترمیمِ لینک (۳ تا ۵) را فقط وقتی نامزد واقعی هست بخواه؛ بدون فهرست، لینک ساخته نمی‌شود
    const fixable = issues.filter((i) => i.level === 'error' || (i.level === 'warn' && ['summary', 'summary-pos', 'summary-len', 'h2', 'para', 'internal'].includes(i.id) && (i.id !== 'internal' || cands.length >= LINKS_MIN)));
    if (!fixable.length || repairs >= maxRepairs) {
      if (errors.length) return { ok: false, slug: inp.slug, issues, tone: [], repairs, links: enf.kept, calls: calls.n, error: `بعد از ${faDigits(repairs)} ترمیم هنوز خطا مانده است؛ فایلی ساخته نشد.` };
      break;
    }
    repairs++;
    deps.onProgress?.(`ترمیم ${faDigits(repairs)} از ${faDigits(maxRepairs)}…`);
    const file = buildArticleFile({ ...form(), draft: true, generatedBy: 'agent' });
    calls.n++;
    const out = await deps.llm(sys(buildRepairPrompt(brief, ctx, file, fixable.map((i) => i.msg).slice(0, 12), cands)));
    const doc = /^\s*---\n/.test(out) ? parseArticleFile(out) : null;
    if (doc && doc.body) {
      if (doc.title) title = doc.title;
      if (doc.description) description = doc.description;
      if (doc.tags?.length) tags = doc.tags;
      body = doc.body;
    } else body = out;
    enf = prep();
  }
  const tone = checkTone(body, profile);
  const doc: ArticleDoc = { ...form(), draft: true, generatedBy: 'agent' };
  return { ok: true, slug: inp.slug, doc, file: buildArticleFile(doc), issues, tone, repairs, links: enf.kept, calls: calls.n };
}

export async function runAgent(inp: AgentInput, deps: AgentDeps): Promise<AgentResult> {
  const fail = (error: string): AgentResult => ({ ok: false, slug: inp.slug, issues: [], tone: [], repairs: 0, links: [], calls: 0, error });
  const log = (m: string) => deps.onProgress?.(m);
  if (!slugOk(inp.slug)) return fail('نشانی (slug) باید انگلیسی، با حروف کوچک و خط‌تیره باشد.');
  if (deps.existingSlugs?.includes(inp.slug) || deps.index?.articles.some((a) => a.slug === inp.slug)) return fail('مقاله‌ای با این نشانی هست؛ نشانی دیگری بدهید (Agent روی نوشتهٔ موجود نمی‌نویسد).');
  if (!inp.topic.trim()) return fail('موضوع لازم است.');
  if (inp.mode === 'enrich' && !(inp.body ?? '').trim()) return fail('برای غنی‌سازی متن پیش‌نویس لازم است.');

  const profile = parseProfile(deps.profile);
  const query = `${inp.topic} ${inp.keywords ?? ''}`;
  log('جست‌وجوی نمونه‌های نزدیک از مقاله‌های منتشرشده…');
  const samples = pickSamples(deps.docs, query).map((d) => ({ title: d.title, excerpt: excerpt(d) }));
  const ctx: AgentCtx = { rulesText: deps.rules, voice: voiceFromProfile(profile), samples };
  const cands = linkCandidates(deps.index, query, inp.slug);
  const brief: Brief = { topic: inp.topic, audience: inp.audience, goal: inp.goal, keywords: inp.keywords, index: deps.index, selfSlug: inp.slug, voice: ctx.voice };
  const calls = { n: 0 };
  try {
    if (inp.mode === 'enrich') {
      log('غنی‌سازی متن…');
      calls.n++;
      const prompt = buildEnrichPrompt({ ...brief, body: inp.body!, title: inp.title, description: inp.description, tags: inp.tags?.join('، ') }) + (deps.rules.trim() ? `\n\n## قواعد محتوای این سایت\n${deps.rules.trim()}` : '') + (samples.length ? `\n\n## نمونهٔ لحن (فقط برای لحن)\n${samples.map((s) => `«${s.title}»: ${s.excerpt}`).join('\n')}` : '');
      const out = await deps.llm(sys(prompt));
      const doc = /^\s*---\n/.test(out) ? parseArticleFile(out) : null;
      return await finalize(inp, deps, ctx, brief, { title: doc?.title || inp.title || inp.topic, description: doc?.description || inp.description || '', tags: doc?.tags?.length ? doc.tags : inp.tags ?? [], body: doc?.body || out }, cands, calls);
    }
    log('ساخت طرح مقاله…');
    calls.n++;
    let plan = parsePlan(await deps.llm(sys(buildPlanPrompt(brief, ctx))));
    if (!plan) {
      calls.n++;
      plan = parsePlan(await deps.llm(sys(buildPlanPrompt(brief, ctx) + '\n\nپاسخ قبلی JSON معتبر نبود. فقط JSON معتبر برگردان.')));
    }
    if (!plan) return { ...fail('طرح مقاله از مدل معتبر نیامد؛ فایلی ساخته نشد.'), calls: calls.n };
    // نامزدهای لینک بین بخش‌ها پخش می‌شوند: هر نامزد دقیقاً به یک بخش می‌رسد
    const assigned: Array<AgentLink | undefined> = plan.sections.map(() => undefined);
    cands.slice(0, Math.min(LINKS_MAX, plan.sections.length)).forEach((c, k) => (assigned[k] = c));
    const parts: string[] = [];
    for (let i = 0; i < plan.sections.length; i++) {
      log(`نوشتن بخش ${faDigits(i + 1)} از ${faDigits(plan.sections.length)}…`);
      calls.n++;
      const t = cleanBody(await deps.llm(sys(buildSectionPrompt(brief, ctx, plan, i, assigned[i]))));
      parts.push(/^##\s/.test(t) ? t : `## ${plan.sections[i].heading}\n\n${t}`);
    }
    const main = parts.join('\n\n');
    log('نوشتن خلاصه…');
    calls.n++;
    const summary = oneLine(cleanBody(await deps.llm(sys(buildSummaryPrompt(brief, ctx, plan.title, main)))).replace(/^:::.*$/gm, ''));
    let faq = '';
    if (plan.faq.length) {
      log('نوشتن پرسش‌های متداول…');
      calls.n++;
      faq = cleanBody(await deps.llm(sys(buildFaqPrompt(brief, ctx, plan.title, plan.faq, main))));
      if (!/^##\s/.test(faq)) faq = `## پرسش‌های متداول\n\n${faq}`;
    }
    const body = [`:::summary\n${summary}\n:::`, main, faq].filter(Boolean).join('\n\n');
    return await finalize(inp, deps, ctx, brief, { title: plan.title, description: plan.description, tags: plan.tags, body }, cands, calls);
  } catch (e) {
    return { ...fail(String((e as Error)?.message ?? 'خطای ناشناخته')), calls: calls.n };
  }
}

// ───────── به‌روزرسانی لحن (فقط پیشنهاد؛ اعمال با تأیید خود صاحب سایت) ─────────
export interface ToneProposal {
  profile: string;
  diff: DiffLine[];
  changed: boolean;
  stats: ReturnType<typeof toneStats>;
}
export async function proposeToneUpdate(deps: Pick<AgentDeps, 'llm' | 'profile' | 'date'>, input: { pairs: DistillPair[]; ownBodies: string[] }): Promise<ToneProposal> {
  const stats = toneStats(input.ownBodies);
  const samples = input.ownBodies.slice(0, 5).map((b) => plain(b).replace(/\s+/g, ' ').trim().slice(0, 700));
  const current = parseProfile(deps.profile).text;
  const out = await deps.llm(sys(buildDistillPrompt(current, input.pairs.slice(0, 8), samples)));
  const next = composeProfile(fixLetters(out), stats, deps.date);
  const diff = lineDiff(deps.profile.trim(), next.trim());
  return { profile: next, diff, changed: hasChanges(diff), stats };
}

