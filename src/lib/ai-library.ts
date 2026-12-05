// نوع‌ها و برچسب‌های کتابخانهٔ هوش مصنوعی (خالص؛ هم در صفحه‌ها و هم در llms/سئو و تست‌ها)
export type LibraryKind = 'prompt' | 'skill' | 'model';
export type ModelFamily = 'language' | 'vision' | 'speech' | 'embedding' | 'other';

export const KIND_ORDER: LibraryKind[] = ['skill', 'prompt', 'model'];

export const KIND_META: Record<LibraryKind, { label: string; plural: string; icon: string; blurb: string }> = {
  skill: { label: 'مهارت', plural: 'مهارت‌ها', icon: 'tabler:bolt', blurb: 'بستهٔ دستورالعمل قابل‌استفادهٔ مجدد برای دستیار هوش مصنوعی: چه زمانی، با چه مرحله‌ها و قواعدی.' },
  prompt: { label: 'پرامپت', plural: 'پرامپت‌ها', icon: 'tabler:message-2', blurb: 'متن آمادهٔ کپی برای هر چت هوش مصنوعی؛ جاهای خالی را عوض کنید.' },
  model: { label: 'مدل', plural: 'مدل‌ها', icon: 'tabler:cpu', blurb: 'معرفی مدل‌ها با پیوند به منبع اصلی؛ خود مدل‌ها در این سایت نگهداری نمی‌شوند.' },
};

export const FAMILY_LABEL: Record<ModelFamily, string> = {
  language: 'مدل زبانی',
  vision: 'مدل تصویری',
  speech: 'مدل گفتار',
  embedding: 'مدل بردارسازی',
  other: 'مدل یادگیری ماشین',
};

export const GENERATED_LABEL = 'تولیدشده با کمک هوش مصنوعی';

export const libraryPath = (slug: string) => `/ai-library/${slug}/`;
