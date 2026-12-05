// یادگیری لحن بدون fine-tuning: پروفایل قابل‌ویرایش + آمار قطعی + جفت‌های «پیش‌نویس Agent ← نسخهٔ نهایی» + diff برای تأیید
import { faDigits } from '~/lib/ai-prompts';
import type { DistillPair } from '~/lib/ai-prompts';
import type { Issue } from './types';
import { normFa, paragraphs, plain, sentences, words } from './text';

export const DEFAULT_VOICE = 'لحن: فارسی روان و صمیمی ولی حرفه‌ای؛ جمله‌های کوتاه تا متوسط؛ بدون اغراق و بدون کلیشه.';
export const MIN_SAMPLES_FOR_STATS = 3;

export interface ToneStats {
  samples: number;
  sentenceWords: number;
  paragraphWords: number;
  formalRatio?: number;
}
export interface Profile {
  stats?: ToneStats;
  /** بدنهٔ Markdown (بدون front matter) */
  text: string;
  phrases: string[];
  banned: string[];
  /** آیا چیزی یاد گرفته شده (حداقل یک مورد فهرست)؟ */
  learned: boolean;
}

const FORMAL = /(می‌باشد|می‌باشند|گردید|گردد|نمود(?:ه|ند)?|لذا|مذکور|بدین|اینجانب|مقتضی)/g;
const COLLOQ = /(می‌شه|نمی‌شه|می‌خوام|هستش|می‌کنیم؟|می‌ده|نمی‌ده|بگیم|کنین|بیاین|می‌تونه|می‌تونی|می‌دونی)/g;
const r1 = (n: number) => Math.round(n * 10) / 10;

export function formalRatio(text: string): number | undefined {
  const f = (text.match(FORMAL) ?? []).length;
  const c = (text.match(COLLOQ) ?? []).length;
  return f + c >= 3 ? r1(f / (f + c)) : undefined;
}

/** آمار میانگین چند مقاله (فقط نوشتهٔ خود صاحب سایت را بدهید) */
export function toneStats(bodies: string[]): ToneStats | null {
  const sents = bodies.flatMap(sentences);
  const paras = bodies.flatMap(paragraphs);
  if (!sents.length || !paras.length) return null;
  const avg = (a: string[]) => a.reduce((s, x) => s + words(x), 0) / a.length;
  return { samples: bodies.length, sentenceWords: r1(avg(sents)), paragraphWords: r1(avg(paras)), formalRatio: formalRatio(bodies.map(plain).join('\n')) };
}

function section(body: string, key: string): string[] {
  const parts = body.split(/^## /m).slice(1);
  const p = parts.find((x) => x.split('\n')[0].includes(key));
  return (p ?? '')
    .split('\n')
    .slice(1)
    .map((l) => l.match(/^\s*[-*]\s+(.+)$/)?.[1].trim())
    .filter((x): x is string => !!x);
}

export function parseProfile(md: string): Profile {
  const t = md.replace(/\r\n/g, '\n');
  const m = t.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const fm = m?.[1] ?? '';
  const text = (m ? m[2] : t).trim();
  const num = (k: string) => {
    const v = fm.match(new RegExp(`^${k}:\\s*([0-9.]+)\\s*$`, 'm'))?.[1];
    return v == null ? undefined : Number(v);
  };
  const sw = num('sentenceWords');
  const pw = num('paragraphWords');
  const stats = sw && pw ? { samples: num('samples') ?? 0, sentenceWords: sw, paragraphWords: pw, formalRatio: num('formalRatio') } : undefined;
  const phrases = section(text, 'واژه');
  const banned = section(text, 'ممنوعه');
  const learned = /^\s*[-*]\s+\S/m.test(text);
  return { stats, text, phrases, banned, learned };
}

/** بلوک لحن برای پرامپت: اگر پروفایل چیزی یاد گرفته باشد همان، وگرنه لحن پیش‌فرض */
export function voiceFromProfile(p: Profile): string {
  if (!p.learned) return DEFAULT_VOICE;
  const s = p.stats ? `\nمیانگین طول جمله حدود ${faDigits(p.stats.sentenceWords)} واژه و میانگین بند حدود ${faDigits(p.stats.paragraphWords)} واژه است؛ نزدیک همین‌ها بنویس.` : '';
  return `لحن (پروفایل نویسنده؛ همین را رعایت کن):\n${p.text.slice(0, 1800)}${s}`;
}

/** بررسی لحن قطعی و بدون مدل. همه هشدارند (level: warn) و انتشار را نمی‌بندند. */
export function checkTone(body: string, p: Profile | null): Issue[] {
  const out: Issue[] = [];
  const warn = (id: string, msg: string) => out.push({ level: 'warn', id, msg });
  const st = p?.stats;
  if (st && st.samples >= MIN_SAMPLES_FOR_STATS) {
    const now = toneStats([body]);
    if (now) {
      const rs = now.sentenceWords / st.sentenceWords;
      if (rs > 1.4 || rs < 0.6) warn('tone-sentence', `میانگین طول جمله ${faDigits(now.sentenceWords)} واژه است؛ در نوشته‌های شما حدود ${faDigits(st.sentenceWords)}.`);
      const rp = now.paragraphWords / st.paragraphWords;
      if (rp > 1.5 || rp < 0.5) warn('tone-paragraph', `میانگین طول بند ${faDigits(now.paragraphWords)} واژه است؛ در نوشته‌های شما حدود ${faDigits(st.paragraphWords)}.`);
      if (st.formalRatio != null && now.formalRatio != null && Math.abs(st.formalRatio - now.formalRatio) > 0.4) warn('tone-formal', 'نسبت لحن رسمی به محاوره‌ای با نوشته‌های شما فاصله دارد.');
    }
  }
  // عبارت سه‌واژه‌ای که ≥ ۳ بار تکرار شده
  const ws = normFa(plain(body)).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const cnt = new Map<string, number>();
  for (let i = 0; i + 2 < ws.length; i++) {
    const g = ws.slice(i, i + 3).join(' ');
    cnt.set(g, (cnt.get(g) ?? 0) + 1);
  }
  const rep = [...cnt.entries()].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1])[0];
  if (rep) warn('tone-repeat', `عبارت «${rep[0]}» ${faDigits(rep[1])} بار تکرار شده است.`);
  const nb = normFa(body);
  const hit = (p?.banned ?? []).filter((w) => w && nb.includes(normFa(w)));
  if (hit.length) warn('tone-banned', `واژه‌های ممنوعهٔ پروفایل در متن هست: ${hit.slice(0, 4).join('، ')}`);
  return out;
}

// ───────── diff ─────────
export interface DiffLine {
  t: 'same' | 'add' | 'del';
  s: string;
}
/** diff خط‌به‌خط (LCS). برای فایل‌های کوچک پروفایل. */
export function lineDiff(a: string, b: string): DiffLine[] {
  const x = a.replace(/\r\n/g, '\n').split('\n');
  const y = b.replace(/\r\n/g, '\n').split('\n');
  const n = x.length;
  const m = y.length;
  if (n * m > 160_000) return [...x.map((s) => ({ t: 'del' as const, s })), ...y.map((s) => ({ t: 'add' as const, s }))];
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) out.push({ t: 'same', s: x[i++] }), j++;
    else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ t: 'del', s: x[i++] });
    else out.push({ t: 'add', s: y[j++] });
  }
  while (i < n) out.push({ t: 'del', s: x[i++] });
  while (j < m) out.push({ t: 'add', s: y[j++] });
  return out;
}
export const hasChanges = (d: DiffLine[]) => d.some((l) => l.t !== 'same');

// ───────── جفت «پیش‌نویس Agent ← نسخهٔ نهایی» ─────────
export interface PairFile extends DistillPair {
  date: string;
}
const cap = (a: string[]) => a.slice(0, 30).map((s) => s.slice(0, 300));

/** جمله‌هایی که او حذف یا عوض کرد و جمله‌هایی که جایش نوشت (مقایسهٔ نرمال‌شده) */
export function pairFromBodies(slug: string, agentBody: string, finalBody: string, date: string): PairFile | null {
  const a = sentences(agentBody);
  const f = sentences(finalBody);
  const fa = new Set(f.map((s) => normFa(s)));
  const aa = new Set(a.map((s) => normFa(s)));
  const removed = a.filter((s) => !fa.has(normFa(s)));
  const added = f.filter((s) => !aa.has(normFa(s)));
  if (!removed.length && !added.length) return null;
  return { slug, date, removed: cap(removed), added: cap(added) };
}

export const pairPath = (slug: string) => `src/content/voice/pairs/${slug}.json`;
export function parsePair(text: string): PairFile | null {
  try {
    const o = JSON.parse(text);
    if (typeof o?.slug === 'string' && Array.isArray(o.removed) && Array.isArray(o.added)) return { slug: o.slug, date: String(o.date ?? ''), removed: o.removed.map(String), added: o.added.map(String) };
  } catch {}
  return null;
}

/** پروفایل نهایی: بدنهٔ پیشنهادی مدل + front matter با عددهایی که برنامه خودش حساب کرده (مدل نمی‌تواند عدد بدهد) */
export function composeProfile(modelBody: string, stats: ToneStats | null, date: string): string {
  const body = modelBody.replace(/^---\n[\s\S]*?\n---\n?/, '').trim();
  const fm = ['---', `samples: ${stats?.samples ?? 0}`, ...(stats ? [`sentenceWords: ${stats.sentenceWords}`, `paragraphWords: ${stats.paragraphWords}`, ...(stats.formalRatio != null ? [`formalRatio: ${stats.formalRatio}`] : [])] : []), `updated: ${date}`, '---', ''].join('\n');
  return `${fm}\n${body}\n`;
}
