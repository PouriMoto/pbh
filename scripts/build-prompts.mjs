// قالب پرامپت‌ها برای کپی دستی در هر چت AI (docs/templates/prompts.txt) از همان کد Studio ساخته می‌شود،
// تا هرگز با پرامپتی که Studio می‌دهد ناهمخوان نشود.   npm run prompts
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

const out = mkdtempSync(join(tmpdir(), 'pbh-prompts-'));
const outfile = join(out, 'p.mjs');
await build({ entryPoints: ['src/lib/ai-prompts.ts'], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent' });
const P = await import(pathToFileURL(outfile).href);

const file = 'docs/templates/prompts.txt';
const ROADMAP_MARK = '=== پرامپت ساخت پیش‌نویس مسیر یادگیری ===';
const roadmap = existsSync(file) && readFileSync(file, 'utf8').includes(ROADMAP_MARK) ? readFileSync(file, 'utf8').slice(readFileSync(file, 'utf8').indexOf(ROADMAP_MARK)) : '';

const brief = { topic: '(موضوع مقاله را اینجا بنویسید)', audience: '(اختیاری)', goal: '(اختیاری)', keywords: '(اختیاری)', manualIndexHint: true };
const text = [
  '=== پرامپت نوشتن مقالهٔ تازه (برای هر چت هوش مصنوعی) ===',
  '(در Studio دکمهٔ «کپی پرامپت نوشتن برای AI» همین را می‌دهد و فهرست محتوای سایت را خودکار داخلش می‌گذارد.)',
  '',
  P.buildArticlePrompt(brief),
  '',
  '=== پرامپت غنی‌سازی متنِ موجود ===',
  '(در Studio دکمهٔ «کپی پرامپت غنی‌سازی متن» همین را با متن فعلی کادر می‌دهد.)',
  '',
  P.buildEnrichPrompt({ ...brief, body: '(متن پیش‌نویس را اینجا بگذارید)' }),
  '',
  roadmap || '',
]
  .join('\n')
  .replace(/\n{4,}/g, '\n\n\n')
  .trimEnd();
mkdirSync('docs/templates', { recursive: true });
writeFileSync(file, text + '\n');
console.log(`prompts: ${file} نوشته شد (${text.length} نویسه)`);
