import { getPermalink } from '../lib/permalinks';
import { sections, withUrl, statusOf, shown, type Section } from './sections';
import { person } from './site';

// فقط بخش‌های shown: در سایت منتشرشده یعنی فقط live (بخش‌های خالی هیچ‌جا نیستند).
const live = sections.filter(shown);

const link = (s: Section) => ({
  text: s.title,
  icon: s.icon,
  href: getPermalink(withUrl(s)),
  // فقط در پیش‌نمایش dev دیده می‌شود (در انتشار، بخش soon اصلاً shown نیست)
  ...(statusOf(s) === 'soon' ? { badge: 'به‌زودی' } : {}),
});

// منوی اصلی: بخش‌های nav=main بدون والد؛ اگر فرزند داشت زیرمنو می‌شود.
const mainLinks = live
  .filter((s) => s.nav === 'main' && !s.parent)
  .map((s) => {
    const children = live.filter((c) => c.parent === s.slug && c.nav);
    return children.length ? { text: s.title, icon: s.icon, links: [{ ...link(s), text: 'معرفی' }, ...children.map(link)] } : link(s);
  });

const moreLinks = live.filter((s) => s.nav === 'more').map(link);

export const headerData = {
  links: [...mainLinks, ...(moreLinks.length ? [{ text: 'بیشتر', icon: 'tabler:dots', links: moreLinks }] : [])],
  actions: [{ text: 'تماس با من', icon: 'tabler:mail', href: getPermalink('/contact/'), variant: 'primary' as const }],
};

const year = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric' }).format(new Date());

// فوتر خلوت: یک ردیف لینک (بخش‌های shown که nav دارند + تماس)، آیکون شبکه‌ها و حق نشر.
export const footerData = {
  links: [
    ...live.filter((s) => s.nav).map((s) => ({ text: s.title, href: getPermalink(withUrl(s)) })),
    ...live.filter((s) => s.slug === 'contact').map((s) => ({ text: s.title, href: getPermalink(withUrl(s)) })),
  ],
  socialLinks: [
    { ariaLabel: 'اینستاگرام', icon: 'tabler:brand-instagram', href: person.social.instagram.url },
    { ariaLabel: 'تلگرام', icon: 'tabler:brand-telegram', href: person.social.telegram.url },
    { ariaLabel: 'ایمیل', icon: 'tabler:mail', href: getPermalink('/contact/') },
  ],
  footNote: `© ${year} پوریا باقرزاده · pbh`,
};
