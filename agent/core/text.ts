// ابزارهای متن فارسی (خالص؛ بدون DOM و Node)
const FA = '۰۱۲۳۴۵۶۷۸۹';
const AR = '٠١٢٣٤٥٦٧٨٩';

/** یکدست‌سازی برای جست‌وجو: ک/ی فارسی، حذف اعراب و کشیده، ارقام لاتین، نیم‌فاصله ← فاصله */
export function normFa(s: string): string {
  return s
    .replace(/[كﻙﻛ]/g, 'ک')
    .replace(/[يىﻯﻱ]/g, 'ی')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[۰-۹]/g, (d) => String(FA.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR.indexOf(d)))
    .replace(/\u200c/g, ' ')
    .toLowerCase();
}

const STOP = new Set(
  'و در به از که این را با برای است های ها یک آن یا تا هم هر بر اگر بود شد می کرد کنید کنیم باید نیز خود همه چه چرا چون ولی اما مثل مورد بسیار بیشتر وقتی همان یعنی هستند دارد دارند داشته بعد قبل نه بی پس روی زیر بین the a of and to in is'.split(/\s+/)
);

/** واژه‌ها برای BM25؛ پسوندهای جمع ساده حذف می‌شوند */
export function tokens(s: string): string[] {
  const out: string[] = [];
  for (const raw of normFa(s).split(/[^\p{L}\p{N}]+/u)) {
    if (!raw || STOP.has(raw)) continue;
    let t = raw;
    if (t.length > 4) t = t.replace(/(ها|ان|ات)$/, '');
    if (t.length >= 2 && !STOP.has(t)) out.push(t);
  }
  return out;
}

/** متن ساده: بدون بلوک کد، نشانه‌های جعبه، تیتر، تصویر و نحو لینک */
export function plain(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^:::.*$/gm, ' ')
    .replace(/^#{1,6}\s.*$/gm, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/[*_>~]/g, '')
    .replace(/[ \t]+/g, ' ');
}

export const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

export function sentences(md: string): string[] {
  return plain(md)
    .split(/(?<=[.!؟?؛])\s+|\n+/)
    .map((s) => s.replace(/^\s*(?:[-+]|\d+[.)])\s+/, '').trim())
    .filter((s) => words(s) >= 3);
}

/** بندها: بلوک‌های متنی (بدون تیتر، فهرست و جعبه) */
export function paragraphs(md: string): string[] {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p && !/^(#{1,6}\s|:::|[-*+]\s|\d+[.)]\s)/.test(p))
    .map((p) => plain(p).trim())
    .filter((p) => words(p) >= 5);
}

export const fixLetters = (s: string) => s.replace(/ك/g, 'ک').replace(/ي/g, 'ی');
export const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
