// جعبه‌های راهنما در مقاله (callout): خلاصه، نکته، هشدار، کد.
// نحو (در Markdown و در هر چت AI یکسان):
//
//   :::summary
//   خلاصهٔ دو سه جمله‌ای مقاله
//   :::
//
//   :::info عنوان دلخواه
//   متن
//   :::
//
// منطق مشترک بین: پلاگین remark سایت، پیش‌نمایش Studio، قواعد Studio، llms-full و استخراج خلاصه.
// (فقط TypeScript خالص: هم در مرورگر و هم در Node اجرا می‌شود.)

export const CALLOUT_TYPES = ['summary', 'info', 'warning', 'code'] as const;
export type CalloutType = (typeof CALLOUT_TYPES)[number];

export const CALLOUT_META: Record<CalloutType, { title: string; hint: string }> = {
  summary: { title: 'خلاصه', hint: 'خلاصهٔ متن برای خوانندهٔ کم‌حوصله و فهم موتور جست‌وجو' },
  info: { title: 'نکته', hint: 'نکته یا توضیح تکمیلی' },
  warning: { title: 'هشدار', hint: 'خطا یا اشتباه رایج' },
  code: { title: 'کد', hint: 'نمونه کد یا دستور' },
};

export const isCalloutType = (s: string): s is CalloutType => (CALLOUT_TYPES as readonly string[]).includes(s);

/** :::type یا :::type عنوان — ابتدای خط، بدون تورفتگی */
export const OPEN_RE = /^:::[ \t]*([A-Za-z][A-Za-z-]*)(?:[ \t]+(.*?))?[ \t]*$/;
export const CLOSE_RE = /^:::[ \t]*$/;

export interface CalloutIssue {
  /** شمارهٔ خط (از ۱) */
  line: number;
  msg: string;
}
export type Segment = { kind: 'md'; text: string } | { kind: 'callout'; type: CalloutType; title: string; body: string; line: number };

const FENCE_RE = /^ {0,3}(```+|~~~+)/;

/** متن را به بخش‌های Markdown و callout می‌شکند (محافظت از fenceهای کد) و خطاهای نحوی را برمی‌گرداند. */
export function splitCallouts(md: string): { segments: Segment[]; issues: CalloutIssue[] } {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const segments: Segment[] = [];
  const issues: CalloutIssue[] = [];
  let buf: string[] = [];
  let fence: string | null = null;
  let open: { type: CalloutType; title: string; line: number; body: string[] } | null = null;
  let afterClose = false; // خط بلافاصله بعد از «:::» پایان
  const LISTISH = /^\s*([-*+]|\d+[.)])\s|^\s*>|^ {4}|^\t/;
  const flush = () => {
    if (buf.length) segments.push({ kind: 'md', text: buf.join('\n') });
    buf = [];
  };
  lines.forEach((raw, idx) => {
    const n = idx + 1;
    if (afterClose && raw.trim() !== '') issues.push({ line: n, msg: 'بعد از «:::» پایان یک خط خالی بگذارید.' });
    afterClose = false;
    const fm = raw.match(FENCE_RE);
    if (fm) {
      if (!fence) fence = fm[1][0].repeat(3);
      else if (raw.trim().startsWith(fence)) fence = null;
    }
    if (!fence && !fm) {
      const o = raw.match(OPEN_RE);
      if (o) {
        const type = o[1].toLowerCase();
        if (open) {
          issues.push({ line: n, msg: `قبل از بستن «:::${open.type}» (خط ${open.line}) جعبهٔ تازه شروع شد؛ جعبه‌ها تودرتو نمی‌شوند و پایان «:::» لازم است.` });
          return;
        }
        if (!isCalloutType(type)) {
          issues.push({ line: n, msg: `نوع «${o[1]}» شناخته‌شده نیست؛ فقط ${CALLOUT_TYPES.join('، ')}.` });
          return;
        }
        if (!open && buf.length && buf[buf.length - 1].trim() !== '') issues.push({ line: n, msg: `قبل از «:::${type}» یک خط خالی بگذارید.` });
        flush();
        open = { type, title: (o[2] ?? '').trim() || CALLOUT_META[type].title, line: n, body: [] };
        return;
      }
      if (CLOSE_RE.test(raw)) {
        if (!open) {
          issues.push({ line: n, msg: 'پایان «:::» بدون جعبهٔ باز.' });
          return;
        }
        const prev = open.body[open.body.length - 1] ?? '';
        if (LISTISH.test(prev)) issues.push({ line: n, msg: 'قبل از «:::» پایان، اگر آخرین چیز فهرست/نقل‌قول/تورفته است یک خط خالی بگذارید.' });
        segments.push({ kind: 'callout', type: open.type, title: open.title, body: open.body.join('\n').replace(/^\n+|\n+$/g, ''), line: open.line });
        open = null;
        afterClose = true;
        return;
      }
    }
    (open ? open.body : buf).push(raw);
  });
  if (open) issues.push({ line: (open as { line: number }).line, msg: `جعبهٔ «:::${(open as { type: string }).type}» بسته نشده؛ در پایانش یک خط «:::» بگذارید.` });
  flush();
  return { segments, issues };
}

export const stripInline = (s: string) =>
  s
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_~>#]/g, '')
    .replace(/^[ \t]*[-+]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();

/** متن ساده و فشردهٔ اولین جعبهٔ «خلاصه» (برای abstract در JSON-LD و llms) یا null */
export function extractSummary(md: string): string | null {
  const s = splitCallouts(md).segments.find((x) => x.kind === 'callout' && x.type === 'summary');
  if (!s || s.kind !== 'callout') return null;
  const t = stripInline(s.body);
  return t || null;
}

export function countCallouts(md: string): Record<CalloutType, number> {
  const c = { summary: 0, info: 0, warning: 0, code: 0 } as Record<CalloutType, number>;
  for (const s of splitCallouts(md).segments) if (s.kind === 'callout') c[s.type]++;
  return c;
}

/** آیا اولین بلوک محتوایی متن (قبل از اولین تیتر ##) جعبهٔ خلاصه است؟ */
export function summaryIsFirst(md: string): boolean {
  const { segments } = splitCallouts(md);
  for (const s of segments) {
    if (s.kind === 'callout') return s.type === 'summary';
    const t = s.text.trim();
    if (!t) continue;
    return false;
  }
  return false;
}

/** متن مقاله بدون نشانه‌های callout: عنوان جعبه پررنگ، محتوا به‌صورت نقل‌قول (برای llms-full و خروجی‌های متنی) */
export function calloutsToPlain(md: string): string {
  return splitCallouts(md)
    .segments.map((s) => {
      if (s.kind === 'md') return s.text;
      const quoted = s.body
        .split('\n')
        .map((l) => (l.trim() ? `> ${l}` : '>'))
        .join('\n');
      return `> **${s.title}**\n>\n${quoted}`;
    })
    .join('\n');
}
