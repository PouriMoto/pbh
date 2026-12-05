// ویرایشگر مسیر یادگیری (درخت گره‌ها) + پیش‌نمایش با همان چیدمان سایت + انتشار YAML
import yaml from 'js-yaml';
import { layoutRoadmap } from '~/lib/graph/layout';
import { validateRoadmap, deriveStatus, coverage, walk, MAX_DEPTH, idOk, type Roadmap, type RmNode, type RefCtx, type NodeKind, type NodeStatus } from '~/lib/graph/schema';
import { putDraft } from './idb';
import type { Issue } from './rules';

export interface Deps {
  $: <T extends HTMLElement = HTMLElement>(id: string) => T;
  val: (id: string) => string;
  setVal: (id: string, v: string) => void;
  esc: (s: string) => string;
  ico: (n: string, cls?: string) => string;
  log: (html: string, kind?: 'info' | 'ok' | 'error' | 'warn') => void;
  issuesHtml: (l: Issue[]) => string;
  publish: (files: Array<{ path: string; data: Uint8Array }>, message: string, label: string) => Promise<void>;
  downloadZip: (files: Array<{ path: string; data: Uint8Array }>, name: string) => void;
  repo: () => { articles: string[]; projects: string[]; connected: boolean };
  readRepoRoadmap: (slug: string) => Promise<string>;
  /** ذخیرهٔ مستقیم در پوشهٔ پروژه (فقط وقتی `npm run dev` اجراست) */
  saveLocal?: (files: Array<{ path: string; data: Uint8Array }>, label: string) => Promise<void>;
}

type Path = number[];
const today = () => new Date().toISOString().slice(0, 10);
const splitList = (s: string) => s.split(/[,،\s]+/).map((x) => x.trim()).filter(Boolean);
const kindOf = (v: string) => (['core', 'optional', 'alt'].includes(v) ? (v as NodeKind) : undefined);

export function initRoadmapEditor(d: Deps) {
  const { $, val, setVal, esc } = d;
  let rm: Roadmap & { slug: string } = blank();
  let sel: Path = [];
  let draftId = `r-${Date.now()}`;
  let counter = 0;

  function blank() {
    return { slug: '', title: '', summary: '', icon: 'tabler:route', date: today(), tags: [] as string[], published: true, nodes: [] as RmNode[] };
  }
  const listAt = (path: Path): RmNode[] => {
    let l = rm.nodes;
    for (const i of path.slice(0, -1)) l = l[i].children ??= [];
    return l;
  };
  const nodeAt = (path: Path): RmNode | undefined => (path.length ? listAt(path)[path[path.length - 1]] : undefined);
  const newId = () => {
    const ids = new Set([...walk(rm.nodes)].map((x) => x.node.id));
    let i = ++counter;
    while (ids.has(`topic-${i}`)) i++;
    return `topic-${i}`;
  };

  // ───── ctx برای وضعیت/اعتبارسنجی ─────
  const ctx = (): RefCtx => {
    const r = d.repo();
    const refsA = new Set<string>();
    const refsP = new Set<string>();
    for (const { node } of walk(rm.nodes)) {
      (node.links?.articles ?? []).forEach((a) => refsA.add(a));
      (node.links?.projects ?? []).forEach((p) => refsP.add(p));
    }
    // وقتی به مخزن وصل نیستیم ارجاع‌ها را معتبر فرض می‌کنیم (بررسی کامل هنگام build)
    const A = r.connected ? r.articles : [...refsA];
    const P = r.connected ? r.projects : [...refsP];
    return { articles: new Map(A.map((a) => [a, { draft: false }])), projects: new Map(P.map((p) => [p, { published: true }])) };
  };

  // ───── فرم متا ─────
  const readMeta = () => {
    rm.slug = val('r-slug').trim();
    rm.title = val('r-title');
    rm.summary = val('r-summary');
    rm.icon = val('r-icon').trim() || undefined;
    rm.date = val('r-date').trim();
    rm.tags = val('r-tags').split(/[,،]/).map((x) => x.trim()).filter(Boolean);
    rm.published = ($('r-published') as HTMLInputElement).checked;
  };
  const fillMeta = () => {
    setVal('r-slug', rm.slug);
    setVal('r-title', rm.title);
    setVal('r-summary', rm.summary);
    setVal('r-icon', rm.icon ?? '');
    setVal('r-date', rm.date);
    setVal('r-tags', (rm.tags ?? []).join('، '));
    ($('r-published') as HTMLInputElement).checked = rm.published !== false;
  };

  // ───── درخت ─────
  const pathKey = (p: Path) => p.join('.');
  function renderTree() {
    const out: string[] = [];
    const c = ctx();
    const rec = (nodes: RmNode[], base: Path) =>
      nodes.forEach((n, i) => {
        const p = [...base, i];
        const st = deriveStatus(n, c);
        const on = pathKey(p) === pathKey(sel);
        out.push(
          `<li style="padding-inline-start:${base.length * 1.25}rem"><button type="button" data-rt="${pathKey(p)}" class="flex w-full items-center gap-2 rounded-tile border-card px-3 py-1.5 text-start ${on ? 'bg-primary text-on-primary' : 'bg-surface'}" aria-pressed="${on}">${d.ico(st === 'published' ? 'circle-check' : st === 'writing' ? 'pencil' : 'clock', 'size-4')}<span class="truncate">${esc(n.title || n.id)}</span><span class="ms-auto text-xs opacity-70" dir="ltr">${esc(n.id)}</span></button></li>`
        );
        if (n.children?.length) rec(n.children, p);
      });
    rec(rm.nodes, []);
    $('r-tree').innerHTML = out.join('') || '<li class="text-muted text-sm">هنوز گره‌ای نیست؛ «افزودن موضوع» را بزنید.</li>';
    $('r-tree').querySelectorAll<HTMLElement>('[data-rt]').forEach((b) => b.addEventListener('click', () => select(b.dataset.rt!.split('.').map(Number))));
  }

  // ───── فرم گره ─────
  function chips(boxId: string, list: string[], chosen: string[]) {
    const box = $(boxId);
    box.innerHTML = list.map((s) => `<button type="button" data-chip="${esc(s)}" aria-pressed="${chosen.includes(s)}" class="rounded-control border-card px-3 py-1 text-xs ${chosen.includes(s) ? 'bg-tint text-primary border-primary' : 'bg-surface'}" dir="ltr">${esc(s)}</button>`).join('');
  }
  function fillNode() {
    const n = nodeAt(sel);
    $('r-node-form').classList.toggle('hidden', !n);
    $('r-node-empty').classList.toggle('hidden', !!n);
    if (!n) return;
    setVal('rn-id', n.id);
    setVal('rn-title', n.title);
    setVal('rn-summary', n.summary ?? '');
    setVal('rn-kind', n.kind ?? '');
    setVal('rn-status', n.status ?? 'auto');
    setVal('rn-icon', n.icon ?? '');
    setVal('rn-body', n.body ?? '');
    setVal('rn-articles', (n.links?.articles ?? []).join(', '));
    setVal('rn-projects', (n.links?.projects ?? []).join(', '));
    setVal('rn-resources', (n.links?.resources ?? []).map((r) => `${r.label} | ${r.url}`).join('\n'));
    const r = d.repo();
    chips('rn-articles-chips', r.articles, n.links?.articles ?? []);
    chips('rn-projects-chips', r.projects, n.links?.projects ?? []);
  }
  function readNode() {
    const n = nodeAt(sel);
    if (!n) return;
    n.id = val('rn-id').trim();
    n.title = val('rn-title');
    n.summary = val('rn-summary').trim() || undefined;
    n.kind = kindOf(val('rn-kind'));
    const st = val('rn-status') as NodeStatus;
    n.status = st === 'auto' ? undefined : st;
    n.icon = val('rn-icon').trim() || undefined;
    n.body = val('rn-body').trim() || undefined;
    const arts = splitList(val('rn-articles'));
    const projs = splitList(val('rn-projects'));
    const res = val('rn-resources')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [label, ...rest] = l.split('|');
        return { label: label.trim(), url: rest.join('|').trim() };
      });
    n.links = arts.length || projs.length || res.length ? { ...(arts.length ? { articles: arts } : {}), ...(projs.length ? { projects: projs } : {}), ...(res.length ? { resources: res } : {}) } : undefined;
  }
  function select(p: Path) {
    sel = p;
    renderTree();
    fillNode();
  }

  // ───── پیش‌نمایش و اعتبارسنجی ─────
  function preview() {
    const c = ctx();
    const nodes = rm.nodes.filter(Boolean);
    const host = $('r-preview');
    if (!nodes.length) {
      host.innerHTML = '<p class="text-muted p-4 text-sm">پیش‌نمایش پس از افزودن گره ظاهر می‌شود.</p>';
      return;
    }
    const L = layoutRoadmap(nodes, 'rtl');
    const w = host.clientWidth || 700;
    const s = Math.min(1, (w - 2) / L.width);
    const icon = { published: 'circle-check', writing: 'pencil', planned: 'clock' } as const;
    const items = L.items
      .map((it) => {
        const st = deriveStatus(it.node, c);
        return `<div class="rm-node" data-level="${it.level}" data-status="${st}" data-kind="${it.kind}" style="left:${it.x}px;top:${it.y}px;width:${it.w}px;height:${it.h}px">${d.ico(icon[st], 'size-5')}<span class="line-clamp-2">${esc(it.node.title || it.node.id)}</span></div>`;
      })
      .join('');
    const edges = L.edges.map((e) => `<path class="rm-edge" data-kind="${e.kind}" d="${e.d}"></path>`).join('');
    host.innerHTML = `<div class="rm-viewport"><div class="rm-sizer" style="width:${L.width * s}px;height:${L.height * s}px"><div class="rm-canvas" style="width:${L.width}px;height:${L.height}px;transform:scale(${s})"><svg class="rm-edges" width="${L.width}" height="${L.height}" viewBox="0 0 ${L.width} ${L.height}">${edges}</svg>${items}</div></div></div>`;
    const cov = coverage(rm, c);
    $('r-cov').textContent = `${cov.published} از ${cov.total} موضوع محتوا دارد (${cov.percent}٪)`;
  }
  function issues(): Issue[] {
    const probs = validateRoadmap(rm.slug, rm, ctx());
    const out: Issue[] = probs.map((p) => ({ level: p.level, id: 'rm', msg: p.msg }));
    if (!out.some((i) => i.level === 'error')) out.push({ level: 'ok', id: 'ok', msg: 'ساختار مسیر معتبر است.' });
    return out;
  }
  const refresh = (full = false) => {
    readMeta();
    preview();
    $('r-issues').innerHTML = d.issuesHtml(issues());
    if (full) {
      renderTree();
      fillNode();
    }
    saveSoon();
  };
  let t: number;
  const saveSoon = () => {
    clearTimeout(t);
    t = window.setTimeout(async () => {
      if (!rm.title && !rm.nodes.length) return;
      await putDraft({ id: draftId, kind: 'roadmap', title: rm.title || rm.slug, updatedAt: Date.now(), data: { rm: JSON.parse(JSON.stringify(rm)) } });
    }, 700);
  };

  // ───── YAML ─────
  const clean = (n: RmNode): RmNode => {
    const o: any = { id: n.id, title: n.title.trim() };
    if (n.summary) o.summary = n.summary;
    if (n.kind) o.kind = n.kind;
    if (n.status) o.status = n.status;
    if (n.icon) o.icon = n.icon;
    if (n.body) o.body = n.body;
    if (n.links) o.links = n.links;
    if (n.children?.length) o.children = n.children.map(clean);
    return o;
  };
  const toYaml = () => {
    readMeta();
    const o: any = { title: rm.title.trim(), summary: rm.summary.trim() };
    if (rm.icon) o.icon = rm.icon;
    o.date = rm.date;
    if (rm.tags?.length) o.tags = rm.tags;
    o.published = rm.published !== false;
    o.nodes = rm.nodes.map(clean);
    return '# ساخته‌شده با Studio pbh؛ ویرایش دستی مجاز است (توضیحات اضافه‌شده با ذخیرهٔ بعدی در Studio حذف می‌شوند).\n' + yaml.dump(o, { lineWidth: -1, noRefs: true, quotingType: '"', indent: 2 });
  };
  const files = () => [{ path: `src/content/roadmaps/${rm.slug}.yaml`, data: new TextEncoder().encode(toYaml()) }];
  const fromYaml = (text: string): Partial<Roadmap> | null => {
    try {
      const o = yaml.load(text.replace(/^```[a-z]*\n/i, '').replace(/\n```\s*$/, '')) as any;
      return o && typeof o === 'object' && Array.isArray(o.nodes) ? o : null;
    } catch {
      return null;
    }
  };
  const load = (o: Partial<Roadmap>, slug?: string) => {
    rm = {
      slug: slug ?? rm.slug,
      title: String(o.title ?? ''),
      summary: String(o.summary ?? ''),
      icon: o.icon,
      date: (o.date as unknown) instanceof Date ? ((o.date as unknown) as Date).toISOString().slice(0, 10) : String(o.date ?? today()),
      tags: o.tags ?? [],
      published: o.published !== false,
      nodes: (o.nodes ?? []) as RmNode[],
    };
    sel = [];
    fillMeta();
    refresh(true);
  };

  // ───── رویدادها ─────
  ['r-slug', 'r-title', 'r-summary', 'r-icon', 'r-date', 'r-tags'].forEach((i) => $(i).addEventListener('input', () => refresh()));
  $('r-published').addEventListener('change', () => refresh());
  ['rn-id', 'rn-title', 'rn-summary', 'rn-kind', 'rn-status', 'rn-icon', 'rn-body', 'rn-articles', 'rn-projects', 'rn-resources'].forEach((i) =>
    $(i).addEventListener('input', () => {
      readNode();
      renderTree();
      refresh();
    })
  );
  for (const [boxId, inputId] of [['rn-articles-chips', 'rn-articles'], ['rn-projects-chips', 'rn-projects']] as const) {
    $(boxId).addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-chip]');
      if (!b) return;
      const cur = splitList(val(inputId));
      const s = b.dataset.chip!;
      setVal(inputId, (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]).join(', '));
      readNode();
      fillNode();
      refresh();
    });
  }
  const act: Record<string, () => void> = {
    'r-add-sibling': () => {
      const n: RmNode = { id: newId(), title: 'موضوع تازه' };
      if (!sel.length) {
        rm.nodes.push(n);
        sel = [rm.nodes.length - 1];
      } else {
        const l = listAt(sel);
        const i = sel[sel.length - 1] + 1;
        l.splice(i, 0, n);
        sel = [...sel.slice(0, -1), i];
      }
      refresh(true);
    },
    'r-add-child': () => {
      const p = nodeAt(sel);
      if (!p) return d.log('اول یک گره را انتخاب کنید.', 'warn');
      if (sel.length >= MAX_DEPTH) return d.log(`عمق گره‌ها حداکثر ${MAX_DEPTH} سطح است.`, 'warn');
      (p.children ??= []).push({ id: newId(), title: 'زیرموضوع تازه', kind: 'optional' });
      sel = [...sel, p.children.length - 1];
      refresh(true);
    },
    'r-up': () => move(-1),
    'r-down': () => move(1),
    'r-indent': () => {
      if (!sel.length) return;
      const i = sel[sel.length - 1];
      if (i === 0) return d.log('گره اول نمی‌تواند زیرمجموعهٔ گرهٔ قبلی شود.', 'warn');
      if (sel.length >= MAX_DEPTH) return d.log(`عمق گره‌ها حداکثر ${MAX_DEPTH} سطح است.`, 'warn');
      const l = listAt(sel);
      const [n] = l.splice(i, 1);
      const prev = l[i - 1];
      (prev.children ??= []).push(n);
      sel = [...sel.slice(0, -1), i - 1, prev.children.length - 1];
      refresh(true);
    },
    'r-outdent': () => {
      if (sel.length < 2) return;
      const l = listAt(sel);
      const [n] = l.splice(sel[sel.length - 1], 1);
      const parentPath = sel.slice(0, -1);
      const pl = listAt(parentPath);
      const pi = parentPath[parentPath.length - 1];
      pl.splice(pi + 1, 0, n);
      sel = [...parentPath.slice(0, -1), pi + 1];
      refresh(true);
    },
    'r-delete': () => {
      if (!sel.length) return;
      if (!confirm('این گره و زیرمجموعه‌هایش حذف شود؟')) return;
      listAt(sel).splice(sel[sel.length - 1], 1);
      sel = [];
      refresh(true);
    },
  };
  function move(dir: -1 | 1) {
    if (!sel.length) return;
    const l = listAt(sel);
    const i = sel[sel.length - 1];
    const j = i + dir;
    if (j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
    sel = [...sel.slice(0, -1), j];
    refresh(true);
  }
  for (const [id, fn] of Object.entries(act)) $(id).addEventListener('click', fn);

  const errs = () => issues().filter((i) => i.level === 'error');
  $('r-publish').addEventListener('click', () => {
    readMeta();
    const e = errs();
    if (e.length) return d.log(`<b>انتشار ممکن نیست؛ خطاها را رفع کنید:</b><ul class="mt-2 space-y-1">${d.issuesHtml(e)}</ul>`, 'error');
    d.publish(files(), `studio: roadmap ${rm.slug}`, `مسیر «${rm.title}»`);
  });
  $('r-save-local').addEventListener('click', () => {
    readMeta();
    const e = errs();
    if (e.length) return d.log(`<b>ذخیره ممکن نیست؛ خطاها را رفع کنید:</b><ul class="mt-2 space-y-1">${d.issuesHtml(e)}</ul>`, 'error');
    d.saveLocal?.(files(), `مسیر «${rm.title}»`);
  });
  $('r-zip').addEventListener('click', () => {
    readMeta();
    const e = errs();
    if (e.length) return d.log(`<b>خطاها را رفع کنید:</b><ul class="mt-2 space-y-1">${d.issuesHtml(e)}</ul>`, 'error');
    d.downloadZip(files(), `roadmap-${rm.slug}.zip`);
    d.log('zip ساخته شد؛ راهنمای commit داخلش است.', 'ok');
  });
  $('r-copy-ai').addEventListener('click', async () => {
    readMeta();
    const prompt = `تو برای وب‌سایت شخصی pbh یک «مسیر یادگیری» (Roadmap) طراحی می‌کنی.
موضوع مسیر: ${rm.title || '(بنویسید)'}
${rm.summary ? `خلاصه: ${rm.summary}\n` : ''}
قواعد:
- ۶ تا ۱۲ گرهٔ اصلی به ترتیب منطقی یادگیری؛ هر گره حداکثر ۴ زیرموضوع (children).
- id فقط انگلیسی با حروف کوچک و خط‌تیره و یکتا؛ title و summary فارسی (summary یک جملهٔ کوتاه).
- kind زیرموضوع‌ها: optional (اختیاری) یا alt (جایگزین).
- فیلدهای status، links و body را ننویس (صاحب سایت بعداً فقط چیزهایی را که واقعاً ساخته شده وصل می‌کند).
- هیچ چیزی را منتشرشده معرفی نکن.

خروجی فقط YAML در همین قالب:
title: "…"
summary: "…"
icon: tabler:route
nodes:
  - id: foundations
    title: "مبانی"
    summary: "…"
    children:
      - id: vocabulary
        title: "…"
        kind: optional`;
    try {
      await navigator.clipboard.writeText(prompt);
      d.log('پرامپت کپی شد. در هر چت AI بدهید و پاسخ (YAML) را با «چسباندن YAML» وارد کنید.', 'ok');
    } catch {
      d.log(`کپی خودکار ممکن نشد؛ دستی کپی کنید:<textarea class="field mt-2" rows="10" readonly>${esc(prompt)}</textarea>`, 'warn');
    }
  });
  $('r-paste-toggle').addEventListener('click', () => $('r-paste-wrap').classList.toggle('hidden'));
  $('r-paste-apply').addEventListener('click', () => {
    const o = fromYaml(val('r-paste'));
    if (!o) return d.log('YAML معتبر با کلید nodes پیدا نشد.', 'error');
    const keep = { slug: rm.slug, date: rm.date };
    load({ ...o, date: keep.date as any }, keep.slug);
    setVal('r-paste', '');
    $('r-paste-wrap').classList.add('hidden');
    d.log('YAML در ویرایشگر بارگذاری شد؛ حتماً خودتان بازبینی کنید.', 'ok');
  });
  window.addEventListener('resize', () => preview());

  return {
    reset() {
      rm = blank();
      draftId = `r-${Date.now()}`;
      counter = 0;
      sel = [];
      fillMeta();
      refresh(true);
    },
    async openRepo(slug: string) {
      const text = await d.readRepoRoadmap(slug);
      const o = fromYaml(text);
      if (!o) return d.log('فایل مسیر خوانده نشد.', 'error');
      draftId = `r-${Date.now()}`;
      load(o, slug);
      d.log('توجه: توضیحات (کامنت‌های) فایل YAML با ذخیرهٔ بعدی از Studio حذف می‌شوند.', 'warn');
    },
    openDraft(data: any, id: string) {
      draftId = id;
      load(data.rm, data.rm.slug);
    },
    refreshChips() {
      fillNode();
    },
    preview,
  };
}
