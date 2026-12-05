// فرم «کتابخانهٔ AI» در داشبورد: پرامپت، مهارت و مدل. منطق خالص در src/lib/library-file.ts است.
import { buildLibraryFile, emptyLibrary, libraryPath, parseLibraryFile, validateLibrary, type LibKind, type LibraryForm, type LibIssue } from '~/lib/library-file';
import type { LinkIndex } from '~/lib/ai-prompts';
import { renderMd } from './md';
import type { CommitFile } from './github';

export interface LibCtx {
  $: <T extends HTMLElement = HTMLElement>(id: string) => T;
  val: (id: string) => string;
  setVal: (id: string, v: string) => string;
  esc: (s: string) => string;
  ico: (n: string, cls?: string) => string;
  today: () => string;
  log: (html: string, kind?: 'info' | 'ok' | 'error' | 'warn') => void;
  issuesHtml: (list: LibIssue[]) => string;
  publish: (files: CommitFile[], message: string, label: string) => Promise<void>;
  downloadZip: (files: CommitFile[], name: string) => void;
  saveLocal: (files: CommitFile[], label: string) => Promise<void>;
  linkIndex: () => LinkIndex | null;
  /** slugهای آیتم‌های موجود در مخزن/پروژه */
  repoItems: () => string[];
  connected: () => boolean;
  readRepo: (path: string) => Promise<string>;
  /** پیش‌نویس رمزنگاری‌شده (با کلید گاوصندوق) */
  saveDraft: (id: string, title: string, data: unknown) => Promise<boolean>;
  loadDraft: (id: string) => Promise<LibraryForm | null>;
}

const splitList = (s: string) => s.split(/[,،]/).map((x) => x.trim()).filter(Boolean);
const lines = (s: string) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);

/** slug پیشنهادی فقط از عنوان لاتین؛ برای عنوان فارسی خالی می‌ماند تا خودتان بنویسید. */
export function suggestSlug(title: string): string {
  const s = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return /[a-z]/.test(s) ? s.slice(0, 60).replace(/-+$/g, '') : '';
}

export function initLibraryEditor(c: LibCtx) {
  const { $, val, setVal } = c;
  let editing = false;
  let draftId = `l-${Date.now()}`;

  const form = (): LibraryForm => ({
    ...emptyLibrary(),
    kind: val('l-kind') as LibKind,
    title: val('l-title'),
    slug: val('l-slug').trim(),
    summary: val('l-summary'),
    tags: splitList(val('l-tags')),
    date: val('l-date'),
    updated: editing ? c.today() : undefined,
    published: ($('l-published') as HTMLInputElement).checked,
    generatedBy: ($('l-ai') as HTMLInputElement).checked ? 'agent' : 'human',
    text: val('l-text'),
    variables: lines(val('l-vars')),
    model: {
      url: val('l-m-url'),
      provider: val('l-m-provider'),
      family: val('l-m-family') as LibraryForm['model']['family'],
      license: val('l-m-license'),
      size: val('l-m-size'),
    },
    body: val('l-body'),
  });

  const fill = (d: Partial<LibraryForm>) => {
    if (d.kind) setVal('l-kind', d.kind);
    if (d.title != null) setVal('l-title', d.title);
    if (d.slug != null) setVal('l-slug', d.slug);
    if (d.summary != null) setVal('l-summary', d.summary);
    if (d.tags != null) setVal('l-tags', d.tags.join('، '));
    if (d.date != null) setVal('l-date', d.date);
    if (d.published != null) ($('l-published') as HTMLInputElement).checked = d.published;
    if (d.generatedBy) ($('l-ai') as HTMLInputElement).checked = d.generatedBy === 'agent';
    if (d.text != null) setVal('l-text', d.text);
    if (d.variables != null) setVal('l-vars', d.variables.join('\n'));
    if (d.model) {
      setVal('l-m-url', d.model.url);
      setVal('l-m-provider', d.model.provider);
      setVal('l-m-family', d.model.family);
      setVal('l-m-license', d.model.license);
      setVal('l-m-size', d.model.size);
    }
    if (d.body != null) setVal('l-body', d.body);
    update();
  };

  const existing = () => [...new Set([...c.repoItems(), ...(c.linkIndex()?.library?.map((l) => l.slug) ?? [])])];

  function update() {
    const f = form();
    const isModel = f.kind === 'model';
    document.querySelectorAll<HTMLElement>('[data-lib-text]').forEach((e) => e.classList.toggle('hidden', isModel));
    document.querySelectorAll<HTMLElement>('[data-lib-model]').forEach((e) => e.classList.toggle('hidden', !isModel));
    const issues = validateLibrary(f, { existingSlugs: existing(), editing, index: c.linkIndex() });
    const order = (l: string) => (l === 'error' ? 0 : l === 'warn' ? 1 : 2);
    $('l-rules').innerHTML = c.issuesHtml([...issues].sort((a, b) => order(a.level) - order(b.level)));
    $('l-preview').innerHTML = f.body.trim() ? renderMd(f.body) : '<p class="text-muted">پیش‌نمایش توضیح اینجا می‌آید.</p>';
    $('l-count').textContent = `${[...f.summary.trim()].length}/۲۰۰`;
    const errs = issues.filter((i) => i.level === 'error').length;
    $('l-state').textContent = errs ? `${errs} خطا باید رفع شود` : 'آمادهٔ انتشار';
    $('l-state').dataset.ok = errs ? '0' : '1';
    return { f, issues, errs };
  }

  function files(): { files: CommitFile[]; f: LibraryForm; errs: LibIssue[] } {
    const { f, issues } = update();
    const data = new TextEncoder().encode(buildLibraryFile(f));
    return { files: [{ path: libraryPath(f.slug), data }], f, errs: issues.filter((i) => i.level === 'error') };
  }

  function guarded(run: (r: ReturnType<typeof files>) => void | Promise<void>) {
    return async () => {
      const r = files();
      if (r.errs.length) return c.log(`<b>ادامه ممکن نیست؛ خطاها را رفع کنید:</b><ul class="mt-2 space-y-1">${c.issuesHtml(r.errs)}</ul>`, 'error');
      await run(r);
    };
  }

  function reset() {
    editing = false;
    draftId = `l-${Date.now()}`;
    fill({ ...emptyLibrary(), date: c.today(), tags: [] });
    ($('l-slug') as HTMLInputElement).readOnly = false;
  }

  async function openRepo(slug: string) {
    c.log('در حال خواندن آیتم…');
    try {
      const doc = parseLibraryFile(await c.readRepo(libraryPath(slug)));
      if (!doc) return c.log('قالب فایل شناخته نشد.', 'error');
      reset();
      editing = true;
      fill({ ...doc, slug });
      ($('l-slug') as HTMLInputElement).readOnly = true;
      $('log').classList.add('hidden');
    } catch (e) {
      c.log(c.esc(e instanceof Error ? e.message : 'خواندن آیتم ممکن نشد.'), 'error');
    }
  }

  function wrapCallout(type: string) {
    const ta = $('l-body') as HTMLTextAreaElement;
    const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd) || 'متن جعبه';
    const ins = `${ta.selectionStart > 0 && ta.value[ta.selectionStart - 1] !== '\n' ? '\n' : ''}:::${type}\n${sel}\n:::\n`;
    ta.setRangeText(ins, ta.selectionStart, ta.selectionEnd, 'end');
    ta.focus();
    update();
  }

  // ───── رویدادها ─────
  ['l-kind', 'l-title', 'l-slug', 'l-summary', 'l-tags', 'l-date', 'l-published', 'l-ai', 'l-text', 'l-vars', 'l-m-url', 'l-m-provider', 'l-m-family', 'l-m-license', 'l-m-size', 'l-body'].forEach((id) =>
    $(id).addEventListener(id === 'l-kind' || id === 'l-m-family' || id === 'l-published' || id === 'l-ai' ? 'change' : 'input', update)
  );
  $('l-title').addEventListener('blur', () => {
    if (!val('l-slug').trim() && !editing) {
      setVal('l-slug', suggestSlug(val('l-title')));
      update();
    }
  });
  document.querySelectorAll<HTMLElement>('[data-lmd]').forEach((b) => b.addEventListener('click', () => wrapCallout(b.dataset.lmd!)));
  $('l-new').addEventListener('click', reset);
  $('l-publish').addEventListener('click', guarded((r) => c.publish(r.files, `کتابخانه: ${r.f.title.trim()}`, `آیتم «${r.f.title.trim()}»`)));
  $('l-save-local').addEventListener('click', guarded((r) => c.saveLocal(r.files, `آیتم «${r.f.title.trim()}»`)));
  $('l-zip').addEventListener('click', guarded((r) => c.downloadZip(r.files, `${r.f.slug}.zip`)));
  $('l-draft').addEventListener('click', async () => {
    const f = form();
    const ok = await c.saveDraft(draftId, f.title.trim() || 'آیتم بدون عنوان', f);
    c.log(ok ? 'پیش‌نویس رمزنگاری‌شده روی این دستگاه ذخیره شد.' : 'ذخیرهٔ پیش‌نویس ممکن نشد (ابتدا وارد شوید).', ok ? 'ok' : 'error');
  });
  $('l-open-btn').addEventListener('click', () => {
    const slug = val('l-open');
    if (slug) openRepo(slug);
  });

  const refreshOpen = () => {
    const sel = $('l-open') as HTMLSelectElement;
    const names = c.repoItems();
    sel.innerHTML = names.length
      ? `<option value="">یک آیتم موجود را انتخاب کنید…</option>${names.map((n) => `<option value="${c.esc(n)}">${c.esc(n)}</option>`).join('')}`
      : `<option value="">${c.connected() ? 'آیتمی نیست.' : 'اتصال GitHub برقرار نیست.'}</option>`;
  };

  reset();
  return {
    reset,
    update,
    refresh: () => {
      refreshOpen();
      update();
    },
    openRepo,
    async openDraft(id: string) {
      const d = await c.loadDraft(id);
      if (!d) return c.log('پیش‌نویس با رمز فعلی باز نشد.', 'error');
      reset();
      draftId = id;
      fill(d);
    },
  };
}
