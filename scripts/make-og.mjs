// ساخت تصویر اشتراک‌گذاری (OG) ۱۲۰۰×۶۳۰ از توکن‌ها، فونت‌ها و لوگو:  node scripts/make-og.mjs
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const t = JSON.parse(readFileSync(new URL('../src/config/tokens.json', import.meta.url), 'utf8'));
const dark = t.themes.dark;
const fav = readFileSync(new URL('../src/assets/favicons/favicon.svg', import.meta.url), 'utf8');
const logoPath = fav.match(/ d="([^"]+)"/)[1];
const dir = mkdtempSync(join(tmpdir(), 'og-'));
for (const f of ['fanavari-700.woff2', 'vazir-400.woff2', 'vazir-700.woff2']) copyFileSync(new URL(`../public/fonts/${f}`, import.meta.url), join(dir, f));
writeFileSync(
  join(dir, 'og.html'),
  `<!doctype html><html dir="rtl" lang="fa"><meta charset="utf-8"><style>
@font-face{font-family:F;src:url(fanavari-700.woff2);font-weight:700}
@font-face{font-family:V;src:url(vazir-400.woff2);font-weight:400}
@font-face{font-family:V;src:url(vazir-700.woff2);font-weight:700}
*{margin:0;box-sizing:border-box}
body{width:1200px;height:630px;background:${dark.bg};color:${dark.text};font-family:V;display:flex;align-items:center;gap:70px;padding:0 90px;position:relative;overflow:hidden}
.bar{position:absolute;inset-inline:0;bottom:0;height:14px;background:linear-gradient(90deg,${dark.brand} 0 66%,${dark.accent} 66% 100%)}
.t{flex:1}h1{font-family:F;font-weight:700;font-size:92px;line-height:1.4}
.r{font-size:38px;color:${dark.brand};margin-top:10px;font-weight:700;line-height:1.7}
.i{font-size:28px;color:${dark.muted};margin-top:18px}
.b{position:absolute;top:40px;inset-inline-start:90px;font-family:F;font-size:36px;color:${t.logo.yellow}}
</style><body><div class="b">pbh</div>
<div class="t"><h1>پوریا باقرزاده</h1><div class="r">طراحی محصولات دیجیتال با رویکرد تحلیلی</div><div class="i">بازی‌وارسازی · یادگیری تعاملی · هوش مصنوعی · مالی</div></div>
<svg width="300" height="300" viewBox="0 0 1440 1440"><rect width="1440" height="1440" rx="300" fill="${t.logo.black}" stroke="${dark.border}" stroke-width="24"/><path fill="${t.logo.yellow}" d="${logoPath}"/></svg>
<div class="bar"></div></body></html>`
);
const b = await chromium.launch();
const pg = await b.newPage({ viewport: { width: 1200, height: 630 } });
await pg.goto('file://' + join(dir, 'og.html'));
await pg.waitForTimeout(500);
await pg.screenshot({ path: new URL('../src/assets/images/default.png', import.meta.url).pathname });
await b.close();
console.log('OG ساخته شد.');
