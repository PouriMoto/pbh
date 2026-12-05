// مدل و اعتبارسنجی مسیرهای یادگیری (Roadmap): خالص، بدون fs؛ هم در build و هم در ادمین استفاده می‌شود.
export type NodeKind = 'core' | 'optional' | 'alt';
export type NodeStatus = 'auto' | 'planned' | 'writing' | 'published';
export type DerivedStatus = Exclude<NodeStatus, 'auto'>;

export interface RmLink {
  label: string;
  url: string;
}
export interface RmNode {
  id: string;
  title: string;
  summary?: string;
  kind?: NodeKind;
  status?: NodeStatus;
  icon?: string;
  body?: string;
  links?: { articles?: string[]; projects?: string[]; resources?: RmLink[] };
  children?: RmNode[];
}
export interface Roadmap {
  title: string;
  summary: string;
  icon?: string;
  date: string;
  tags?: string[];
  published?: boolean;
  nodes: RmNode[];
}

export interface RefCtx {
  articles: Map<string, { draft: boolean }>;
  projects: Map<string, { published: boolean }>;
}
export interface Problem {
  level: 'error' | 'warn';
  msg: string;
}

export const MAX_NODES = 120;
export const MAX_DEPTH = 3;
export const idOk = (s: string) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s);
const iconOk = (s: string) => /^tabler:[a-z0-9-]+$/.test(s);
const urlOk = (s: string) => /^https?:\/\/[^\s]+$/i.test(s);

export function* walk(nodes: RmNode[], depth = 1, parent?: RmNode): Generator<{ node: RmNode; depth: number; parent?: RmNode }> {
  for (const n of nodes ?? []) {
    yield { node: n, depth, parent };
    if (n.children?.length) yield* walk(n.children, depth + 1, n);
  }
}

export const hasOwnContent = (n: RmNode, ctx: RefCtx) => {
  const a = (n.links?.articles ?? []).some((s) => ctx.articles.has(s) && !ctx.articles.get(s)!.draft);
  const p = (n.links?.projects ?? []).some((s) => ctx.projects.get(s)?.published);
  return a || p;
};

/** وضعیت مؤثر گره: دستی اگر مشخص باشد، وگرنه از روی محتوای واقعی پیوندشده. */
export function deriveStatus(n: RmNode, ctx: RefCtx): DerivedStatus {
  if (n.status && n.status !== 'auto') return n.status;
  if (hasOwnContent(n, ctx)) return 'published';
  const draft = (n.links?.articles ?? []).some((s) => ctx.articles.get(s)?.draft);
  return draft ? 'writing' : 'planned';
}

export function coverage(rm: Roadmap, ctx: RefCtx) {
  let total = 0;
  const counts = { planned: 0, writing: 0, published: 0 };
  for (const { node } of walk(rm.nodes)) {
    total++;
    counts[deriveStatus(node, ctx)]++;
  }
  return { total, ...counts, percent: total ? Math.round((counts.published / total) * 100) : 0 };
}

/** صفحهٔ گره فقط وقتی محتوای واقعی دارد ایندکس می‌شود (جلوگیری از صفحهٔ کم‌محتوا). */
export const nodeIndexable = (n: RmNode, ctx: RefCtx) =>
  !!(n.body && n.body.trim().length >= 40) || hasOwnContent(n, ctx) || (n.links?.resources?.length ?? 0) > 0;

export function validateRoadmap(slug: string, rm: Roadmap, ctx: RefCtx): Problem[] {
  const out: Problem[] = [];
  const err = (msg: string) => out.push({ level: 'error', msg });
  const warn = (msg: string) => out.push({ level: 'warn', msg });
  if (!idOk(slug)) err(`نشانی مسیر «${slug}» باید انگلیسی، حروف کوچک و خط‌تیره باشد.`);
  if (!rm || typeof rm !== 'object') return [{ level: 'error', msg: 'فایل خالی یا نامعتبر است.' }];
  if (!rm.title || rm.title.trim().length < 2) err('عنوان مسیر لازم است.');
  const sl = [...(rm.summary ?? '').trim()].length;
  if (sl < 10 || sl > 200) err(`خلاصهٔ مسیر باید ۱۰ تا ۲۰۰ نویسه باشد (الان ${sl}).`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(rm.date ?? '')) || Number.isNaN(Date.parse(String(rm.date)))) err('تاریخ مسیر معتبر نیست (قالب 2026-10-26).');
  if (rm.icon && !iconOk(rm.icon)) err(`آیکون مسیر «${rm.icon}» معتبر نیست (مثل tabler:route).`);
  if (!Array.isArray(rm.nodes) || rm.nodes.length === 0) {
    err('مسیر دست‌کم یک گره لازم دارد.');
    return out;
  }
  const seen = new Set<string>();
  let n = 0;
  for (const { node, depth } of walk(rm.nodes)) {
    n++;
    const at = `گره «${node.id ?? '؟'}»`;
    if (!node.id || !idOk(node.id)) err(`${at}: شناسه (id) باید انگلیسی، حروف کوچک و خط‌تیره باشد.`);
    else if (seen.has(node.id)) err(`${at}: شناسهٔ تکراری.`);
    seen.add(node.id);
    if (depth > MAX_DEPTH) err(`${at}: عمق گره‌ها بیش از ${MAX_DEPTH} سطح است.`);
    if (!node.title || node.title.trim().length < 1) err(`${at}: عنوان لازم است.`);
    if (node.kind && !['core', 'optional', 'alt'].includes(node.kind)) err(`${at}: kind نامعتبر است.`);
    if (node.status && !['auto', 'planned', 'writing', 'published'].includes(node.status)) err(`${at}: status نامعتبر است.`);
    if (node.icon && !iconOk(node.icon)) err(`${at}: آیکون «${node.icon}» معتبر نیست.`);
    for (const a of node.links?.articles ?? []) if (!ctx.articles.has(a)) err(`${at}: مقالهٔ «${a}» وجود ندارد.`);
    for (const p of node.links?.projects ?? []) if (!ctx.projects.has(p)) err(`${at}: پروژهٔ «${p}» وجود ندارد.`);
    for (const r of node.links?.resources ?? []) if (!r?.label || !urlOk(r.url ?? '')) err(`${at}: منبع بیرونی باید برچسب و آدرس http(s) داشته باشد.`);
    // قاعدهٔ صداقت: «منتشرشده» بدون محتوای واقعی ممنوع
    if (node.status === 'published' && !hasOwnContent(node, ctx) && !(node.body && node.body.trim().length >= 40)) err(`${at}: وضعیت «published» بدون مقاله/پروژهٔ منتشرشده یا متن کافی مجاز نیست.`);
    if (node.status === 'published' && !hasOwnContent(node, ctx) && node.body) warn(`${at}: «published» فقط بر پایهٔ متن گره است؛ مقاله یا پروژه‌ای به آن پیوند نیست.`);
  }
  if (n > MAX_NODES) err(`تعداد گره‌ها (${n}) بیش از ${MAX_NODES} است.`);
  return out;
}
