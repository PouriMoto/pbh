import type { APIRoute } from 'astro';
import { buildLlmsTxt } from '~/lib/llms';
import { collectLlmsData } from '~/lib/llms-data';

// نسخهٔ فشرده برای مدل‌های زبانی (قالب llmstxt.org). متن از محتوای واقعی منتشرشده ساخته می‌شود.
export const GET: APIRoute = async ({ site }) => new Response(buildLlmsTxt(await collectLlmsData(site!)), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
