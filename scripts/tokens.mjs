// منبع واحد توکن‌ها: src/config/tokens.json
//   node scripts/tokens.mjs           → بررسی کنتراست AA (در صورت خطا کد خروج ۱)
//   node scripts/tokens.mjs --write   → بررسی + تولید public/brand/* و src/styles/tokens.css
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const tokens = JSON.parse(readFileSync(new URL('../src/config/tokens.json', import.meta.url), 'utf8'));

import { ratio } from './contrast.mjs';

let failed = 0;
const rows = [];
for (const [theme, t] of Object.entries(tokens.themes)) {
  for (const p of tokens.pairs) {
    const r = ratio(t[p.fg], t[p.bg]);
    const ok = r >= p.min;
    if (!ok) failed++;
    rows.push({ theme, label: p.label, fg: t[p.fg], bg: t[p.bg], ratio: r.toFixed(2), ok });
  }
  for (const f of tokens.forbidden) {
    const r = ratio(t[f.fg], t[f.bg]);
    rows.push({ theme, label: `(ممنوع) ${f.reason}`, fg: t[f.fg], bg: t[f.bg], ratio: r.toFixed(2), ok: true, note: 'info' });
  }
}
const verbose = process.argv.includes('--verbose');
for (const r of rows) if (verbose || !r.ok) console.log(`${r.note ? 'INFO' : r.ok ? 'PASS' : 'FAIL'}  ${r.theme.padEnd(5)} ${r.ratio.padStart(5)}  ${r.fg} on ${r.bg}  ${r.label}`);
if (failed) {
  console.error(`\n${failed} جفت‌رنگ کمتر از AA است.`);
  process.exit(1);
}
console.log(verbose ? `\nهمهٔ ${rows.filter((r) => !r.note).length} جفت‌رنگ AA هستند.` : `tokens: colors OK (${rows.filter((r) => !r.note).length} pairs pass AA)`);

if (process.argv.includes('--write')) {
  const kebab = (k) => k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
  const block = (t) => Object.entries(t).map(([k, v]) => `  --pbh-${kebab(k)}: ${v};`).join('\n');
  const css = `/* pbh design tokens v${tokens.version} — تولیدشده از src/config/tokens.json؛ دستی ویرایش نکنید. */
:root {
${block(tokens.themes.light)}
  --pbh-logo-yellow: ${tokens.logo.yellow};
  --pbh-logo-black: ${tokens.logo.black};
  color-scheme: light;
}
.dark {
${block(tokens.themes.dark)}
  color-scheme: dark;
}
`;
  mkdirSync(new URL('../public/brand/', import.meta.url), { recursive: true });
  writeFileSync(new URL('../public/brand/tokens.css', import.meta.url), css);
  writeFileSync(new URL('../src/styles/tokens.css', import.meta.url), css);
  writeFileSync(new URL('../public/brand/tokens.json', import.meta.url), JSON.stringify(tokens, null, 2) + '\n');
  if (verbose) console.log('tokens.css و tokens.json نوشته شد.');
}
