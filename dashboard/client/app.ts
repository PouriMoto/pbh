import auth from '~/config/admin-auth.json';
import { verifyLogin, deriveVaultKey, saveToken, loadToken, hasToken, clearToken, saveAiKey, loadAiKey, hasAiKey, clearAiKey, encryptJson, decryptJson, type AuthData } from './crypto';
import { commitFiles, testConnection, listDir, listDirs, readText, toB64, GhError, apiBaseAllowed, type GhConf, type CommitFile } from './github';
import { makeZip } from './zip';
import { putDraft, getDraft, deleteDraft, listDrafts } from './idb';
import { renderMd } from './md';
import { validateArticle, type Issue } from './rules';
import { buildArticleFile, parseArticleFile, parseAiResponse, voiceBlock, type ArticleDoc } from './article';
import { buildArticlePrompt, buildEnrichPrompt, faDigits, type LinkIndex } from '~/lib/ai-prompts';
import { initRoadmapEditor } from './roadmap';
import { initLibraryEditor } from './library';
import { initAgentUi } from './agent';
import { pairFromBodies, pairPath } from '../../agent/core';
import { importProject, buildProjectYaml, parseLinks, validateProjectForm, type Imported, type ProjectForm } from './project';

// ───────── ابزارهای کوچک ─────────
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const val = (id: string) => ($(id) as HTMLInputElement).value;
const setVal = (id: string, v: string) => (($(id) as HTMLInputElement).value = v);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ico = (n: string, cls = 'size-4') => `<svg class="${cls} shrink-0" width="1em" height="1em" viewBox="0 0 24 24" aria-hidden="true"><use href="#ai:tabler:${n}"></use></svg>`;
const today = () => new Date().toISOString().slice(0, 10);
const debounce = <A extends unknown[]>(fn: (...a: A) => void, ms: number) => {
  let t: number;
  return (...a: A) => {
    clearTimeout(t);
    t = window.setTimeout(() => fn(...a), ms);
  };
};
const splitList = (s: string) => s.split(/[,،]/).map((x) => x.trim()).filter(Boolean);
const extOf = (f: File) => (f.name.split('.').pop() ?? 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';

// فقط در `npm run dev`: وقتی Studio فایلی را در src/content می‌نویسد، Astro صفحه را «بازخوانی کامل» می‌کند
// و ادمین را از ورود بیرون می‌اندازد و پیام موفقیت را پاک می‌کند. این صفحه به محتوای سایت وابسته نیست؛ پس بازخوانی را رد می‌کنیم.
// (در build و انتشار import.meta.hot وجود ندارد.)
if (import.meta.hot) {
  import.meta.hot.on('vite:beforeFullReload', () => {
    throw new Error('ادمین: بازخوانی خودکار رد شد');
  });
}

const state: {
  key?: CryptoKey;
  token?: string;
  articleRepo: string[];
  projectRepo: string[];
  roadmapRepo: string[];
  libraryRepo: string[];
  aiKey?: string;
  images: Map<string, { name: string; data: Uint8Array; url: string }>;
  cover?: { ext: string; data: Uint8Array };
  generatedBy: 'human' | 'agent';
  draftId: string;
  imp?: Imported;
  pCover?: { ext: string; data: Uint8Array };
  related: string[];
  /** سرور dev همین کامپیوتر پاسخ می‌دهد؟ (ذخیرهٔ مستقیم در پوشهٔ پروژه) */
  local: boolean;
  /** فهرست محتوای منتشرشدهٔ سایت (llms-articles.json) برای لینک داخلی در پرامپت AI و قواعد */
  linkIndex: LinkIndex | null;
  /** پیش‌نویسی که Agent ساخته (برای ثبت جفت لحن هنگام انتشار نسخهٔ نهایی) */
  agentOriginal?: { slug: string; body: string };
} = { articleRepo: [], projectRepo: [], roadmapRepo: [], libraryRepo: [], images: new Map(), generatedBy: 'human', draftId: `a-${Date.now()}`, related: [], local: false, linkIndex: null };

const GH_KEY = 'pbh.gh';
const loadConf = () => {
  try {
    return { owner: '', repo: '', branch: 'main', apiBase: 'https://api.github.com', ...JSON.parse(localStorage.getItem(GH_KEY) ?? '{}') } as Omit<GhConf, 'token'>;
  } catch {
    return { owner: '', repo: '', branch: 'main', apiBase: 'https://api.github.com' } as Omit<GhConf, 'token'>;
  }
};
const conf = (): GhConf | null => {
  const c = loadConf();
  return state.token && c.owner && c.repo ? { ...c, token: state.token } : null;
};

// ───────── فهرست محتوای سایت برای لینک داخلی هوشمند ─────────
async function loadLinkIndex(): Promise<LinkIndex | null> {
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}llms-articles.json`, { cache: 'no-store' });
    const j = r.ok ? await r.json() : null;
    state.linkIndex = j && Array.isArray(j.articles) && Array.isArray(j.projects) && Array.isArray(j.roadmaps) && Array.isArray(j.pages) ? (j as LinkIndex) : null;
  } catch {
    state.linkIndex = null;
  }
  return state.linkIndex;
}
const linkCount = (i: LinkIndex | null) => (i ? i.articles.length + i.projects.length + i.roadmaps.length + i.pages.length : 0);

// ───────── ذخیرهٔ مستقیم روی همین کامپیوتر (فقط وقتی `npm run dev` اجراست) ─────────
const localFetch = (path: string, init: RequestInit = {}) =>
  fetch(`/__pbh${path}`, { ...init, cache: 'no-store', headers: { 'x-pbh-local': '1', ...(init.headers as Record<string, string> | undefined) } });

async function detectLocal() {
  // در سایت منتشرشده اصلاً درخواستی فرستاده نمی‌شود (میدل‌ور فقط در `npm run dev` هست؛ ۴۰۴ در کنسول نمی‌خواهیم)
  state.local = false;
  if (import.meta.env.DEV) {
    try {
      const r = await localFetch('/ping');
      const j = r.ok ? await r.json() : null;
      state.local = j?.ok === true && j?.pbh === 'local';
    } catch {
      state.local = false;
    }
  }
  document.querySelectorAll<HTMLElement>('[data-local-only]').forEach((el) => (el.hidden = !state.local));
  $('local-badge').hidden = !state.local;
}

async function readRepoText(path: string): Promise<string> {
  if (state.local) {
    const r = await localFetch(`/read?path=${encodeURIComponent(path)}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error ?? 'خواندن فایل ممکن نشد.');
    return j.text as string;
  }
  const cf = conf();
  if (!cf) throw new Error('اتصال GitHub برقرار نیست.');
  return readText(cf, path);
}

async function saveLocal(files: CommitFile[], label: string) {
  try {
    log('در حال ذخیره در پروژه…');
    const body = JSON.stringify({ files: files.map((f) => ({ path: f.path, b64: toB64(f.data) })) });
    const r = await localFetch('/write', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return log(esc(j.error ?? 'ذخیره ممکن نشد.'), 'error');
    const list = (j.written as string[]).map((p) => `<li dir="ltr" class="text-start">${esc(p)}</li>`).join('');
    log(`${esc(label)} در پروژه ذخیره شد. حالا در GitHub Desktop «Commit to main» و بعد «Push origin» را بزنید.<ul class="mt-2 space-y-1">${list}</ul>`, 'ok');
    refreshRepo();
  } catch {
    log('ارتباط با سرور محلی برقرار نشد. مطمئن شوید `npm run dev` هنوز اجراست.', 'error');
  }
}

// ───────── گزارش و پنل‌ها ─────────
type LogKind = 'info' | 'ok' | 'error' | 'warn';
function log(html: string, kind: LogKind = 'info') {
  const el = $('log');
  const icon = { info: 'loader-2', ok: 'circle-check', error: 'alert-triangle', warn: 'alert-triangle' }[kind];
  el.className = `mb-6 rounded-card border-card bg-surface p-4 text-sm ${kind === 'error' ? 'border-red-600' : ''}`;
  el.innerHTML = `<div class="flex items-start gap-2">${ico(icon, 'size-5 mt-0.5')}<div class="min-w-0 grow">${html}</div></div>`;
  el.scrollIntoView({ block: 'nearest' });
}
const hideLog = () => $('log').classList.add('hidden');

function go(name: string) {
  document.querySelectorAll<HTMLElement>('[data-panel]').forEach((p) => p.classList.toggle('hidden', p.id !== `panel-${name}`));
  hideLog();
  document.querySelectorAll<HTMLElement>('#side-nav [data-go]').forEach((b) => (b.dataset.go === name ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  if (name === 'library') libEditor?.refresh();
  if (name === 'agent') renderAgent();
  if (name === 'article') updateArticle();
  if (name === 'home') renderHome();
  if (name === 'roadmap') rmEditor?.preview();
}
const issuesHtml = (list: Issue[]) =>
  list
    .map((i) => {
      const cls = i.level === 'error' ? 'text-red-700 dark:text-red-400' : i.level === 'warn' ? 'text-amber-800 dark:text-amber-300' : 'text-green-800 dark:text-green-400';
      const ic = i.level === 'ok' ? 'check' : 'alert-triangle';
      return `<li class="flex items-start gap-2 ${cls}" data-level="${i.level}">${ico(ic, 'size-4 mt-1')}<span>${esc(i.msg)}</span></li>`;
    })
    .join('');
const ghErr = (e: unknown) => (e instanceof GhError ? e.message : e instanceof Error ? e.message : 'خطای ناشناخته');

// ───────── ورود ─────────
// در `npm run dev` ورودی نیست (کلید گاوصندوق ثابت و محلی)؛ در انتشار: شماره + رمز، و بار اول نام مخزن + توکن GitHub.
const DEV_PASS = 'pbh-dev-local';
let attempts = 0;
function showApp() {
  $('gate').classList.add('hidden');
  $('app').classList.remove('hidden');
  initApp();
}
const connSaved = () => {
  const c = loadConf();
  return !!(c.owner && c.repo) && hasToken();
};
/** «owner/repo» یا آدرس github.com/owner/repo */
export function parseRepoInput(v: string): { owner: string; repo: string } | null {
  const m = v.trim().replace(/^https?:\/\/(?:www\.)?github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '').match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  return m ? { owner: m[1], repo: m[2] } : null;
}
async function initGate() {
  if (import.meta.env.DEV) {
    state.key = await deriveVaultKey(DEV_PASS);
    if (hasToken()) state.token = (await loadToken(state.key)) ?? undefined;
    if (hasAiKey()) state.aiKey = (await loadAiKey(state.key)) ?? undefined;
    return showApp();
  }
  const a = auth as AuthData;
  if (!a.configured) $('not-configured').classList.remove('hidden');
  const needConn = !connSaved();
  $('gate-conn').classList.toggle('hidden', !needConn);
  ($('login-repo') as HTMLInputElement).required = needConn;
  ($('login-token') as HTMLInputElement).required = needConn;
  $('login-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const err = $('login-error');
    err.classList.add('hidden');
    ($('login-btn') as HTMLButtonElement).disabled = true;
    const pass = val('login-pass');
    let ok = false;
    try {
      ok = await verifyLogin(val('login-phone'), pass, a);
    } catch {
      ok = false;
    }
    if (!ok) {
      attempts++;
      await new Promise((r) => setTimeout(r, Math.min(400 * attempts, 4000)));
      err.textContent = a.configured ? 'شماره یا رمز درست نیست.' : 'ورود تنظیم نشده است.';
      err.classList.remove('hidden');
      ($('login-btn') as HTMLButtonElement).disabled = false;
      return;
    }
    const fail = (msg: string) => {
      err.textContent = msg;
      err.classList.remove('hidden');
      ($('login-btn') as HTMLButtonElement).disabled = false;
    };
    let repoIn: { owner: string; repo: string } | null = null;
    let tok = '';
    if (needConn) {
      repoIn = parseRepoInput(val('login-repo'));
      tok = val('login-token').trim();
      if (!repoIn) return fail('نام مخزن را به شکل «مالک/نام» بنویسید؛ مثل username/pbh-site.');
      if (!/^[A-Za-z0-9_\-]{20,}$/.test(tok)) return fail('قالب توکن درست نیست.');
    }
    state.key = await deriveVaultKey(pass);
    setVal('login-pass', '');
    if (needConn && repoIn) {
      const old = loadConf();
      localStorage.setItem(GH_KEY, JSON.stringify({ ...old, owner: repoIn.owner, repo: repoIn.repo }));
      await saveToken(state.key, tok);
      state.token = tok;
      setVal('login-token', '');
    } else if (hasToken()) state.token = (await loadToken(state.key)) ?? undefined;
    if (hasAiKey()) state.aiKey = (await loadAiKey(state.key)) ?? undefined;
    showApp();
  });
}

function updateStatus() {
  const c = conf();
  const s = $('gh-status');
  s.querySelector('[data-text]')!.textContent = c ? `${c.owner}/${c.repo}` : 'به GitHub وصل نیست';
  $('gh-token-state').textContent = state.token ? 'یک توکن رمزشده روی این دستگاه ذخیره است.' : hasToken() ? 'توکن ذخیره‌شده با رمز فعلی باز نشد؛ توکن تازه وارد کنید.' : 'توکنی ذخیره نشده است.';
}

// ───────── تنظیمات GitHub ─────────
function initSettings() {
  const c = loadConf();
  setVal('gh-owner', c.owner);
  setVal('gh-repo', c.repo);
  setVal('gh-branch', c.branch);
  setVal('gh-apibase', c.apiBase);
  if (location.hash === '#dev') $('gh-apibase-wrap').classList.remove('hidden');
  $('gh-save').addEventListener('click', async () => {
    const owner = val('gh-owner').trim();
    const repo = val('gh-repo').trim();
    const branch = val('gh-branch').trim() || 'main';
    const apiBase = val('gh-apibase').trim() || 'https://api.github.com';
    if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo) || !/^[A-Za-z0-9_./-]+$/.test(branch)) return log('نام مالک، مخزن یا شاخه معتبر نیست.', 'error');
    if (!apiBaseAllowed(apiBase)) return log('آدرس API مجاز نیست (فقط api.github.com).', 'error');
    localStorage.setItem(GH_KEY, JSON.stringify({ owner, repo, branch, apiBase }));
    const t = val('gh-token').trim();
    if (t) {
      if (!/^[A-Za-z0-9_\-]{20,}$/.test(t)) return log('قالب توکن درست نیست.', 'error');
      await saveToken(state.key!, t);
      state.token = t;
      setVal('gh-token', '');
    }
    updateStatus();
    log('تنظیمات ذخیره شد.', 'ok');
    refreshRepo();
  });
  $('gh-test').addEventListener('click', async () => {
    const cf = conf();
    if (!cf) return log('اول مالک، مخزن و توکن را ذخیره کنید.', 'error');
    log('در حال آزمایش اتصال…');
    try {
      const r = await testConnection(cf);
      log(`وصل شد به <b dir="ltr">${esc(r.name)}</b> (شاخهٔ ${esc(r.branch)}).${r.canPush === false ? ' هشدار: این توکن اجازهٔ نوشتن ندارد.' : ''}`, r.canPush === false ? 'warn' : 'ok');
    } catch (e) {
      log(esc(ghErr(e)), 'error');
    }
  });
  $('gh-clear').addEventListener('click', () => {
    clearToken();
    state.token = undefined;
    updateStatus();
    log('توکن از این دستگاه پاک شد.', 'ok');
  });
  updateStatus();
}

// ───────── خانه و فهرست مخزن ─────────
async function renderHome() {
  const ul = $('drafts-list');
  const ds = await listDrafts();
  ul.innerHTML = ds.length
    ? ds.map((d) => `<li class="flex items-center gap-2"><button type="button" class="grow text-start text-primary underline underline-offset-4" data-draft="${esc(d.id)}">${esc(d.title || 'بدون عنوان')}</button><button type="button" class="text-muted" aria-label="حذف پیش‌نویس" data-del="${esc(d.id)}">${ico('trash')}</button></li>`).join('')
    : '<li class="text-muted">پیش‌نویسی نیست.</li>';
  ul.querySelectorAll<HTMLElement>('[data-draft]').forEach((b) => b.addEventListener('click', () => openDraft(b.dataset.draft!)));
  ul.querySelectorAll<HTMLElement>('[data-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      await deleteDraft(b.dataset.del!);
      renderHome();
    })
  );
  const ra = $('repo-articles');
  ra.innerHTML = state.articleRepo.length
    ? state.articleRepo.map((n) => `<li><button type="button" class="text-start text-primary underline underline-offset-4" data-open-article="${esc(n)}">${ico('pencil')} ${esc(n)}</button></li>`).join('')
    : `<li class="text-muted">${state.local || conf() ? 'مقاله‌ای نیست.' : 'اتصال GitHub برقرار نیست.'}</li>`;
  ra.querySelectorAll<HTMLElement>('[data-open-article]').forEach((b) => b.addEventListener('click', () => openRepoArticle(b.dataset.openArticle!)));
  const rr = $('repo-roadmaps');
  rr.innerHTML = state.roadmapRepo.length
    ? state.roadmapRepo.map((n) => `<li><button type="button" class="text-start text-primary underline underline-offset-4" data-open-roadmap="${esc(n)}">${ico('pencil')} ${esc(n)}</button></li>`).join('')
    : `<li class="text-muted">${state.local || conf() ? 'مسیری نیست.' : 'اتصال GitHub برقرار نیست.'}</li>`;
  rr.querySelectorAll<HTMLElement>('[data-open-roadmap]').forEach((b) => b.addEventListener('click', async () => {
    try {
      rmEditor?.reset();
      go('roadmap');
      await rmEditor?.openRepo(b.dataset.openRoadmap!);
    } catch (e) {
      log(esc(ghErr(e)), 'error');
    }
  }));
  $('repo-projects').innerHTML = state.projectRepo.length ? state.projectRepo.map((n) => `<li dir="ltr" class="text-start">${esc(n)}</li>`).join('') : `<li class="text-muted">${state.local || conf() ? 'پروژه‌ای نیست.' : 'اتصال GitHub برقرار نیست.'}</li>`;
  renderRelated();
  libEditor?.refresh();
}

async function refreshRepo() {
  if (state.local) {
    try {
      const get = async (dir: string) => ((await (await localFetch(`/list?dir=${dir}`)).json()).names ?? []) as string[];
      const [a, p, r, l] = await Promise.all([get('articles'), get('projects'), get('roadmaps'), get('ai-library')]);
      const keep = (n: string) => n !== 'example';
      state.articleRepo = a.filter(keep);
      state.projectRepo = p.filter(keep);
      state.roadmapRepo = r.filter(keep);
      state.libraryRepo = l.filter(keep);
    } catch (e) {
      log(esc(ghErr(e)), 'error');
    }
    return renderHome();
  }
  const cf = conf();
  if (!cf) return renderHome();
  try {
    const [a, p, r, l] = await Promise.all([listDirs(cf, 'src/content/articles'), listDirs(cf, 'src/content/projects'), listDir(cf, 'src/content/roadmaps'), listDirs(cf, 'src/content/ai-library').catch(() => [])]);
    state.roadmapRepo = r.map((x) => x.name.replace(/\.(yaml|yml)$/, '')).filter((n) => n !== 'example' && n !== '.gitkeep');
    state.articleRepo = a.map((x) => x.name).filter((n) => n !== 'example' && n !== '.gitkeep');
    state.projectRepo = p.map((x) => x.name).filter((n) => n !== 'example' && n !== '.gitkeep');
    state.libraryRepo = l.map((x) => x.name).filter((n) => n !== 'example' && n !== '.gitkeep');
  } catch (e) {
    log(esc(ghErr(e)), 'error');
  }
  renderHome();
}

function renderRelated() {
  const box = $('a-related');
  if (!state.projectRepo.length) {
    box.innerHTML = '<span class="text-muted">برای دیدن فهرست، اتصال GitHub را برقرار کنید.</span>';
    return;
  }
  box.innerHTML = state.projectRepo
    .map((s) => `<label class="inline-flex items-center gap-1.5 rounded-control border-card px-3 py-1"><input type="checkbox" value="${esc(s)}" ${state.related.includes(s) ? 'checked' : ''} /> <span dir="ltr">${esc(s)}</span></label>`)
    .join('');
  box.querySelectorAll<HTMLInputElement>('input').forEach((i) =>
    i.addEventListener('change', () => {
      state.related = [...box.querySelectorAll<HTMLInputElement>('input:checked')].map((x) => x.value);
      onArticleChange();
    })
  );
}

// ───────── مقاله ─────────
const IMG_PREFIX = '/articles/__SLUG__/';

function articleDoc(): ArticleDoc {
  const slug = val('a-slug').trim();
  return {
    title: val('a-title'),
    slug,
    description: val('a-desc'),
    date: val('a-date').trim(),
    tags: splitList(val('a-tags')),
    cover: state.cover ? `/articles/${slug}/cover.${state.cover.ext}` : undefined,
    coverAlt: val('a-cover-alt'),
    related: state.related,
    body: val('a-body'),
    draft: ($('a-draft') as HTMLInputElement).checked,
    generatedBy: state.generatedBy,
  };
}

function fillArticle(d: Partial<ArticleDoc>) {
  if (d.title != null) setVal('a-title', d.title);
  if (d.slug != null) setVal('a-slug', d.slug);
  if (d.description != null) setVal('a-desc', d.description);
  if (d.date != null) setVal('a-date', d.date);
  if (d.tags != null) setVal('a-tags', d.tags.join('، '));
  if (d.coverAlt != null) setVal('a-cover-alt', d.coverAlt);
  if (d.related != null) state.related = d.related;
  if (d.body != null) setVal('a-body', d.body);
  if (d.draft != null) ($('a-draft') as HTMLInputElement).checked = d.draft;
  if (d.generatedBy) state.generatedBy = d.generatedBy;
  renderRelated();
  updateArticle();
}

function newArticle() {
  state.images.forEach((i) => URL.revokeObjectURL(i.url));
  state.images = new Map();
  state.cover = undefined;
  state.generatedBy = 'human';
  state.agentOriginal = undefined;
  state.related = [];
  state.draftId = `a-${Date.now()}`;
  ['a-title', 'a-slug', 'a-desc', 'a-tags', 'a-cover-alt', 'a-body', 'a-paste', 'a-image-alt'].forEach((i) => setVal(i, ''));
  setVal('a-date', today());
  ($('a-draft') as HTMLInputElement).checked = false;
  ($('a-cover') as HTMLInputElement).value = '';
  go('article');
}

function urlMap() {
  const m = new Map<string, string>();
  state.images.forEach((v, k) => m.set(k, v.url));
  return m;
}

function updateArticle() {
  const d = articleDoc();
  $('a-preview').innerHTML = renderMd(d.body, urlMap()) || '<p class="text-muted">پیش‌نمایش اینجا ظاهر می‌شود.</p>';
  const issues = validateArticle(d, state.projectRepo, state.linkIndex);
  $('a-rules').innerHTML = issuesHtml([...issues.filter((i) => i.level === 'error'), ...issues.filter((i) => i.level === 'warn'), ...issues.filter((i) => i.level === 'ok')]);
}

const saveSoon = debounce(async () => {
  const d = articleDoc();
  if (!d.title && !d.body) return;
  await putDraft({
    id: state.draftId,
    kind: 'article',
    title: d.title,
    updatedAt: Date.now(),
    data: {
      form: { ...d, cover: undefined },
      images: [...state.images.entries()].map(([k, v]) => ({ key: k, name: v.name, data: v.data })),
      cover: state.cover,
    },
  });
}, 700);

function onArticleChange() {
  updateArticle();
  saveSoon();
}

async function openDraft(id: string) {
  const dr = await getDraft(id);
  if (!dr) return;
  if (dr.kind === 'library') {
    go('library');
    libEditor?.openDraft(id);
    return;
  }
  if (dr.kind === 'roadmap') {
    go('roadmap');
    rmEditor?.openDraft(dr.data, id);
    return;
  }
  newArticle();
  state.draftId = id;
  const data = dr.data as any;
  state.images = new Map();
  for (const im of data.images ?? []) state.images.set(im.key, { name: im.name, data: im.data, url: URL.createObjectURL(new Blob([im.data])) });
  state.cover = data.cover ?? undefined;
  fillArticle(data.form);
  go('article');
}

async function openRepoArticle(name: string) {
  if (!state.local && !conf()) return;
  log('در حال خواندن مقاله…');
  try {
    const text = await readRepoText(`src/content/articles/${name}/index.md`);
    const doc = parseArticleFile(text);
    if (!doc) return log('قالب فایل شناخته نشد.', 'error');
    newArticle();
    fillArticle({ ...doc, slug: name, updated: undefined } as Partial<ArticleDoc>);
    if (doc.cover) log('این مقاله تصویر شاخص دارد؛ تصویرها در مخزن می‌مانند و دوباره بارگذاری نمی‌شوند.', 'warn');
    else hideLog();
  } catch (e) {
    log(esc(ghErr(e)), 'error');
  }
}

function mdApply(kind: string) {
  const ta = $('a-body') as HTMLTextAreaElement;
  const [s, e] = [ta.selectionStart, ta.selectionEnd];
  const sel = ta.value.slice(s, e);
  const wrap = (a: string, b = a, ph = 'متن') => ({ text: a + (sel || ph) + b, from: s + a.length, to: s + a.length + (sel || ph).length });
  const line = (p: string, ph: string) => ({ text: (s > 0 && ta.value[s - 1] !== '\n' ? '\n' : '') + p + (sel || ph), from: 0, to: 0 });
  let r: { text: string; from: number; to: number };
  switch (kind) {
    case 'h2': r = line('## ', 'تیتر'); break;
    case 'h3': r = line('### ', 'تیتر'); break;
    case 'bold': r = wrap('**'); break;
    case 'italic': r = wrap('*'); break;
    case 'code': r = wrap('`', '`', 'کد'); break;
    case 'link': r = { text: `[${sel || 'متن پیوند'}](https://)`, from: s, to: s }; break;
    case 'ul': r = line('- ', 'مورد'); break;
    case 'quote': r = line('> ', 'نقل‌قول'); break;
    case 'callout-summary':
    case 'callout-info':
    case 'callout-warning':
    case 'callout-code': {
      const type = kind.slice(8);
      const ph = type === 'code' ? '```\nکد یا دستور\n```' : type === 'summary' ? 'خلاصهٔ دو سه جمله‌ای مقاله' : 'متن';
      const before = s > 0 ? (ta.value.slice(0, s).endsWith('\n\n') ? '' : ta.value.slice(0, s).endsWith('\n') ? '\n' : '\n\n') : '';
      const after = ta.value.slice(e).startsWith('\n\n') || e >= ta.value.length ? '' : ta.value.slice(e).startsWith('\n') ? '\n' : '\n\n';
      const head = `${before}:::${type}\n`;
      r = { text: `${head}${sel || ph}\n:::\n${after}`, from: s + head.length, to: s + head.length + (sel || ph).length };
      ta.setRangeText(r.text, s, e, 'end');
      ta.setSelectionRange(r.from, r.to);
      ta.focus();
      onArticleChange();
      return;
    }
    default: return;
  }
  ta.setRangeText(r.text, s, e, 'end');
  ta.focus();
  onArticleChange();
}

async function pickImage(ev: Event) {
  const input = ev.target as HTMLInputElement;
  const f = input.files?.[0];
  input.value = '';
  if (!f) return;
  const alt = val('a-image-alt').trim();
  if (!alt) return log('اول متن جایگزین تصویر (alt) را بنویسید و دوباره تصویر را انتخاب کنید.', 'error');
  if (f.size > 5 * 1024 * 1024) return log('تصویر بزرگ‌تر از ۵ مگابایت است؛ کوچک‌ترش کنید.', 'error');
  let name = f.name.toLowerCase().replace(/[^a-z0-9.\-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!/^[a-z0-9][a-z0-9.\-]*\.[a-z0-9]+$/.test(name)) name = `img-${state.images.size + 1}.${extOf(f)}`;
  const data = new Uint8Array(await f.arrayBuffer());
  const key = IMG_PREFIX + name;
  state.images.set(key, { name, data, url: URL.createObjectURL(f) });
  const ta = $('a-body') as HTMLTextAreaElement;
  ta.setRangeText(`\n![${alt}](${key})\n`, ta.selectionStart, ta.selectionEnd, 'end');
  setVal('a-image-alt', '');
  onArticleChange();
}

function articleFiles(): { files: CommitFile[]; doc: ArticleDoc; issues: Issue[] } {
  const d = articleDoc();
  const body = d.body.split(IMG_PREFIX).join(`/articles/${d.slug}/`);
  const enc = new TextEncoder();
  const files: CommitFile[] = [{ path: `src/content/articles/${d.slug}/index.md`, data: enc.encode(buildArticleFile({ ...d, body })) }];
  if (state.cover) files.push({ path: `src/content/articles/${d.slug}/cover.${state.cover.ext}`, data: state.cover.data });
  for (const [k, v] of state.images) if (d.body.includes(k)) files.push({ path: `src/content/articles/${d.slug}/${v.name}`, data: v.data });
  // نسخهٔ نهایی پیش‌نویس Agent: تغییرات شما برای یادگیری لحن ثبت می‌شود (فقط جمله‌های حذف/جایگزین‌شده)
  if (state.agentOriginal && state.agentOriginal.slug === d.slug && !d.draft) {
    const pair = pairFromBodies(d.slug, state.agentOriginal.body, body, today());
    if (pair) files.push({ path: pairPath(d.slug), data: enc.encode(JSON.stringify(pair, null, 2) + '\n') });
  }
  return { files, doc: d, issues: validateArticle(d, state.projectRepo, state.linkIndex) };
}

const COMMIT_README = `راهنمای commit با GitHub Desktop
1) محتوای همین zip را از حالت فشرده خارج کنید.
2) پوشهٔ «src» را روی پوشهٔ هم‌نام در مخزن سایت (pbh-site) کپی کنید و «Replace/Merge» را بزنید.
3) در GitHub Desktop تغییرات را ببینید، یک پیام کوتاه بنویسید و Commit to main و بعد Push origin را بزنید.
4) بعد از ۱ تا ۲ دقیقه GitHub Actions سایت را به‌روز می‌کند.
`;

function downloadZip(files: CommitFile[], name: string) {
  const items = [...files, { path: 'README-COMMIT.txt', data: new TextEncoder().encode(COMMIT_README) }];
  const url = URL.createObjectURL(makeZip(items));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function publish(files: CommitFile[], message: string, label: string) {
  const cf = conf();
  if (!cf) return log('اول در «تنظیمات» مخزن و توکن را ذخیره کنید، یا از «دانلود zip» استفاده کنید.', 'error');
  if (!confirm(`${label} در شاخهٔ ${cf.branch} مخزن ${cf.owner}/${cf.repo} منتشر شود؟`)) return;
  try {
    log('در حال ارسال به GitHub…');
    const r = await commitFiles(cf, files, message, (d, t) => log(`ارسال فایل‌ها: ${d} از ${t}`));
    log(`منتشر شد. <a class="text-primary underline underline-offset-4" dir="ltr" href="${esc(r.url)}" rel="noopener">${esc(r.sha.slice(0, 7))}</a> · چند دقیقه بعد سایت با build تازه به‌روز می‌شود.`, 'ok');
    refreshRepo();
  } catch (e) {
    log(esc(ghErr(e)), 'error');
  }
}

function initArticle() {
  setVal('a-date', today());
  ['a-title', 'a-slug', 'a-desc', 'a-date', 'a-tags', 'a-cover-alt', 'a-body'].forEach((i) => $(i).addEventListener('input', onArticleChange));
  $('a-draft').addEventListener('change', onArticleChange);
  document.querySelectorAll<HTMLElement>('[data-md]').forEach((b) => b.addEventListener('click', () => mdApply(b.dataset.md!)));
  $('a-image').addEventListener('change', pickImage);
  $('a-cover').addEventListener('change', async (ev) => {
    const f = (ev.target as HTMLInputElement).files?.[0];
    state.cover = f ? { ext: extOf(f), data: new Uint8Array(await f.arrayBuffer()) } : undefined;
    onArticleChange();
  });
  $('a-save').addEventListener('click', async () => {
    saveSoon();
    await new Promise((r) => setTimeout(r, 900));
    log('پیش‌نویس روی همین دستگاه ذخیره شد.', 'ok');
  });
  $('a-publish').addEventListener('click', () => {
    const { files, doc, issues } = articleFiles();
    const errs = issues.filter((i) => i.level === 'error');
    if (errs.length) return log(`<b>انتشار ممکن نیست؛ خطاها را رفع کنید:</b><ul class="mt-2 space-y-1">${issuesHtml(errs)}</ul>`, 'error');
    publish(files, `studio: article ${doc.slug}`, `مقالهٔ «${doc.title}»`);
  });
  $('a-save-local').addEventListener('click', () => {
    const { files, doc, issues } = articleFiles();
    const errs = issues.filter((i) => i.level === 'error');
    if (errs.length) return log(`<b>ذخیره ممکن نیست؛ خطاها را رفع کنید:</b><ul class="mt-2 space-y-1">${issuesHtml(errs)}</ul>`, 'error');
    saveLocal(files, `مقالهٔ «${doc.title}»`);
  });
  $('a-zip').addEventListener('click', () => {
    const { files, doc, issues } = articleFiles();
    const errs = issues.filter((i) => i.level === 'error');
    if (errs.length) return log(`<b>خطاها را رفع کنید:</b><ul class="mt-2 space-y-1">${issuesHtml(errs)}</ul>`, 'error');
    downloadZip(files, `article-${doc.slug}.zip`);
    log('zip ساخته شد؛ راهنمای commit داخلش است.', 'ok');
  });
  const copyPrompt = async (prompt: string, what: string) => {
    const n = linkCount(state.linkIndex);
    const note = n ? `فهرست ${faDigits(n)} مورد از محتوای سایت برای لینک داخلی در پرامپت گذاشته شد.` : 'فهرست محتوای سایت در دسترس نبود؛ پرامپت بدون لینک داخلی ساخته شد.';
    try {
      await navigator.clipboard.writeText(prompt);
      log(`${what} کپی شد. ${note} آن را در هر چت هوش مصنوعی بچسبانید، بعد پاسخ را با «چسباندن پاسخ AI» وارد کنید.`, n ? 'ok' : 'warn');
    } catch {
      log(`کپی خودکار ممکن نشد؛ متن را دستی کپی کنید:<textarea class="field mt-2" rows="10" readonly>${esc(prompt)}</textarea>`, 'warn');
    }
  };
  $('a-copy-ai').addEventListener('click', async () => {
    await loadLinkIndex();
    await copyPrompt(buildArticlePrompt({ topic: val('a-title'), goal: val('a-desc'), keywords: val('a-tags'), index: state.linkIndex, selfSlug: val('a-slug').trim(), voice: voiceBlock() }), 'پرامپت نوشتن');
  });
  $('a-copy-enrich').addEventListener('click', async () => {
    if (!val('a-body').trim()) return log('برای غنی‌سازی اول متن مقاله را در کادر «متن» بنویسید یا بچسبانید.', 'error');
    await loadLinkIndex();
    await copyPrompt(
      buildEnrichPrompt({ topic: val('a-title'), keywords: val('a-tags'), index: state.linkIndex, selfSlug: val('a-slug').trim(), voice: voiceBlock(), body: val('a-body'), title: val('a-title'), description: val('a-desc'), tags: val('a-tags') }),
      'پرامپت غنی‌سازی متن'
    );
  });
  $('a-paste-toggle').addEventListener('click', () => $('a-paste-wrap').classList.toggle('hidden'));
  $('a-paste-apply').addEventListener('click', () => {
    const r = parseAiResponse(val('a-paste'));
    if (!r) return log('قالب پاسخ شناخته نشد.', 'error');
    const clean = Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined && v !== '')) as Partial<ArticleDoc>;
    fillArticle(clean);
    setVal('a-paste', '');
    $('a-paste-wrap').classList.add('hidden');
    log('پاسخ در فرم اعمال شد؛ حتماً خودتان بخوانید و اصلاح کنید.', 'ok');
    saveSoon();
  });
}

// ───────── پروژه ─────────
function projectForm(): ProjectForm {
  const slug = val('p-slug').trim();
  return {
    slug,
    title: val('p-title'),
    summary: val('p-summary'),
    kind: val('p-kind'),
    stage: val('p-stage'),
    tags: splitList(val('p-tags')),
    date: val('p-date').trim(),
    embedType: val('p-embed-type') as ProjectForm['embedType'],
    url: val('p-url'),
    height: Number(val('p-height')) || 640,
    sandbox: val('p-sandbox') as ProjectForm['sandbox'],
    links: parseLinks(val('p-links')),
    cover: state.pCover ? `/covers/${slug}.${state.pCover.ext}` : undefined,
    coverAlt: val('p-cover-alt'),
    featured: ($('p-featured') as HTMLInputElement).checked,
  };
}

function projectFiles(): { files: CommitFile[]; form: ProjectForm; issues: Issue[] } {
  const f = projectForm();
  const issues = validateProjectForm(f, !!state.imp && !state.imp.issues.some((i) => i.level === 'error'), state.projectRepo);
  if (f.embedType === 'local' && state.imp) issues.push(...state.imp.issues.filter((i) => i.level === 'error'));
  const files: CommitFile[] = [{ path: `src/content/projects/${f.slug}/project.yaml`, data: new TextEncoder().encode(buildProjectYaml(f)) }];
  if (f.embedType === 'local' && state.imp) for (const x of state.imp.files) files.push({ path: `src/content/projects/${f.slug}/play/${x.path}`, data: x.data });
  if (state.pCover) files.push({ path: `src/content/projects/${f.slug}/cover.${state.pCover.ext}`, data: state.pCover.data });
  return { files, form: f, issues };
}

async function onProjectFiles(files: File[], zip?: File) {
  try {
    log('در حال بررسی فایل‌ها…');
    const imp = await importProject(files, zip);
    state.imp = imp;
    $('p-issues').innerHTML = issuesHtml(imp.issues);
    if (!val('p-slug') && imp.suggestedSlug) setVal('p-slug', imp.suggestedSlug);
    if (val('p-embed-type') !== 'local') setVal('p-embed-type', 'local');
    hideLog();
  } catch (e) {
    log(esc(e instanceof Error ? e.message : 'خواندن فایل‌ها ممکن نشد.'), 'error');
  }
}

function initProject() {
  setVal('p-date', today());
  $('p-folder').addEventListener('change', (ev) => {
    const fs = [...((ev.target as HTMLInputElement).files ?? [])];
    if (fs.length) onProjectFiles(fs);
  });
  $('p-zip').addEventListener('change', (ev) => {
    const f = (ev.target as HTMLInputElement).files?.[0];
    if (f) onProjectFiles([], f);
  });
  $('p-cover').addEventListener('change', async (ev) => {
    const f = (ev.target as HTMLInputElement).files?.[0];
    state.pCover = f ? { ext: extOf(f), data: new Uint8Array(await f.arrayBuffer()) } : undefined;
  });
  const needs = (kind: 'publish' | 'zip' | 'local') => () => {
    const { files, form, issues } = projectFiles();
    const errs = issues.filter((i) => i.level === 'error');
    if (errs.length) return log(`<b>خطاها را رفع کنید:</b><ul class="mt-2 space-y-1">${issuesHtml(errs)}</ul>`, 'error');
    if (kind === 'zip') {
      downloadZip(files, `project-${form.slug}.zip`);
      return log('zip ساخته شد؛ راهنمای commit داخلش است.', 'ok');
    }
    if (kind === 'local') return saveLocal(files, `پروژهٔ «${form.title}»`);
    publish(files, `studio: project ${form.slug}`, `پروژهٔ «${form.title}»`);
  };
  $('p-publish').addEventListener('click', needs('publish'));
  $('p-zip-out').addEventListener('click', needs('zip'));
  $('p-save-local').addEventListener('click', needs('local'));
}

// ───────── راه‌اندازی ─────────
let rmEditor: ReturnType<typeof initRoadmapEditor> | undefined;
let libEditor: ReturnType<typeof initLibraryEditor> | undefined;
let started = false;
// ───────── تب Agent (قفل تا ۳ مقالهٔ منتشرشدهٔ خودتان) ─────────
function renderAgent() {
  const m = $('agent-meta');
  const own = Number(m.dataset.own ?? 0);
  const need = Number(m.dataset.need ?? 3);
  const open = own >= need;
  $('agent-progress-text').textContent = `${faDigits(Math.min(own, need))} از ${faDigits(need)} مقالهٔ منتشرشدهٔ خودتان`;
  $('agent-bar').style.width = `${Math.min(100, Math.round((own / need) * 100))}%`;
  $('agent-lock-msg').textContent = open
    ? 'قفل باز شد. Agent با کلید AI شما (تنظیمات) می‌نویسد؛ خروجی فقط پیش‌نویس است و خودتان منتشرش می‌کنید.'
    : `هنوز ${faDigits(need - own)} مقاله لازم است. مقالهٔ پیش‌نویس و مقاله‌های تولیدشده با Agent شمرده نمی‌شوند؛ عدد با هر build به‌روز می‌شود. تا آن موقع مقاله‌ها را با Studio خودتان بنویسید.`;
  $('agent-body').classList.toggle('hidden', !open);
  const chip = $('agent-lock-chip').querySelector('[data-text]')!;
  chip.textContent = open ? 'باز' : `${faDigits(own)}/${faDigits(need)}`;
  $('agent-lock-chip').dataset.open = open ? '1' : '0';
}

// ───────── تنظیمات کلید AI (BYOK) ─────────
const AI_CONF = 'pbh.ai';
const aiEndpointOk = (u: string) => /^https:\/\/[^\s/]+(\/[^\s]*)?$/.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/[^\s]*)?$/.test(u);
function aiState() {
  $('ai-key-state').textContent = state.aiKey ? 'یک کلید رمزشده روی این دستگاه ذخیره است.' : hasAiKey() ? 'کلید ذخیره‌شده با رمز فعلی باز نشد؛ کلید تازه وارد کنید.' : 'کلیدی ذخیره نشده است.';
}
function initAiSettings() {
  try {
    const c = JSON.parse(localStorage.getItem(AI_CONF) ?? '{}');
    setVal('ai-endpoint', c.endpoint ?? '');
    setVal('ai-model', c.model ?? '');
  } catch {}
  $('ai-save').addEventListener('click', async () => {
    const endpoint = val('ai-endpoint').trim().replace(/\/+$/, '');
    const model = val('ai-model').trim();
    if (endpoint && !aiEndpointOk(endpoint)) return log('آدرس سرویس باید https باشد (یا localhost برای مدل محلی).', 'error');
    localStorage.setItem(AI_CONF, JSON.stringify({ endpoint, model }));
    const k = val('ai-key').trim();
    if (k) {
      if (/\s/.test(k) || k.length < 8) return log('قالب کلید درست نیست.', 'error');
      await saveAiKey(state.key!, k);
      state.aiKey = k;
      setVal('ai-key', '');
    }
    aiState();
    log('تنظیمات هوش مصنوعی ذخیره شد.', 'ok');
  });
  $('ai-test').addEventListener('click', async () => {
    const endpoint = val('ai-endpoint').trim().replace(/\/+$/, '');
    if (!aiEndpointOk(endpoint) || !val('ai-model').trim() || !state.aiKey) return log('اول آدرس، مدل و کلید را ذخیره کنید.', 'error');
    log('در حال آزمایش اتصال…');
    try {
      const r = await fetch(`${endpoint}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${state.aiKey}` },
        body: JSON.stringify({ model: val('ai-model').trim(), max_tokens: 5, messages: [{ role: 'user', content: 'ping' }] }),
      });
      if (r.ok) log('اتصال برقرار است.', 'ok');
      else log(`سرویس پاسخ ${esc(String(r.status))} داد. آدرس، نام مدل و اعتبار کلید را بررسی کنید.`, 'error');
    } catch {
      log('درخواست انجام نشد؛ احتمالاً سرویس درخواست از مرورگر (CORS) را نمی‌پذیرد یا آدرس درست نیست. جایگزین: «Copy for AI» یا اجرای Agent در خط فرمان.', 'error');
    }
  });
  $('ai-clear').addEventListener('click', () => {
    clearAiKey();
    state.aiKey = undefined;
    aiState();
    log('کلید از این دستگاه پاک شد.', 'ok');
  });
  aiState();
}

// ───────── کمک‌های ویرایشگر مقاله: قالب‌ها، پیشنهاد توضیح/برچسب، گام‌ها ─────────
export const ARTICLE_TEMPLATES: Record<string, string> = {
  lesson: ':::summary\nدر دو سه جمله بنویسید این مقاله چه چیزی یاد می‌دهد و خواننده بعد از خواندنش چه کاری می‌تواند بکند.\n:::\n\n## مسئله چیست؟\nمسئله را با یک مثال ملموس شروع کنید.\n\n## مفهوم اصلی\nمفهوم را ساده و کوتاه توضیح دهید.\n\n## مرحله‌ها\n1. مرحلهٔ اول\n2. مرحلهٔ دوم\n3. مرحلهٔ سوم\n\n:::warning\nرایج‌ترین اشتباه را اینجا بنویسید.\n:::\n\n## پرسش‌های متداول\n### پرسش اول؟\nپاسخ کوتاه.\n\n### پرسش دوم؟\nپاسخ کوتاه.\n',
  project: ':::summary\nپروژه چیست، برای چه کسی است و چه مشکلی را حل می‌کند؟\n:::\n\n## ایده و انگیزه\nچرا این پروژه را ساختید؟\n\n## چطور کار می‌کند؟\nروش کار را در چند بند کوتاه توضیح دهید.\n\n## چه یاد گرفتم؟\nدرس‌ها و تصمیم‌های مهم.\n\n## قدم بعدی\nپروژه به کجا می‌رود؟\n',
  note: ':::summary\nنتیجهٔ یادداشت در دو جمله.\n:::\n\n## ایده\nایدهٔ اصلی را بنویسید.\n\n## چرا مهم است؟\nبا یک مثال توضیح دهید.\n',
  compare: ':::summary\nدو گزینه را مقایسه می‌کنیم و می‌گوییم هرکدام برای چه کسی مناسب است.\n:::\n\n## گزینهٔ اول\nویژگی‌ها، مزیت و محدودیت.\n\n## گزینهٔ دوم\nویژگی‌ها، مزیت و محدودیت.\n\n## کدام را انتخاب کنیم؟\nبر اساس موقعیت خواننده جمع‌بندی کنید.\n\n## پرسش‌های متداول\n### تفاوت اصلی چیست؟\nپاسخ کوتاه.\n',
};
const STOP = new Set('این که برای است های ها یک را از با در به بر هم تا اگر یا نیز شود می‌شود می‌کند کرد کنید کنیم باید خود همه بعد قبل چه چرا چون ولی اما هر دو سه مثل مورد بسیار بیشتر وقتی همان یعنی هستند بود بودن دارد دارند داشته'.split(/\s+/));
export function suggestDescription(body: string): string {
  const sum = body.match(/:::summary[^\n]*\n([\s\S]*?)\n:::/)?.[1];
  const raw = sum ?? body.replace(/:::[^\n]*/g, ' ').replace(/^#+.*$/gm, ' ');
  const plain = raw.replace(/```[\s\S]*?```/g, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`>#-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!plain) return '';
  let out = '';
  for (const sent of plain.split(/(?<=[.؟!؛])\s+/)) {
    if ([...(out + ' ' + sent).trim()].length > 160) break;
    out = (out + ' ' + sent).trim();
  }
  if (!out) out = [...plain].slice(0, 155).join('').trim();
  return out;
}
export function suggestTags(title: string, body: string): string[] {
  const freq = new Map<string, number>();
  for (const w of `${title} ${title} ${body.replace(/```[\s\S]*?```/g, ' ')}`.split(/[^\u0600-\u06FFA-Za-z0-9\u200c]+/)) {
    const t = w.replace(/\u200c+$/, '');
    if ([...t].length < 4 || STOP.has(t)) continue;
    freq.set(t, (freq.get(t) ?? 0) + 1);
  }
  return [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([w]) => w);
}
function initArticleHelpers() {
  document.querySelectorAll<HTMLElement>('[data-tpl]').forEach((b) =>
    b.addEventListener('click', () => {
      if (val('a-body').trim() && !confirm('متن فعلی با قالب جایگزین شود؟')) return;
      setVal('a-body', ARTICLE_TEMPLATES[b.dataset.tpl!] ?? '');
      onArticleChange();
    })
  );
  $('a-suggest-desc').addEventListener('click', () => {
    const d = suggestDescription(val('a-body'));
    if (!d) return log('اول متن را بنویسید تا از روی آن توضیح پیشنهاد شود.', 'warn');
    setVal('a-desc', d);
    onArticleChange();
  });
  $('a-suggest-tags').addEventListener('click', () => {
    const t = suggestTags(val('a-title'), val('a-body'));
    if (!t.length) return log('اول عنوان و متن را بنویسید.', 'warn');
    setVal('a-tags', t.join('، '));
    onArticleChange();
  });
  document.querySelectorAll<HTMLElement>('[data-step]').forEach((b) => b.addEventListener('click', () => $(b.dataset.step!).scrollIntoView({ block: 'center', behavior: 'smooth' })));
}

function initApp() {
  if (started) return;
  started = true;
  document.querySelectorAll<HTMLElement>('[data-go]').forEach((b) =>
    b.addEventListener('click', () => {
      const t = b.dataset.go!;
      if (t === 'article') newArticle();
      else if (t === 'roadmap') {
        rmEditor?.reset();
        go('roadmap');
      } else go(t);
    })
  );
  $('logout').addEventListener('click', () => location.reload());
  $('refresh-repo').addEventListener('click', refreshRepo);
  initSettings();
  initAiSettings();
  initArticle();
  initArticleHelpers();
  initProject();
  libEditor = initLibraryEditor({
    $,
    val,
    setVal,
    esc,
    ico,
    today,
    log,
    issuesHtml: issuesHtml as never,
    publish,
    downloadZip,
    saveLocal,
    linkIndex: () => state.linkIndex,
    repoItems: () => state.libraryRepo,
    connected: () => state.local || !!conf(),
    readRepo: readRepoText,
    saveDraft: async (id, title, data) => {
      if (!state.key) return false;
      await putDraft({ id, kind: 'library', title: `[کتابخانه] ${title}`, updatedAt: Date.now(), data: { enc: await encryptJson(state.key, data) } });
      renderHome();
      return true;
    },
    loadDraft: async (id) => {
      const d = await getDraft(id);
      return d && state.key ? await decryptJson(state.key, String((d.data as { enc?: string }).enc ?? '')) : null;
    },
  });
  initAgentUi({
    $,
    val,
    setVal,
    esc,
    ico,
    log,
    issuesHtml,
    today,
    ai: () => {
      let c: { endpoint?: string; model?: string } = {};
      try {
        c = JSON.parse(localStorage.getItem(AI_CONF) ?? '{}');
      } catch {}
      return { endpoint: c.endpoint ?? '', model: c.model ?? '', key: state.aiKey };
    },
    linkIndex: () => state.linkIndex,
    existingSlugs: () => state.articleRepo,
    locked: () => Number($('agent-meta').dataset.own ?? 0) < Number($('agent-meta').dataset.need ?? 3),
    save: (files, message, label) => {
      if (state.local) return saveLocal(files, label);
      if (conf()) return publish(files, message, label);
      downloadZip(files, 'pbh-agent.zip');
      log('به GitHub یا پروژهٔ محلی وصل نیستید؛ zip دانلود شد. راهنمای commit داخل آن است.', 'warn');
    },
    openInEditor: (doc, original) => {
      newArticle();
      fillArticle({ ...doc, draft: true, generatedBy: 'agent' });
      state.agentOriginal = { slug: doc.slug, body: original };
      onArticleChange();
    },
  });
  renderAgent();
  rmEditor = initRoadmapEditor({
    $,
    val,
    setVal,
    esc,
    ico,
    log,
    issuesHtml,
    publish,
    downloadZip,
    repo: () => ({ articles: state.articleRepo, projects: state.projectRepo, connected: state.local || !!conf() }),
    readRepoRoadmap: (slug) => readRepoText(`src/content/roadmaps/${slug}.yaml`),
    saveLocal,
  });
  renderHome();
  detectLocal().then(refreshRepo);
  loadLinkIndex().then(() => document.getElementById('a-body') && onArticleChange());
}

initGate();
