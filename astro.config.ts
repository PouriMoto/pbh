import path from 'path';
import { fileURLToPath } from 'url';

import { defineConfig } from 'astro/config';

import { unified } from '@astrojs/markdown-remark';

import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import mdx from '@astrojs/mdx';
import icon from 'astro-icon';
import compress from 'astro-compress';

import siteConfig from './src/integrations/site-config';
import contentAssets from './src/integrations/content-assets';
import hideUnpublished from './src/integrations/hide-unpublished';
import dashboard from './dashboard/integration';

import { readingTimeRemarkPlugin, responsiveTablesRehypePlugin } from './src/lib/frontmatter';
import { remarkCallouts } from './src/lib/remark-callouts';
import { prodHiddenPaths } from './src/config/sections';
import { roadmapNoindexPaths, lastmodByPath } from './src/lib/graph/load';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// بخش‌های خالی/فقط-dev در خروجی نیستند؛ ادمین و گره‌های کم‌محتوا هم نباید در sitemap بیایند.
const excluded = new Set([...prodHiddenPaths(), '/admin/', ...roadmapNoindexPaths()]);
// تاریخ واقعی تغییر هر صفحه از خود محتوا (صفحه‌هایی که تاریخ ندارند، lastmod ندارند)
const lastmod = lastmodByPath();

export default defineConfig({
  output: 'static',
  // فقط برای تست‌ها (خروجی جدا)؛ در استفادهٔ عادی dist
  outDir: process.env.PBH_OUT || './dist',

  // `site` و `base` از src/config/site.yaml تنظیم می‌شوند (src/integrations/site-config).
  trailingSlash: 'always',

  // CSS درون‌خطی: یک رفت‌وبرگشت شبکه کمتر پیش از اولین رنگ‌آمیزی (CSS حدود ۱۲٫۵ کیلوبایت gzip)
  build: { inlineStylesheets: 'always' },

  integrations: [
    sitemap({
      filter: (page) => !excluded.has(new URL(page).pathname),
      serialize: (item) => {
        const d = lastmod.get(new URL(item.url).pathname);
        if (d) item.lastmod = new Date(`${d}T00:00:00Z`).toISOString();
        return item;
      },
    }),
    mdx(),
    icon({
      // آیکون‌های SVG محلی: <Icon name="file-name" /> از این پوشه
      iconDir: 'src/assets/icons',
      include: { tabler: ['*'] },
    }),

    compress({
      // csso عمداً خاموش است: صورت media-range تیلویند ۴ را نمی‌فهمد و بلوک‌ها را حذف می‌کند.
      CSS: { csso: false, lightningcss: { minify: true } },
      HTML: {
        'html-minifier-terser': {
          removeAttributeQuotes: false,
        },
      },
      Image: false,
      JavaScript: true,
      SVG: false,
      Logger: 1,
    }),

    siteConfig({
      config: './src/config/site.yaml',
    }),

    // تصویر و فایل اجرایی کنار هر مقاله/پروژه (src/content/...) را سرو و در build کپی می‌کند؛ پس از compress تا فایل‌های شما دست‌نخورده بمانند.
    contentAssets(),

    // بخش‌های خالی (soon) و فقط-dev (brand) و rss بدون مقاله را پس از build از خروجی برمی‌دارد.
    hideUnpublished(),

    // داشبورد (Studio): /admin/ و ذخیرهٔ مستقیم در dev؛ افزونهٔ مستقل در پوشهٔ dashboard/
    dashboard(),
  ],

  image: {
    // فقط تصویرهای محلی؛ هیچ دامنهٔ بیرونی مجاز نیست.
    responsiveStyles: true,
  },

  markdown: {
    processor: unified({
      remarkPlugins: [readingTimeRemarkPlugin, remarkCallouts],
      rehypePlugins: [responsiveTablesRehypePlugin],
    }),
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark' },
    },
  },

  vite: {
    plugins: [tailwindcss()],
    resolve: {
      alias: {
        '~': path.resolve(__dirname, './src'),
      },
    },
  },
});
