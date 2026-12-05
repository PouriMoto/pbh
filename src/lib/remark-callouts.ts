// پلاگین remark: بلوک‌های «:::type … :::» را به <div class="callout callout-type" role="note"> تبدیل می‌کند.
// فقط بلوک‌های سطح بالای متن (نه داخل فهرست یا نقل‌قول). خطای نحوی (بسته‌نشده، نوع ناشناخته، تودرتو) build را متوقف می‌کند،
// تا جعبهٔ خراب هرگز منتشر نشود. (قواعد Studio همین خطاها را پیش از انتشار نشان می‌دهد.)
import { CALLOUT_META, OPEN_RE, CLOSE_RE, isCalloutType, CALLOUT_TYPES } from './callouts';
import type { CalloutType } from './callouts';
import type { RemarkPlugin } from '@astrojs/markdown-remark';

type Node = { type: string; value?: string; children?: Node[]; data?: Record<string, unknown> };

const textOf = (n: Node | undefined) => (n && n.type === 'text' ? (n.value ?? '') : '');

function fail(file: string | undefined, msg: string): never {
  throw new Error(`callout${file ? ` (${file})` : ''}: ${msg}`);
}

/** اگر پاراگراف با «:::type …» شروع می‌شود، خط شروع را برمی‌دارد و {type,title} برمی‌گرداند */
function takeOpener(p: Node, file?: string): { type: CalloutType; title: string } | null {
  const first = p.children?.[0];
  const t = textOf(first);
  if (!t.startsWith(':::')) return null;
  const nl = t.indexOf('\n');
  const line = (nl === -1 ? t : t.slice(0, nl)).replace(/[ \t]+$/, '');
  if (CLOSE_RE.test(line)) return null; // پایان «:::» تنها
  const m = line.match(OPEN_RE);
  if (!m) fail(file, `خط «${line}» نحو جعبه نیست؛ مثل «:::info» بنویسید.`);
  const type = m[1].toLowerCase();
  if (!isCalloutType(type)) fail(file, `نوع «${m[1]}» شناخته‌شده نیست؛ فقط ${CALLOUT_TYPES.join('، ')}.`);
  const kids = p.children!;
  if (nl === -1) {
    // خط شروع تمام متن اولین گره است؛ بعدش یا هیچ نیست یا شکست سطر سخت (دو فاصله)
    if (kids.length > 1 && kids[1].type !== 'break') fail(file, `عنوان جعبهٔ «:::${type}» باید متن ساده باشد.`);
    kids.splice(0, kids[1]?.type === 'break' ? 2 : 1);
  } else {
    first!.value = t.slice(nl + 1);
    if (!first!.value) kids.shift();
  }
  return { type, title: (m[2] ?? '').trim() || CALLOUT_META[type].title };
}

/** اگر پاراگراف به «:::» ختم می‌شود، آن را برمی‌دارد و true می‌دهد */
function takeCloser(p: Node): boolean {
  const kids = p.children ?? [];
  const last = kids[kids.length - 1];
  const t = textOf(last);
  if (!last || last.type !== 'text') return false;
  const trimmed = t.replace(/[ \t]+$/, '');
  if (trimmed === ':::') {
    kids.pop();
    return true;
  }
  if (trimmed.endsWith('\n:::')) {
    last.value = trimmed.slice(0, -4);
    if (!last.value) kids.pop();
    return true;
  }
  return false;
}

/** هیچ خطِ «:::» نباید وسط پاراگراف بماند (یعنی خط خالی کم است یا جعبه تودرتوست) */
function scanInner(p: Node, file?: string) {
  for (const c of p.children ?? []) {
    if (c.type !== 'text') continue;
    for (const line of (c.value ?? '').split('\n')) {
      if (OPEN_RE.test(line)) fail(file, `خط «${line.trim()}» وسط متن است؛ قبل از شروع جعبه یک خط خالی بگذارید (و جعبه‌ها تودرتو نمی‌شوند).`);
      if (CLOSE_RE.test(line)) fail(file, 'خط «:::» وسط متن است؛ پایان جعبه باید آخر بلوک باشد و بعدش یک خط خالی.');
    }
  }
}

const wrap = (type: CalloutType, title: string, content: Node[]): Node => ({
  type: 'blockquote',
  data: { hName: 'div', hProperties: { className: ['callout', `callout-${type}`], role: 'note', 'aria-label': title, 'data-callout': type } },
  children: [{ type: 'paragraph', data: { hName: 'p', hProperties: { className: ['callout-title'] } }, children: [{ type: 'text', value: title }] }, ...content],
});

export const remarkCallouts: RemarkPlugin = () => {
  return (root, vfile) => {
    const tree = root as unknown as Node;
    const file = vfile as unknown as { path?: string };
    const path = file?.path ? String(file.path).split(/[\\/]/).slice(-3).join('/') : undefined;
    const kids = tree.children ?? [];
    const out: Node[] = [];
    let open: { type: CalloutType; title: string; content: Node[] } | null = null;
    for (const node of kids) {
      if (node.type === 'paragraph' && node.children) {
        if (!open) {
          const o = takeOpener(node, path);
          if (o) {
            open = { ...o, content: [] };
            // خود همین پاراگراف می‌تواند بسته هم بشود (جعبهٔ تک‌پاراگرافی)
            const closed = takeCloser(node);
            scanInner(node, path);
            if (node.children.length) open.content.push(node);
            if (closed) {
              out.push(wrap(open.type, open.title, open.content));
              open = null;
            }
            continue;
          }
          scanInner(node, path);
          if (textOf(node.children[0]).replace(/[ \t]+$/, '') === ':::' && node.children.length === 1) fail(path, 'پایان «:::» بدون جعبهٔ باز.');
        } else {
          if (takeOpener(node, path)) fail(path, `قبل از بستن «:::${open.type}» جعبهٔ تازه شروع شد. یا «:::» پایان را فراموش کرده‌اید، یا پایان جعبه بلافاصله بعد از یک فهرست یا نقل‌قول آمده (قبل از «:::» یک خط خالی بگذارید).`);
          const closed = takeCloser(node);
          scanInner(node, path);
          if (node.children.length) open.content.push(node);
          if (closed) {
            out.push(wrap(open.type, open.title, open.content));
            open = null;
          }
          continue;
        }
      }
      (open ? open.content : out).push(node);
    }
    if (open) fail(path, `جعبهٔ «:::${open.type}» بسته نشده؛ در پایانش یک خط «:::» بگذارید.`);
    tree.children = out;
  };
};
