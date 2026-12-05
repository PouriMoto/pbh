// تصویرها و فایل‌های اجرایی کنار هر مقاله/پروژه در src/content می‌مانند (یک پوشه برای هر مورد)
// و در همان آدرس‌های همیشگی سرو می‌شوند. هیچ پوشهٔ public/ دومی برای محتوا لازم نیست.
//
//   src/content/articles/<slug>/<file>        →  /articles/<slug>/<file>   (به‌جز index.md|mdx)
//   src/content/projects/<slug>/play/<path>   →  /play/<slug>/<path>
//   src/content/projects/<slug>/cover.<ext>   →  /covers/<slug>.<ext>
//
// dev: میدل‌ور Vite همین فایل‌ها را مستقیم می‌خواند. build: پس از ساخت، کپی در خروجی
// (فقط برای مقالهٔ منتشرشده و پروژهٔ published؛ پیش‌نویس‌ها در سایت نمی‌روند).
import { createReadStream, cpSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';

import { loadContentIndex } from '../lib/graph/load';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
  '.wasm': 'application/wasm',
};

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const isMeta = (name: string) => /^index\.(md|mdx)$/.test(name);

/** آدرس عمومی را به فایل واقعی در src/content نگاشت می‌کند (یا null). */
export function resolvePublicUrl(root: string, url: string): string | null {
  let p: string;
  try {
    p = decodeURIComponent(url.split('?')[0].split('#')[0]);
  } catch {
    return null;
  }
  if (p.includes('\0') || p.includes('\\') || p.includes('..')) return null;
  let m: RegExpMatchArray | null;
  let file: string | null = null;
  if ((m = p.match(/^\/articles\/([^/]+)\/(.+)$/)) && SLUG.test(m[1]) && !isMeta(m[2])) {
    file = join(root, 'src/content/articles', m[1], m[2]);
  } else if ((m = p.match(/^\/play\/([^/]+)\/(.*)$/)) && SLUG.test(m[1])) {
    file = join(root, 'src/content/projects', m[1], 'play', m[2] || 'index.html');
  } else if ((m = p.match(/^\/covers\/([^/]+)\.([a-z0-9]+)$/i)) && SLUG.test(m[1])) {
    file = join(root, 'src/content/projects', m[1], `cover.${m[2].toLowerCase()}`);
  }
  if (!file) return null;
  const abs = resolve(file);
  const content = resolve(root, 'src/content') + sep;
  if (!abs.startsWith(content)) return null;
  if (existsSync(abs) && statSync(abs).isDirectory()) {
    const idx = join(abs, 'index.html');
    return existsSync(idx) ? idx : null;
  }
  return existsSync(abs) ? abs : null;
}

function copyDirFiltered(src: string, dest: string, skip: (name: string) => boolean) {
  mkdirSync(dest, { recursive: true });
  for (const e of readdirSync(src, { withFileTypes: true })) {
    if (skip(e.name)) continue;
    const a = join(src, e.name);
    const b = join(dest, e.name);
    if (e.isDirectory()) copyDirFiltered(a, b, () => false);
    else cpSync(a, b);
  }
}

export default function contentAssets(): AstroIntegration {
  const root = process.cwd();
  return {
    name: 'content-assets',
    hooks: {
      'astro:server:setup': ({ server }) => {
        server.middlewares.use((req, res, next) => {
          if (req.method !== 'GET' && req.method !== 'HEAD') return next();
          const url = req.url ?? '';
          const bare = url.split('?')[0];
          // /play/<slug> بدون اسلش → با اسلش (تا مسیرهای نسبی بازی کار کنند)
          if (/^\/play\/[^/]+$/.test(bare) && resolvePublicUrl(root, bare + '/')) {
            res.statusCode = 301;
            res.setHeader('Location', bare + '/');
            return res.end();
          }
          const file = resolvePublicUrl(root, url);
          if (!file) return next();
          res.setHeader('Content-Type', MIME[extname(file).toLowerCase()] ?? 'application/octet-stream');
          res.setHeader('Cache-Control', 'no-store');
          if (req.method === 'HEAD') return res.end();
          createReadStream(file).pipe(res);
        });
      },
      'astro:build:done': ({ dir }) => {
        const out = fileURLToPath(dir);
        const { articles, projects } = loadContentIndex();
        for (const a of articles) {
          if (a.draft) continue;
          const src = join(root, 'src/content/articles', a.slug);
          copyDirFiltered(src, join(out, 'articles', a.slug), isMeta);
        }
        for (const p of projects) {
          if (!p.published) continue;
          const base = join(root, 'src/content/projects', p.slug);
          const play = join(base, 'play');
          if (existsSync(play)) copyDirFiltered(play, join(out, 'play', p.slug), () => false);
          for (const f of existsSync(base) ? readdirSync(base) : []) {
            if (/^cover\.[a-z0-9]+$/i.test(f)) {
              mkdirSync(join(out, 'covers'), { recursive: true });
              cpSync(join(base, f), join(out, 'covers', `${p.slug}${extname(f)}`));
            }
          }
        }
      },
    },
  };
}
