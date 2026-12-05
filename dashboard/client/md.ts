// پیش‌نمایش Markdown امن: HTML خام escape می‌شود و خروجی با فهرست مجاز پاک‌سازی می‌شود.
import { Marked } from 'marked';
import { splitCallouts, type CalloutType } from '~/lib/callouts';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const marked = new Marked({ gfm: true, async: false });
marked.use({
  renderer: {
    html(token: { text?: string; raw?: string }) {
      return esc(token.text ?? token.raw ?? '');
    },
  },
});

const ALLOWED_TAGS = new Set(['DIV', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'A', 'STRONG', 'EM', 'DEL', 'CODE', 'PRE', 'BLOCKQUOTE', 'HR', 'BR', 'IMG', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD']);
const ALLOWED_ATTRS: Record<string, string[]> = { DIV: ['role', 'aria-label', 'data-callout'], A: ['href', 'title'], IMG: ['src', 'alt', 'title'], TH: ['align'], TD: ['align'] };
const safeUrl = (u: string) => /^(https?:|mailto:|\/|#|\.\.?\/)/i.test(u) || !/^[a-z][a-z0-9+.-]*:/i.test(u);

function clean(node: Node, out: Node, doc: Document, urlMap: Map<string, string>) {
  node.childNodes.forEach((n) => {
    if (n.nodeType === Node.TEXT_NODE) {
      out.appendChild(doc.createTextNode(n.textContent ?? ''));
    } else if (n.nodeType === Node.ELEMENT_NODE) {
      const el = n as Element;
      if (!ALLOWED_TAGS.has(el.tagName)) {
        // تگ غیرمجاز: فقط متنش می‌ماند
        out.appendChild(doc.createTextNode(el.textContent ?? ''));
        return;
      }
      // کلاس فقط برای جعبه‌های راهنما و عنوانشان، از فهرست بسته
      const c = doc.createElement(el.tagName);
      const cls = el.getAttribute('class') ?? '';
      if (el.tagName === 'DIV' && /^callout callout-(summary|info|warning|code)$/.test(cls)) c.setAttribute('class', cls);
      else if (el.tagName === 'DIV') {
        out.appendChild(doc.createTextNode(el.textContent ?? ''));
        return;
      }
      if (el.tagName === 'P' && cls === 'callout-title') c.setAttribute('class', cls);
      for (const a of ALLOWED_ATTRS[el.tagName] ?? []) {
        const v = el.getAttribute(a);
        if (v == null) continue;
        if ((a === 'href' || a === 'src') && !safeUrl(v.trim())) continue;
        c.setAttribute(a, a === 'src' && urlMap.has(v) ? urlMap.get(v)! : v);
      }
      if (el.tagName === 'A' && /^https?:/i.test(c.getAttribute('href') ?? '')) c.setAttribute('rel', 'noopener noreferrer');
      if (el.tagName === 'IMG') c.setAttribute('loading', 'lazy');
      clean(el, c, doc, urlMap);
      out.appendChild(c);
    }
  });
}

/** Markdown → HTML امن. urlMap: مسیر عمومی تصویر → blob: برای پیش‌نمایش تصویرهای بارگذاری‌نشده */
export function renderMd(src: string, urlMap = new Map<string, string>()): string {
  // بخش‌های callout جدا رندر می‌شوند (همان ساختار HTML پلاگین سایت) و بقیه با marked
  const html = splitCallouts(src)
    .segments.map((s) => {
      if (s.kind === 'md') return marked.parse(s.text) as string;
      const t = s.type as CalloutType;
      const title = esc(s.title);
      return `<div class="callout callout-${t}" role="note" aria-label="${title}" data-callout="${t}"><p class="callout-title">${title}</p>${marked.parse(s.body) as string}</div>`;
    })
    .join('\n');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const wrap = document.createElement('div');
  clean(doc.body, wrap, document, urlMap);
  return wrap.innerHTML;
}
