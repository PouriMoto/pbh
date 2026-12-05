// مدل جعلی OpenAI-سازگار برای تست Agent (بدون هیچ سرویس واقعی)
import { createServer } from 'node:http';

const S = [
  'بازی‌وارسازی یعنی استفاده از عناصر بازی مثل هدف، بازخورد و پیشرفت در موقعیت‌هایی که بازی نیستند.',
  'هر مرحله باید یک هدف روشن داشته باشد تا یادگیرنده بداند به کجا می‌رود.',
  'بازخورد سریع کمک می‌کند خطا در همان لحظه دیده و اصلاح شود.',
  'امتیاز تنها وقتی کار می‌کند که به رفتار درست وصل شده باشد، نه به هر کلیک.',
  'دشواری باید کم‌کم بالا برود تا نه خسته‌کننده باشد و نه ناامیدکننده.',
  'یک نمونهٔ ساده، فهرست کارهای روزانه با نوار پیشرفت و پاداش کوچک در پایان هر روز است.',
  'اگر پاداش از معنا جدا شود، انگیزهٔ درونی کم می‌شود و تجربه سطحی می‌ماند.',
  'برای سنجش اثر، پیش از شروع یک معیار ساده مثل تعداد تمرین‌های انجام‌شده انتخاب کنید.',
  'تجربهٔ کاربر را با چند نفر واقعی امتحان کنید و تغییرها را کوچک و پیوسته نگه دارید.',
  'روایت کوتاه و همدلانه به مرحله‌ها معنا می‌دهد و ادامه دادن را ساده‌تر می‌کند.',
  'هر عنصر تازه را فقط وقتی اضافه کنید که مسئلهٔ مشخصی را حل کند.',
  'ثبت نتیجه‌ها کمک می‌کند بدانید کدام بخش واقعاً مؤثر بوده است.',
];
export const para = (seed, n = 6) => Array.from({ length: n }, (_, i) => S[(seed * 5 + i) % S.length]).join(' ');
const SUMMARY = 'این مقاله توضیح می‌دهد بازی‌وارسازی چیست، کدام عنصرها در یادگیری اثر دارند و چطور می‌شود با یک آزمایش کوچک و قابل سنجش شروع کرد.';

export const PLAN = {
  title: 'بازی‌وارسازی در یادگیری: راهنمای عملی',
  description: 'بازی‌وارسازی در یادگیری یعنی چه، کدام عنصرها مؤثرند و چطور بدون پیچیدگی اضافه آن را در یک دورهٔ آموزشی امتحان کنیم.',
  tags: ['بازی‌وارسازی', 'یادگیری'],
  sections: [
    { heading: 'بازی‌وارسازی چیست؟', points: ['تعریف ساده'] },
    { heading: 'کدام عنصرها مؤثرند؟', points: ['هدف و بازخورد'] },
    { heading: 'چطور شروع کنیم؟', points: ['آزمایش کوچک'] },
  ],
  faq: ['بازی‌وارسازی برای همهٔ دوره‌ها مناسب است؟', 'چطور اثرش را بسنجیم؟'],
};

const longBody = (paths = []) => `:::summary\n${SUMMARY}\n:::\n\n## بازی‌وارسازی چیست؟\n\n${para(1)}\n\n## کدام عنصرها مؤثرند؟\n\n${para(2)}\n\n## چطور شروع کنیم؟\n\n${para(3)}${paths.length ? ' ' + paths.slice(0, 3).map((p, i) => `[مورد ${i + 1}](${p})`).join(' و ') + ' را هم ببینید.' : ''}\n\n## پرسش‌های متداول\n\n### برای همه مناسب است؟\nنه؛ بسته به هدف دوره فرق می‌کند.\n\n### اثرش را چطور بسنجیم؟\nبا یک معیار ساده پیش از شروع.`;

/**
 * پاسخ مدل جعلی بر پایهٔ نوع پرامپت. opts:
 *   mode: 'ok' | 'badPlan' | 'short' (بخش‌های کوتاه؛ ترمیم درست می‌شود) | 'alwaysShort' (ترمیم هم کوتاه)
 *   badLink: در هر بخش یک پیوند داخلی ساختگی هم بگذار
 */
export function fakeReply(messages, opts = {}) {
  const prompt = messages[messages.length - 1].content;
  const mode = opts.mode ?? 'ok';
  const link = prompt.match(/دقیقاً یک بار[^\n]*\]\((\/[^)\s]+)\)/)?.[1];
  if (prompt.includes('فقط یک شیء JSON معتبر')) return mode === 'badPlan' ? 'متأسفم، نمی‌توانم.' : '```json\n' + JSON.stringify(PLAN) + '\n```';
  if (prompt.startsWith('بخش ')) {
    const heading = prompt.match(/^تیتر: ## (.*)$/m)?.[1] ?? 'بخش';
    const k = Number(prompt.match(/^بخش ([۰-۹]+)/)?.[1].replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)) ?? 1);
    const body = mode === 'short' || mode === 'alwaysShort' ? 'متن کوتاه.' : para(k);
    return `## ${heading}\n\n${body}${link ? ` برای ادامه [نمونهٔ مرتبط](${link}) را ببینید.` : ''}${opts.badLink ? ' همچنین [بد](/articles/not-real/) را ببینید.' : ''}`;
  }
  if (prompt.includes('خلاصه‌ای ۳۰ تا ۶۰ واژه‌ای')) return SUMMARY;
  if (prompt.includes('بخش پرسش‌های متداول بنویس')) return '## پرسش‌های متداول\n\n### برای همه مناسب است؟\nنه؛ بسته به هدف دوره فرق می‌کند.\n\n### اثرش را چطور بسنجیم؟\nبا یک معیار ساده پیش از شروع.';
  if (prompt.startsWith('فایل مقالهٔ زیر چند ایراد قطعی')) {
    if (mode === 'alwaysShort') return '---\ntitle: "بازی‌وارسازی در یادگیری: راهنمای عملی"\ndescription: "' + PLAN.description + '"\ntags: ["یادگیری"]\n---\n\nباز هم کوتاه.';
    const paths = [...prompt.matchAll(/^- (\/[a-z0-9\/-]+) — /gm)].map((m) => m[1]);
    return `---\ntitle: "${PLAN.title}"\ndescription: "${PLAN.description}"\ntags: ["بازی‌وارسازی", "یادگیری"]\n---\n\n${longBody(paths)}`;
  }
  if (prompt.startsWith('تو ویراستار مقاله')) return `---\ntitle: "${PLAN.title}"\ndescription: "${PLAN.description}"\ntags: ["بازی‌وارسازی"]\n---\n\n${longBody()}`;
  if (prompt.startsWith('پروفایل لحن نویسندهٔ این سایت')) return '---\nsentenceWords: 999\n---\n## واژه‌ها و عبارت‌های معمول\n- ساده و مستقیم\n- مثال ملموس\n\n## ساختار جمله و بند\n- جمله‌های کوتاه\n\n## شروع و پایان مقاله\n- با مسئله شروع می‌شود\n\n## ممنوعه‌ها\n- بدیهی است\n';
  return 'پاسخ نمونه';
}

/** سرور HTTP محلی با CORS؛ requests همهٔ درخواست‌های دریافتی را نگه می‌دارد */
export async function fakeLlmServer(opts = {}) {
  const state = { opts, requests: [], status: 200 };
  const server = createServer((req, res) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'POST, OPTIONS' };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors);
      return res.end();
    }
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body = {};
      try {
        body = JSON.parse(raw);
      } catch {}
      state.requests.push({ url: req.url, auth: req.headers.authorization ?? '', body });
      if (state.status !== 200) {
        res.writeHead(state.status, { ...cors, 'content-type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: `bad key ${req.headers.authorization ?? ''}` } }));
      }
      const content = fakeReply(body.messages ?? [{ content: '' }], state.opts);
      res.writeHead(200, { ...cors, 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { state, url: `http://127.0.0.1:${server.address().port}/v1`, close: () => new Promise((r) => server.close(r)) };
}
