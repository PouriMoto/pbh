import type { APIRoute } from 'astro';
import { buildLlmsFull } from '~/lib/llms';
import { collectLlmsData } from '~/lib/llms-data';

// متن کامل محتوای منتشرشده (مقاله‌ها، پروژه‌ها، مسیرها) برای مدل‌های زبانی و موتورهای پاسخ.
export const GET: APIRoute = async ({ site }) => new Response(buildLlmsFull(await collectLlmsData(site!)), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
