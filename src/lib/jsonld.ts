import { person, education, sameAs } from '~/config/site';

const site = (path = '/') => new URL(path, import.meta.env.SITE).toString();

export const personSchema = () => ({
  '@context': 'https://schema.org',
  '@type': 'Person',
  '@id': site('/#person'),
  name: person.nameFa,
  alternateName: [person.nameEn, person.brand],
  url: site('/'),
  jobTitle: person.headline,
  knowsAbout: [...person.interests],
  alumniOf: education.map((e) => ({
    '@type': 'CollegeOrUniversity',
    name: e.institutionEn,
    alternateName: e.institution,
  })),
  sameAs,
});

export const websiteSchema = () => ({
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  '@id': site('/#website'),
  url: site('/'),
  name: person.brand,
  inLanguage: 'fa',
  publisher: { '@id': site('/#person') },
});

export const breadcrumbSchema = (items: Array<{ name: string; path: string }>) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map((it, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name: it.name,
    item: site(it.path),
  })),
});

export const articleSchema = (
  id: string,
  d: { title: string; description: string; date: Date; updated?: Date; cover?: string; tags: string[] },
  extra: { summary?: string | null; words?: number } = {}
) => ({
  '@context': 'https://schema.org',
  '@type': 'Article',
  headline: d.title,
  description: d.description,
  inLanguage: 'fa',
  datePublished: d.date.toISOString(),
  dateModified: (d.updated ?? d.date).toISOString(),
  // خلاصهٔ ابتدای مقاله (جعبهٔ :::summary) برای فهم موتورهای جست‌وجو و پاسخ؛ فقط وقتی در متن هست
  ...(extra.summary ? { abstract: extra.summary, speakable: { '@type': 'SpeakableSpecification', cssSelector: ['h1', '[data-callout="summary"]'] } } : {}),
  ...(extra.words ? { wordCount: extra.words } : {}),
  isPartOf: { '@id': site('/#website') },
  ...(d.cover ? { image: site(d.cover) } : {}),
  keywords: d.tags.join(', '),
  mainEntityOfPage: site(`/articles/${id}/`),
  author: { '@id': site('/#person') },
  publisher: { '@id': site('/#person') },
});

export const projectSchema = (id: string, d: { title: string; summary: string; date: Date; cover?: string }) => ({
  '@context': 'https://schema.org',
  '@type': 'CreativeWork',
  name: d.title,
  description: d.summary,
  inLanguage: 'fa',
  datePublished: d.date.toISOString(),
  url: site(`/projects/${id}/`),
  ...(d.cover ? { image: site(d.cover) } : {}),
  creator: { '@id': site('/#person') },
});

/** FAQPage فقط از پرسش‌وپاسخ‌هایی که واقعاً در متن مقاله هست (extractFaq) */
export const faqSchema = (id: string, pairs: Array<{ q: string; a: string }>) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  url: site(`/articles/${id}/`),
  inLanguage: 'fa',
  mainEntity: pairs.map((p) => ({ '@type': 'Question', name: p.q, acceptedAnswer: { '@type': 'Answer', text: p.a } })),
});

/** فهرست آیتم‌ها (برای صفحهٔ فهرست کتابخانه) */
export const itemListSchema = (name: string, items: Array<{ name: string; path: string }>) => ({
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  name,
  inLanguage: 'fa',
  itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, url: site(it.path) })),
});

/** پرامپت/مهارت/مدل در کتابخانه؛ متن کامل در JSON-LD نمی‌آید. برای مدل فقط ارجاع (citation) به منبع اصلی، نه ادعای هویت. */
export const aiLibrarySchema = (
  id: string,
  d: { title: string; summary: string; kind: 'prompt' | 'skill' | 'model'; date: Date; updated?: Date; tags: string[]; generatedBy?: string; model?: { url: string } }
) => ({
  '@context': 'https://schema.org',
  '@type': 'CreativeWork',
  name: d.title,
  description: d.summary,
  url: site(`/ai-library/${id}/`),
  inLanguage: 'fa',
  learningResourceType: d.kind === 'prompt' ? 'پرامپت' : d.kind === 'skill' ? 'مهارت (دستورالعمل دستیار هوش مصنوعی)' : 'معرفی مدل',
  datePublished: d.date.toISOString(),
  dateModified: (d.updated ?? d.date).toISOString(),
  keywords: d.tags.join('، ') || undefined,
  author: { '@id': site('/#person') },
  isPartOf: { '@id': site('/#website') },
  ...(d.generatedBy === 'agent' ? { creativeWorkStatus: 'تولیدشده با کمک هوش مصنوعی' } : {}),
  ...(d.model ? { citation: d.model.url } : {}),
});
