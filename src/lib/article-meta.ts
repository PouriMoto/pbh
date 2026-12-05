// استخراج ساختار معنادار از متن Markdown مقاله برای JSON-LD و AEO (خالص، بدون وابستگی)
import { splitCallouts, stripInline } from './callouts';

export interface FaqPair {
  q: string;
  a: string;
}

const FAQ_HEADING = /^##[ \t]+(پرسش|سؤال|سوال)[‌\s]*(ها|های|ات|)[‌\s]*(متداول|پرتکرار|رایج|مهم)/;

/**
 * پرسش‌وپاسخ‌های مقاله: زیر تیتر «## پرسش‌های متداول» هر «### پرسش؟» با متن بعدش تا تیتر ### بعدی.
 * فقط وقتی دست‌کم دو جفت باشد برمی‌گردد؛ هرگز چیزی ساخته نمی‌شود که در متن نباشد.
 */
export function extractFaq(md: string): FaqPair[] | null {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  let fence = false;
  let inFaq = false;
  const pairs: FaqPair[] = [];
  let q: string | null = null;
  let buf: string[] = [];
  const close = () => {
    if (q) {
      const a = stripInline(splitCallouts(buf.join('\n')).segments.map((s) => (s.kind === 'md' ? s.text : s.body)).join('\n'));
      if (a) pairs.push({ q, a: a.length > 1500 ? `${a.slice(0, 1497)}…` : a });
    }
    q = null;
    buf = [];
  };
  for (const line of lines) {
    if (/^ {0,3}(```|~~~)/.test(line)) fence = !fence;
    if (!fence && /^##[ \t]+\S/.test(line) && !/^###/.test(line)) {
      if (inFaq) close();
      inFaq = FAQ_HEADING.test(line);
      continue;
    }
    if (!inFaq) continue;
    if (!fence && /^###[ \t]+\S/.test(line)) {
      close();
      q = line.replace(/^###[ \t]+/, '').replace(/[ \t]+#*$/, '').trim();
      continue;
    }
    if (q) buf.push(line);
  }
  if (inFaq) close();
  return pairs.length >= 2 ? pairs : null;
}

/** شمار واژه‌های متن بدون نشانه‌گذاری (برای wordCount در JSON-LD) */
export const plainWordCount = (md: string): number =>
  stripInline(md.replace(/^:::.*$/gm, ' ')).split(/\s+/).filter(Boolean).length;
