import type { APIRoute } from 'astro';
import { buildLinkIndex } from '~/lib/llms';
import { collectLlmsData } from '~/lib/llms-data';

// فهرست ماشین‌خوان محتوای منتشرشده (مقاله، پروژه، مسیر، صفحه) برای لینک داخلی هوشمند؛ Studio آن را در پرامپت AI می‌گذارد.
export const GET: APIRoute = async ({ site }) =>
  new Response(JSON.stringify(buildLinkIndex(await collectLlmsData(site!)), null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
