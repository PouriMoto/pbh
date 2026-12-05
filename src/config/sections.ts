// ─────────────────────────────────────────────────────────────
// ثبت‌نام بخش‌ها (منبع واحد منو، کارت‌های صفحهٔ اصلی، فوتر و sitemap)
//
// افزودن صفحهٔ تازه:  npm run new:page -- <slug> "عنوان"
// وضعیت‌ها:
//   soon   → هنوز محتوا ندارد: فقط در `npm run dev` (پیش‌نمایش) دیده می‌شود؛ در سایت منتشرشده نه در منو/فوتر/صفحهٔ اصلی است و نه ساخته می‌شود
//   dev    → فقط در `npm run dev` (مثل راهنمای برند)؛ در سایت منتشرشده ساخته نمی‌شود
//   live   → منتشرشده. یکی از این دو:
//              • فایل src/content/pages/<slug>.mdx  (محتوای ساده، قالب آماده)
//              • فایل src/pages/<slug>.astro + custom: true  (صفحهٔ دلخواه)
//   hidden → در هیچ‌جا دیده نمی‌شود و ساخته نمی‌شود
//   auto   → خودکار: بدون مورد منتشرشده در مجموعه soon، با اولین مورد live (projects/articles/tools)
// ─────────────────────────────────────────────────────────────

import { publishedCount, type CollectionName } from '../lib/content-status';

export type SectionStatus = 'live' | 'soon' | 'dev' | 'hidden' | 'auto';

export interface Section {
  /** مسیر بدون اسلش ابتدا/انتها؛ انگلیسی و پایدار */
  slug: string;
  title: string;
  /** یک خط برای کارت‌ها */
  summary: string;
  /** توضیح متا (سئو) */
  description: string;
  /** نام آیکون Tabler */
  icon: string;
  status: SectionStatus;
  /** با status: 'auto': اگر دست‌کم یک مورد منتشرشده در این مجموعه باشد live و وگرنه soon */
  collection?: CollectionName;
  /** جای نمایش در منو: main (بالا)، more (زیر «بیشتر»)، false (هیچ) */
  nav?: 'main' | 'more' | false;
  /** slug والد برای زیرمنو */
  parent?: string;
  /** کارت در صفحهٔ اصلی */
  home?: boolean;
  /** true یعنی فایل دستی در src/pages وجود دارد */
  custom?: boolean;
  /** فقط برای soon: آنچه برنامه‌ریزی شده (نه ادعای انجام‌شده) */
  plans?: string[];
}

export const sections: Section[] = [
  // demo:start (نمونهٔ آزمایشی؛ «npm run demo:off» این بلوک را برمی‌دارد)
  {
    slug: 'demo-page',
    title: 'صفحهٔ نمونه',
    summary: 'نمونهٔ یک بخش تازه که با MDX ساخته شده.',
    description: 'صفحهٔ نمونه برای دیدن سازوکار افزودن بخش تازه: ورودی sections.ts و فایل MDX.',
    icon: 'tabler:file-text',
    status: 'live',
    nav: 'more',
    home: false,
  },
  {
    slug: 'demo-market',
    title: 'تحلیل بازار (نمونهٔ فرضی)',
    summary: 'نمایش ظاهری یک نمودار پنج‌نقطه‌ای با داده‌های ساختگی.',
    description: 'نمونهٔ ظاهری بخش تحلیل بازار با نمودار پنج‌نقطه‌ای فرضی؛ داده‌ها ساختگی‌اند و توصیهٔ سرمایه‌گذاری نیستند.',
    icon: 'tabler:chart-candle',
    status: 'live',
    nav: 'more',
    home: true,
  },
  // demo:end
  {
    slug: 'about',
    title: 'دربارهٔ من',
    summary: 'من کیستم، چه می‌کنم و به چه علاقه دارم.',
    description: 'معرفی پوریا باقرزاده: طراحی محصولات دیجیتال با رویکرد تحلیلی، علاقه‌مند به بازی‌وارسازی، یادگیری تعاملی، هوش مصنوعی و مالی.',
    icon: 'tabler:user',
    status: 'live',
    custom: true,
    nav: 'main',
  },
  {
    slug: 'about/education',
    title: 'تحصیلات',
    summary: 'مهندسی مواد در شریف و MBA مالی در امیرکبیر.',
    description: 'تحصیلات پوریا باقرزاده: کارشناسی مهندسی مواد (دانشگاه صنعتی شریف) و کارشناسی ارشد MBA گرایش مالی (دانشگاه صنعتی امیرکبیر).',
    icon: 'tabler:school',
    status: 'live',
    custom: true,
    nav: 'main',
    parent: 'about',
  },
  {
    slug: 'projects',
    title: 'پروژه‌ها',
    summary: 'بازی‌ها، شبیه‌سازی‌ها و نمونه‌های اولیه‌ای که می‌سازم.',
    description: 'بازی‌ها، شبیه‌سازی‌ها، ابزارها و نمونه‌های اولیهٔ تعاملی pbh.',
    icon: 'tabler:device-gamepad-2',
    status: 'auto',
    collection: 'projects',
    custom: true,
    nav: 'main',
    home: true,
    plans: ['بازی‌ها و شبیه‌سازی‌های تعاملی', 'نمونه‌های اولیه و آزمون‌ها', 'هر پروژه با صفحهٔ معرفی و پیوند به نسخهٔ قابل اجرا'],
  },
  {
    slug: 'articles',
    title: 'مقاله‌ها',
    summary: 'یادداشت‌هایی دربارهٔ طراحی محصول، یادگیری و تحلیل.',
    description: 'مقاله‌ها و یادداشت‌های pbh دربارهٔ طراحی محصولات دیجیتال، بازی‌وارسازی و یادگیری تعاملی.',
    icon: 'tabler:article',
    status: 'auto',
    collection: 'articles',
    custom: true,
    nav: 'main',
    home: true,
    plans: ['یادداشت‌هایی دربارهٔ طراحی محصول و تجربهٔ کاربر', 'روایت ساخت پروژه‌ها', 'بازی‌ها و ابزارهای جاسازی‌شده در متن مقاله'],
  },
  {
    slug: 'roadmaps',
    title: 'مسیرهای یادگیری',
    summary: 'نقشهٔ مرحله‌به‌مرحلهٔ حوزه‌های کاری من، با پیوند به مقاله و پروژه‌ها.',
    description: 'مسیرهای یادگیری pbh: نقشهٔ تعاملی موضوع‌ها به ترتیب پیشنهادی، با پیوند به مقاله‌ها، پروژه‌ها و منابع.',
    icon: 'tabler:route',
    status: 'auto',
    collection: 'roadmaps',
    custom: true,
    nav: 'main',
    home: true,
    plans: ['نقشهٔ تعاملی هر حوزه با ترتیب پیشنهادی موضوع‌ها', 'پیوند هر موضوع به مقاله، پروژه و منبع', 'پیگیری پیشرفت شما (فقط در مرورگر خودتان)'],
  },
  {
    slug: 'network',
    title: 'نقشهٔ ارتباط‌ها',
    summary: 'ارتباط مقاله‌ها، پروژه‌ها و موضوع‌ها با هم.',
    description: 'نقشهٔ ارتباط‌های pbh: چگونه مقاله‌ها، پروژه‌ها و موضوع‌ها به هم وصل‌اند.',
    icon: 'tabler:topology-star-3',
    status: 'auto',
    collection: 'network',
    custom: true,
    nav: 'more',
    plans: ['این نقشه وقتی ساخته می‌شود که دست‌کم ۱۲ گرهٔ واقعی (مقاله، پروژه، موضوع) وجود داشته باشد', 'تا آن موقع چیزی در آن نمایش داده نمی‌شود'],
  },
  {
    slug: 'tools',
    title: 'ابزارها',
    summary: 'ابزارهای کوچک و کاربردی برای کار و یادگیری.',
    description: 'ابزارهای کوچک و تعاملی pbh برای کار و یادگیری.',
    icon: 'tabler:tools',
    status: 'auto',
    collection: 'tools',
    custom: true,
    nav: 'more',
    home: true,
    plans: ['ابزارهای سبک که در مرورگر اجرا می‌شوند', 'هر ابزار با راهنمای کوتاه استفاده'],
  },
  {
    slug: 'ai-library',
    title: 'کتابخانهٔ هوش مصنوعی',
    summary: 'پرامپت‌ها و مهارت‌های آمادهٔ کپی و معرفی مدل‌ها با پیوند به منبع اصلی.',
    description: 'کتابخانهٔ pbh: مهارت‌ها و پرامپت‌های آماده و پیوند به مدل‌های یادگیری ماشین و زبانی.',
    icon: 'tabler:brain',
    status: 'auto',
    collection: 'ai-library',
    custom: true,
    nav: 'more',
    home: true,
    plans: [
      'مهارت‌ها و پرامپت‌های آماده با دکمهٔ کپی',
      'معرفی مدل‌ها همراه پیوند به منبع اصلی (مثل Hugging Face)؛ خود مدل‌ها در این سایت نگهداری نمی‌شوند',
    ],
  },
  {
    slug: 'market-analysis',
    title: 'تحلیل بازار',
    summary: 'مسیر آینده: ابزارها و یادداشت‌های تحلیل بازار.',
    description: 'مسیر آیندهٔ pbh: ابزارها و یادداشت‌های تحلیل بازار. هنوز شروع نشده است.',
    icon: 'tabler:chart-candle',
    status: 'soon',
    nav: 'more',
    home: true,
    plans: ['این بخش هنوز شروع نشده و فقط یک مسیر آینده است', 'ابزارها و یادداشت‌های تحلیل بازار پس از ساخت اینجا معرفی می‌شوند'],
  },
  {
    slug: 'finance',
    title: 'مالی',
    summary: 'شبیه‌سازی‌ها و محتوای آموزشی مالی.',
    description: 'شبیه‌سازی‌ها و محتوای آموزشی مالی pbh.',
    icon: 'tabler:coin',
    status: 'soon',
    nav: 'more',
    home: true,
    plans: ['شبیه‌سازی‌های آموزشی مالی', 'یادداشت‌هایی دربارهٔ مالی کاربردی'],
  },
  {
    slug: 'contact',
    title: 'تماس',
    summary: 'راه‌های ارتباط با من.',
    description: 'راه‌های ارتباط با پوریا باقرزاده: ایمیل، تلگرام و اینستاگرام.',
    icon: 'tabler:mail',
    status: 'live',
    custom: true,
    nav: false,
  },
  {
    slug: 'brand',
    title: 'راهنمای برند',
    summary: 'رنگ‌ها، فونت‌ها و پرامپت استایل برای ساخت پروژه‌های هم‌خانواده.',
    description: 'راهنمای هویت بصری pbh: توکن‌های رنگ، فونت‌ها، لوگو و پرامپت استایل برای هوش مصنوعی.',
    icon: 'tabler:palette',
    status: 'dev',
    custom: true,
    nav: false,
  },
];

/** وضعیت واقعی بخش (auto از روی محتوای موجود حل می‌شود) */
export const statusOf = (s: Section): Exclude<SectionStatus, 'auto'> =>
  s.status === 'auto' ? (s.collection && publishedCount(s.collection) > 0 ? 'live' : 'soon') : s.status;

export const bySlug = (slug: string) => sections.find((s) => s.slug === slug);
export const withUrl = (s: Section) => `/${s.slug}/`;

/** `npm run dev`؟ (در astro.config.ts و Node خالص import.meta.env نیست → false) */
const IS_DEV = (() => {
  try {
    return (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV === true;
  } catch {
    return false;
  }
})();

/**
 * آیا بخش باید دیده شود؟ live همیشه؛ soon و dev فقط در `npm run dev`.
 * منو، فوتر، کارت‌های خانه و ساخت صفحه‌ها همه از همین تابع می‌گذرند.
 */
export const shown = (s: Section) => {
  const st = statusOf(s);
  return st === 'live' || (IS_DEV && (st === 'soon' || st === 'dev'));
};
export const visible = () => sections.filter(shown);

/** مسیرهایی که در سایت منتشرشده نباید وجود داشته باشند (soon و dev) */
export const prodHiddenPaths = () => sections.filter((s) => ['soon', 'dev'].includes(statusOf(s))).map(withUrl);
