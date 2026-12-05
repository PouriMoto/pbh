// ناشر GitHub: commit چندفایلی با Git Data API (blob → tree → commit → ref).
export interface GhConf {
  owner: string;
  repo: string;
  branch: string;
  token: string;
  apiBase: string;
}

export type GhErrorKind = 'auth' | 'forbidden' | 'notfound' | 'conflict' | 'protected' | 'ratelimit' | 'network' | 'other';
export class GhError extends Error {
  constructor(
    public status: number,
    public kind: GhErrorKind,
    message: string
  ) {
    super(message);
  }
}

const faMsg: Record<GhErrorKind, string> = {
  auth: 'توکن نامعتبر یا منقضی است (۴۰۱). توکن تازه بسازید.',
  forbidden: 'دسترسی کافی نیست (۴۰۳). مجوز «Contents: Read and write» را برای این مخزن بدهید.',
  notfound: 'مخزن یا شاخه پیدا نشد (۴۰۴). نام مالک/مخزن/شاخه و دسترسی توکن به این مخزن را بررسی کنید.',
  conflict: 'تعارض هم‌زمان: شاخه همان لحظه تغییر کرد. دوباره امتحان کنید.',
  protected: 'شاخه محافظت‌شده است و commit مستقیم رد شد. در GitHub محافظت را بردارید یا روش zip را بزنید.',
  ratelimit: 'سقف تعداد درخواست GitHub پر شده؛ کمی بعد دوباره امتحان کنید.',
  network: 'ارتباط با GitHub برقرار نشد. اینترنت را بررسی کنید.',
  other: 'خطای ناشناخته از GitHub.',
};

/** فقط آدرس رسمی GitHub یا loopback (برای تست محلی) مجاز است تا توکن به جای دیگر نرود. */
export const apiBaseAllowed = (u: string) => u === 'https://api.github.com' || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(u);

export const ALLOWED_PREFIXES = ['src/content/articles/', 'src/content/projects/', 'src/content/roadmaps/'];
// کتابخانهٔ AI: فقط یک فایل در پوشهٔ هر آیتم (نه تصویر و نه فایل دیگر)
const LIBRARY_RE = /^src\/content\/ai-library\/[a-z0-9]+(?:-[a-z0-9]+)*\/index\.md$/;
// Agent: پروفایل لحن، قواعد و جفت‌های لحن (فقط همین نام‌ها)
const VOICE_RE = /^src\/content\/voice\/(?:profile\.md|rules\.md|pairs\/[a-z0-9]+(?:-[a-z0-9]+)*\.json)$/;
export const safePath = (p: string) =>
  !p.includes('..') && !p.startsWith('/') && !p.includes('\\') && !p.includes('//') && (ALLOWED_PREFIXES.some((x) => p.startsWith(x)) || LIBRARY_RE.test(p) || VOICE_RE.test(p));

async function call(c: GhConf, method: string, path: string, body?: unknown): Promise<any> {
  if (!apiBaseAllowed(c.apiBase)) throw new GhError(0, 'other', 'آدرس API مجاز نیست.');
  let res: Response;
  try {
    res = await fetch(c.apiBase + path, {
      method,
      headers: {
        Authorization: `Bearer ${c.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new GhError(0, 'network', faMsg.network);
  }
  if (res.ok) return res.status === 204 ? null : res.json();
  let msg = '';
  try {
    msg = (await res.json()).message ?? '';
  } catch {}
  const remaining = res.headers.get('x-ratelimit-remaining');
  let kind: GhErrorKind = 'other';
  if (res.status === 401) kind = 'auth';
  else if (res.status === 404) kind = 'notfound';
  else if (res.status === 403 && (remaining === '0' || /rate limit/i.test(msg))) kind = 'ratelimit';
  else if (res.status === 403) kind = /protected|required status|review/i.test(msg) ? 'protected' : 'forbidden';
  else if (res.status === 409 || (res.status === 422 && /fast.?forward|reference/i.test(msg))) kind = 'conflict';
  else if (res.status === 422 && /protected|rule/i.test(msg)) kind = 'protected';
  throw new GhError(res.status, kind, `${faMsg[kind]}${msg ? ` (${msg})` : ''}`);
}

const repoPath = (c: GhConf) => `/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}`;

export async function testConnection(c: GhConf): Promise<{ name: string; canPush: boolean | null; branch: string }> {
  const r = await call(c, 'GET', repoPath(c));
  await call(c, 'GET', `${repoPath(c)}/git/ref/heads/${encodeURIComponent(c.branch)}`);
  return { name: r.full_name, canPush: r.permissions ? !!r.permissions.push : null, branch: c.branch };
}

export async function listDir(c: GhConf, dir: string): Promise<Array<{ name: string; path: string }>> {
  try {
    const r = await call(c, 'GET', `${repoPath(c)}/contents/${dir}?ref=${encodeURIComponent(c.branch)}`);
    return Array.isArray(r) ? r.filter((x: any) => x.type === 'file').map((x: any) => ({ name: x.name, path: x.path })) : [];
  } catch (e) {
    if (e instanceof GhError && e.kind === 'notfound') return [];
    throw e;
  }
}

/** نام پوشه‌های زیر یک مسیر (برای فهرست مقاله‌ها و پروژه‌ها که هرکدام یک پوشه‌اند) */
export async function listDirs(c: GhConf, dir: string): Promise<Array<{ name: string; path: string }>> {
  try {
    const r = await call(c, 'GET', `${repoPath(c)}/contents/${dir}?ref=${encodeURIComponent(c.branch)}`);
    return Array.isArray(r) ? r.filter((x: any) => x.type === 'dir').map((x: any) => ({ name: x.name, path: x.path })) : [];
  } catch (e) {
    if (e instanceof GhError && e.kind === 'notfound') return [];
    throw e;
  }
}

export async function readText(c: GhConf, path: string): Promise<string> {
  const r = await call(c, 'GET', `${repoPath(c)}/contents/${path}?ref=${encodeURIComponent(c.branch)}`);
  const bin = atob(String(r.content).replace(/\n/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
}

export const toB64 = (u: Uint8Array) => {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < u.length; i += CH) s += String.fromCharCode(...u.subarray(i, i + CH));
  return btoa(s);
};

export interface CommitFile {
  path: string;
  data: Uint8Array;
}

export async function commitFiles(c: GhConf, files: CommitFile[], message: string, onProgress?: (done: number, total: number) => void): Promise<{ sha: string; url: string }> {
  for (const f of files) if (!safePath(f.path)) throw new GhError(0, 'other', `مسیر غیرمجاز: ${f.path}`);
  if (!files.length) throw new GhError(0, 'other', 'فایلی برای انتشار نیست.');
  const base = repoPath(c);
  // ۱) blobها (فقط یک‌بار؛ در تلاش دوباره استفاده می‌شوند)
  const blobs: Array<{ path: string; sha: string }> = [];
  let done = 0;
  const queue = [...files];
  const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
    while (queue.length) {
      const f = queue.shift()!;
      const b = await call(c, 'POST', `${base}/git/blobs`, { content: toB64(f.data), encoding: 'base64' });
      blobs.push({ path: f.path, sha: b.sha });
      onProgress?.(++done, files.length);
    }
  });
  await Promise.all(workers);

  // ۲) tree → commit → ref با تلاش دوباره هنگام تعارض
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const ref = await call(c, 'GET', `${base}/git/ref/heads/${encodeURIComponent(c.branch)}`);
      const parent = ref.object.sha as string;
      const parentCommit = await call(c, 'GET', `${base}/git/commits/${parent}`);
      const tree = await call(c, 'POST', `${base}/git/trees`, {
        base_tree: parentCommit.tree.sha,
        tree: blobs.map((b) => ({ path: b.path, mode: '100644', type: 'blob', sha: b.sha })),
      });
      const commit = await call(c, 'POST', `${base}/git/commits`, { message, tree: tree.sha, parents: [parent] });
      await call(c, 'PATCH', `${base}/git/refs/heads/${encodeURIComponent(c.branch)}`, { sha: commit.sha, force: false });
      return { sha: commit.sha, url: `https://github.com/${c.owner}/${c.repo}/commit/${commit.sha}` };
    } catch (e) {
      lastErr = e;
      if (!(e instanceof GhError && e.kind === 'conflict')) throw e;
    }
  }
  throw lastErr;
}
