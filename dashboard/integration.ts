// افزونهٔ «داشبورد» (Studio): صفحهٔ /admin/ و ذخیرهٔ مستقیم در حالت dev را به سایت اضافه می‌کند.
// برای حذف کامل داشبورد: پوشهٔ dashboard/ را پاک کنید و یک خط `dashboard()` را از astro.config.ts بردارید.
import type { AstroIntegration } from 'astro';
import localWrite from './local-write';

export default function dashboard(): AstroIntegration {
  return {
    name: 'pbh-dashboard',
    hooks: {
      'astro:config:setup': ({ injectRoute, updateConfig }) => {
        injectRoute({ pattern: '/admin', entrypoint: './dashboard/pages/index.astro' });
        // localWrite فقط در `npm run dev` فعال است (apply: 'serve')
        updateConfig({ vite: { plugins: [localWrite()] } });
      },
    },
  };
}
