// ذخیرهٔ مستقیم Studio در پوشهٔ پروژه، فقط در `npm run dev` (apply: 'serve'؛ در build هیچ اثری ندارد).
// میدل‌ور /__pbh فقط برای صفحهٔ ادمینِ همین کامپیوتر است و فقط داخل src/content/{articles,projects,roadmaps} می‌نویسد.
//
// دفاع‌ها (همه برای هر درخواست):
//   • Host فقط localhost / 127.0.0.1 / [::1] (جلوی DNS rebinding)
//   • سربرگ سفارشی x-pbh-local: 1 (مرورگر برای سایت‌های بیگانه پیش‌پرواز CORS می‌فرستد و ما هرگز اجازه نمی‌دهیم)
//   • اگر Origin هست باید دقیقاً http://<Host> باشد؛ Sec-Fetch-Site: cross-site رد می‌شود
//   • مسیر: فقط الگوهای مجاز؛ بدون .. ، مسیر مطلق، بک‌اسلش، //، NUL، درایو ویندوز؛ resolve + realpath داخل ریشه
//   • اول همهٔ فایل‌ها اعتبارسنجی می‌شوند، بعد نوشتن
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

const MAX_BODY = 160 * 1024 * 1024;
const MAX_FILE = 55 * 1024 * 1024;
const MAX_FILES = 1600;
const HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/;
const SLUG = '[a-z0-9]+(?:-[a-z0-9]+)*';
const KINDS = ['articles', 'projects', 'roadmaps', 'ai-library'] as const;
type Kind = (typeof KINDS)[number];

const WRITE_RES = [
  new RegExp(`^src/content/articles/${SLUG}/[^/]+(?:/[^/]+)*$`),
  new RegExp(`^src/content/projects/${SLUG}/[^/]+(?:/[^/]+)*$`),
  new RegExp(`^src/content/roadmaps/${SLUG}\\.ya?ml$`),
  new RegExp(`^src/content/ai-library/${SLUG}/index\\.md$`),
  new RegExp(`^src/content/voice/(?:profile\\.md|rules\\.md|pairs/${SLUG}\\.json)$`),
];
const READ_RES = [
  new RegExp(`^src/content/articles/${SLUG}/index\\.mdx?$`),
  new RegExp(`^src/content/projects/${SLUG}/project\\.ya?ml$`),
  new RegExp(`^src/content/roadmaps/${SLUG}\\.ya?ml$`),
  new RegExp(`^src/content/ai-library/${SLUG}/index\\.md$`),
];

/** مسیر نسبی امن؟ (بدون هیچ ترفند پیمایش) */
export function cleanRel(p: unknown): string | null {
  if (typeof p !== 'string' || !p || p.length > 400) return null;
  if (p.includes('\0') || p.includes('\\') || p.includes('//') || p.startsWith('/') || /^[a-zA-Z]:/.test(p) || p.includes(':')) return null;
  if (p.split('/').some((seg) => seg === '' || seg === '.' || seg === '..' || seg.startsWith('.'))) return null;
  return p;
}
export const writeAllowed = (p: unknown): p is string => {
  const c = cleanRel(p);
  return !!c && WRITE_RES.some((r) => r.test(c));
};
export const readAllowed = (p: unknown): p is string => {
  const c = cleanRel(p);
  return !!c && READ_RES.some((r) => r.test(c));
};

/** مقصد واقعی (پس از resolve و دنبال‌کردن symlink نزدیک‌ترین پوشهٔ موجود) باید داخل src/content بماند */
function insideContent(root: string, rel: string): string | null {
  const base = resolve(root, 'src/content');
  const abs = resolve(root, rel);
  if (!abs.startsWith(base + sep)) return null;
  let probe = dirname(abs);
  while (!existsSync(probe) && probe.length > base.length) probe = dirname(probe);
  try {
    const real = realpathSync(probe);
    const realBase = existsSync(base) ? realpathSync(base) : base;
    if (real !== realBase && !real.startsWith(realBase + sep)) return null;
  } catch {
    return null;
  }
  return abs;
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<Buffer | 'too-big'> {
  const declared = Number(req.headers['content-length'] ?? 0);
  if (declared > MAX_BODY) return 'too-big';
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const ch of req) {
    size += (ch as Buffer).length;
    if (size > MAX_BODY) return 'too-big';
    chunks.push(ch as Buffer);
  }
  return Buffer.concat(chunks);
}

function listKind(root: string, kind: Kind): string[] {
  const dir = join(root, 'src/content', kind);
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    if (kind === 'roadmaps') {
      if (e.isFile() && /\.ya?ml$/.test(e.name)) out.push(e.name.replace(/\.ya?ml$/, ''));
    } else if (e.isDirectory() && new RegExp(`^${SLUG}$`).test(e.name)) {
      const marker = kind === 'articles' || kind === 'ai-library' ? ['index.md', 'index.mdx'] : ['project.yaml', 'project.yml'];
      if (marker.some((m) => existsSync(join(dir, e.name, m)))) out.push(e.name);
    }
  }
  return out.sort();
}

export default function localWrite(): Plugin {
  const root = process.cwd();
  return {
    name: 'pbh-local-write',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__pbh', async (req, res) => {
        try {
          const host = String(req.headers.host ?? '');
          if (!HOST_RE.test(host)) return send(res, 403, { error: 'Host مجاز نیست.' });
          if (req.headers['x-pbh-local'] !== '1') return send(res, 403, { error: 'سربرگ لازم نیست.' });
          const origin = req.headers.origin;
          if (origin !== undefined && origin !== `http://${host}`) return send(res, 403, { error: 'Origin مجاز نیست.' });
          if (req.headers['sec-fetch-site'] === 'cross-site') return send(res, 403, { error: 'درخواست بین‌سایتی رد شد.' });

          const url = new URL(req.url ?? '/', `http://${host}`);
          const route = url.pathname;

          if (req.method === 'GET' && route === '/ping') return send(res, 200, { ok: true, pbh: 'local' });

          if (req.method === 'GET' && route === '/list') {
            const dir = url.searchParams.get('dir');
            if (!KINDS.includes(dir as Kind)) return send(res, 400, { error: 'dir نامعتبر است.' });
            return send(res, 200, { names: listKind(root, dir as Kind) });
          }

          if (req.method === 'GET' && route === '/read') {
            const p = url.searchParams.get('path');
            if (!readAllowed(p)) return send(res, 400, { error: 'مسیر خواندن مجاز نیست.' });
            const abs = insideContent(root, p);
            if (!abs || !existsSync(abs)) return send(res, 404, { error: 'فایل پیدا نشد.' });
            return send(res, 200, { text: readFileSync(abs, 'utf8') });
          }

          if (req.method === 'POST' && route === '/write') {
            const raw = await readBody(req);
            if (raw === 'too-big') return send(res, 413, { error: 'حجم درخواست از حد مجاز بیشتر است.' });
            let data: { files?: Array<{ path?: unknown; b64?: unknown }> };
            try {
              data = JSON.parse(raw.toString('utf8'));
            } catch {
              return send(res, 400, { error: 'JSON نامعتبر است.' });
            }
            const files = data.files;
            if (!Array.isArray(files) || files.length === 0) return send(res, 400, { error: 'فایلی فرستاده نشده.' });
            if (files.length > MAX_FILES) return send(res, 413, { error: 'تعداد فایل‌ها بیش از حد است.' });
            // ۱) اعتبارسنجی کامل پیش از هر نوشتن
            const plan: Array<{ abs: string; rel: string; buf: Buffer }> = [];
            const seen = new Set<string>();
            for (const f of files) {
              if (!f || !writeAllowed(f.path)) return send(res, 400, { error: `مسیر مجاز نیست: ${String(f?.path).slice(0, 120)}` });
              if (typeof f.b64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(f.b64)) return send(res, 400, { error: `محتوای نامعتبر: ${f.path}` });
              if (f.b64.length > Math.ceil((MAX_FILE * 4) / 3) + 8) return send(res, 413, { error: `فایل بزرگ‌تر از حد مجاز: ${f.path}` });
              if (seen.has(f.path)) return send(res, 400, { error: `مسیر تکراری: ${f.path}` });
              seen.add(f.path);
              const abs = insideContent(root, f.path);
              if (!abs) return send(res, 400, { error: `مقصد خارج از محتوا: ${f.path}` });
              const buf = Buffer.from(f.b64, 'base64');
              if (buf.length > MAX_FILE) return send(res, 413, { error: `فایل بزرگ‌تر از حد مجاز: ${f.path}` });
              plan.push({ abs, rel: f.path, buf });
            }
            // ۲) نوشتن
            for (const p of plan) {
              mkdirSync(dirname(p.abs), { recursive: true });
              writeFileSync(p.abs, p.buf);
            }
            return send(res, 200, { ok: true, written: plan.map((p) => p.rel) });
          }

          return send(res, 404, { error: 'پیدا نشد.' });
        } catch (e) {
          return send(res, 500, { error: `خطای داخلی: ${(e as Error).message}` });
        }
      });
    },
  };
}
