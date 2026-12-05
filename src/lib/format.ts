const fa = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
export const faDate = (d: Date) => fa.format(d);
export const isoDate = (d: Date) => d.toISOString().slice(0, 10);
export const faNum = (n: number) => new Intl.NumberFormat('fa-IR').format(n);

export const kindLabels: Record<string, { label: string; icon: string }> = {
  game: { label: 'بازی', icon: 'tabler:device-gamepad-2' },
  tool: { label: 'ابزار', icon: 'tabler:tool' },
  simulation: { label: 'شبیه‌سازی', icon: 'tabler:chart-dots' },
  prototype: { label: 'نمونهٔ اولیه', icon: 'tabler:flask' },
  other: { label: 'پروژه', icon: 'tabler:box' },
};
export const stageLabels: Record<string, string> = { ready: 'آماده', beta: 'آزمایشی', prototype: 'نمونهٔ اولیه' };
