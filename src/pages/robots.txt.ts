import type { APIRoute } from 'astro';

// همهٔ خزنده‌ها (از جمله موتورهای پاسخ و AI) مجازند؛ فقط /admin/ بسته است.
export const GET: APIRoute = ({ site }) => {
  const origin = site!.toString().replace(/\/$/, '');
  return new Response(
    ['User-agent: *', 'Allow: /', 'Disallow: /admin/', '', `Sitemap: ${origin}/sitemap-index.xml`, `# متن فشرده و کامل برای مدل‌های زبانی: ${origin}/llms.txt و ${origin}/llms-full.txt`, ''].join('\n'),
    { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
  );
};
