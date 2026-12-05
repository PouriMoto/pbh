// افزودن بخش/صفحهٔ تازه به src/config/sections.ts
//   npm run new:page -- <slug> "عنوان" [--live] [--nav=main|more] [--icon=tabler:file]
// بدون --live: صفحهٔ «به‌زودی» (noindex، خارج از sitemap).
// با --live: فایل src/content/pages/<slug>.mdx هم ساخته می‌شود و صفحه بلافاصله منتشر می‌شود.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';

const args = process.argv.slice(2);
const flags = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => { const [k, v] = a.slice(2).split('='); return [k, v ?? true]; }));
const [slug, title] = args.filter((a) => !a.startsWith('--'));

if (!slug || !title) {
  console.error('استفاده: npm run new:page -- <slug> "عنوان" [--live] [--nav=main|more] [--icon=tabler:file]');
  process.exit(1);
}
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
  console.error('slug باید انگلیسی و با خط‌تیره باشد (مثلاً: market-analysis).');
  process.exit(1);
}

const file = new URL('../src/config/sections.ts', import.meta.url);
let src = readFileSync(file, 'utf8');
if (new RegExp(`slug: '${slug}'`).test(src)) {
  console.error(`بخش «${slug}» از قبل در sections.ts هست.`);
  process.exit(1);
}

const status = flags.live ? 'live' : 'soon';
const nav = flags.nav === 'main' || flags.nav === 'more' ? `'${flags.nav}'` : "'more'";
const icon = typeof flags.icon === 'string' ? flags.icon : 'tabler:file-text';
const esc = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

const entry = `  {
    slug: '${slug}',
    title: '${esc(title)}',
    summary: 'یک خط دربارهٔ این بخش (ویرایش کنید).',
    description: 'توضیح متا برای موتورهای جست‌وجو (ویرایش کنید).',
    icon: '${icon}',
    status: '${status}',
    nav: ${nav},${status === 'soon' ? "\n    plans: ['آنچه برنامه دارید را اینجا بنویسید (هنوز انجام نشده)']," : ''}
  },
`;
const marker = '];\n\nexport const bySlug';
if (!src.includes(marker)) {
  console.error('ساختار sections.ts تغییر کرده؛ ورودی را دستی اضافه کنید.');
  process.exit(1);
}
src = src.replace(marker, entry + marker);
writeFileSync(file, src);
console.log(`✓ بخش «${slug}» با وضعیت ${status} به src/config/sections.ts اضافه شد.`);

if (flags.live) {
  const dir = new URL('../src/content/pages/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  const mdx = new URL(`${slug}.mdx`, dir);
  if (!existsSync(mdx)) writeFileSync(mdx, `---\ntitle: ${title}\n---\n\n## ${title}\n\nمتن این صفحه را اینجا بنویسید. (Markdown / MDX)\n`);
  console.log(`✓ src/content/pages/${slug}.mdx ساخته شد؛ متن را بنویسید.`);
} else {
  console.log('بعداً که محتوا آماده شد: status را به live تغییر دهید و src/content/pages/' + slug + '.mdx را بسازید (یا custom: true با src/pages/' + slug + '.astro).');
}
