// اطلاعات عمومی مالک سایت: منبع واحد برای هدر، فوتر، صفحهٔ تماس و JSON-LD.
// فقط اطلاعاتی که مالک خودش برای انتشار عمومی تأیید کرده اینجا می‌آید.

export const person = {
  nameFa: 'پوریا باقرزاده',
  nameEn: 'Pouria Bagherzadeh',
  brand: 'pbh',
  // هویت حرفه‌ای (از HANDOFF بخش ۲)
  headline: 'طراحی محصولات دیجیتال با رویکرد تحلیلی',
  interests: ['بازی‌وارسازی', 'یادگیری تعاملی', 'هوش مصنوعی', 'مالی'],
  email: { primary: 'bourspouria@gmail.com', university: 'pbh99@aut.ac.ir' },
  social: {
    instagram: { handle: 'pouriabh1997', url: 'https://instagram.com/pouriabh1997' },
    telegram: { handle: 'pouriabh75', url: 'https://t.me/pouriabh75' },
  },
} as const;

export const education = [
  {
    id: 'sharif',
    institution: 'دانشگاه صنعتی شریف',
    institutionEn: 'Sharif University of Technology',
    degree: 'کارشناسی',
    field: 'مهندسی مواد',
    fieldEn: 'Materials Engineering',
    logo: 'sharif',
  },
  {
    id: 'amirkabir',
    institution: 'دانشگاه صنعتی امیرکبیر',
    institutionEn: 'Amirkabir University of Technology',
    degree: 'کارشناسی ارشد (MBA)',
    field: 'گرایش مالی (Finance)',
    fieldEn: 'MBA, Finance concentration',
    logo: 'amirkabir',
  },
] as const;

/** برای `sameAs` در JSON-LD: فقط پروفایل‌های تأییدشده. */
export const sameAs = [person.social.instagram.url, person.social.telegram.url];

/** نشانی ایمیل را به نهادهای HTML تبدیل می‌کند (بدون JS؛ ساده‌ترین مبهم‌سازی در برابر خزنده‌های ساده). */
export const entities = (s: string) =>
  Array.from(s)
    .map((c) => `&#${c.codePointAt(0)};`)
    .join('');
