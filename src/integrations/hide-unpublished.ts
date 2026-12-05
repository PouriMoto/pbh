// در سایت منتشرشده، بخش‌های بدون محتوا (soon) و بخش‌های فقط-dev (مثل brand) نباید وجود داشته باشند.
// بخش‌های دستی (projects، articles، …) فایل ثابت در src/pages دارند؛ پس این hook پس از build آن‌ها را از خروجی برمی‌دارد.
// (در `npm run dev` کار نمی‌کند، چون dev پیش‌نمایش است.)
import { existsSync, readdirSync, rmSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';

import { sections, statusOf, withUrl } from '../config/sections';
import { publishedCount } from '../lib/content-status';

export default function hideUnpublished(): AstroIntegration {
  return {
    name: 'hide-unpublished',
    hooks: {
      'astro:build:done': ({ dir }) => {
        const out = fileURLToPath(dir);
        for (const s of sections) {
          const st = statusOf(s);
          if (st !== 'soon' && st !== 'dev') continue;
          const target = join(out, withUrl(s));
          if (!existsSync(target)) continue;
          if (st === 'dev') {
            // کل پوشه (برای brand: شامل tokens.css/json)
            rmSync(target, { recursive: true, force: true });
          } else {
            rmSync(join(target, 'index.html'), { force: true });
            if (readdirSync(target).length === 0) rmdirSync(target);
          }
        }
        // خوراک RSS فقط وقتی مقالهٔ منتشرشده هست
        if (publishedCount('articles') === 0) rmSync(join(out, 'rss.xml'), { force: true });
      },
    },
  };
}
