import type { LlmFn, Msg } from './types';

export interface LlmConf {
  baseUrl: string;
  model: string;
  apiKey: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  /** فاصلهٔ تلاش دوباره برای ۴۲۹/۵۰۳ (تست: ۰) */
  retryDelayMs?: number;
}
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type LlmErrorKind = 'config' | 'network' | 'timeout' | 'auth' | 'http' | 'format';
export class LlmError extends Error {
  constructor(
    public kind: LlmErrorKind,
    message: string,
    public status = 0
  ) {
    super(message);
  }
}

/** کلید هرگز در پیام خطا یا لاگ نمی‌ماند */
export function redact(s: string, key?: string): string {
  let out = s;
  if (key && key.length >= 4) out = out.split(key).join('***');
  return out.replace(/\b(sk-[A-Za-z0-9_-]{6,}|ghp_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,}|Bearer\s+[A-Za-z0-9._-]{8,})/g, '***');
}

export const endpointOk = (u: string) => /^https:\/\/[^\s/]+(\/[^\s]*)?$/.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/[^\s]*)?$/.test(u);

/** حذف بلوک‌های تفکر و قاب کدِ دور کل پاسخ */
export function cleanLlm(s: string): string {
  let t = s.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const m = t.match(/^```[a-zA-Z]*\n([\s\S]*?)\n```$/);
  if (m) t = m[1].trim();
  return t;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function makeLlm(conf: LlmConf, fetchImpl: FetchLike = (u, i) => fetch(u, i)): LlmFn {
  return async (messages: Msg[]) => {
    const base = conf.baseUrl.trim().replace(/\/+$/, '');
    if (!endpointOk(base)) throw new LlmError('config', 'آدرس سرویس باید https باشد (یا localhost برای مدل محلی).');
    if (!conf.model.trim() || !conf.apiKey.trim()) throw new LlmError('config', 'نام مدل و کلید لازم است.');
    for (let attempt = 0; attempt < 2; attempt++) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), conf.timeoutMs ?? 120_000);
      let res: Response;
      try {
        res = await fetchImpl(`${base}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', Authorization: `Bearer ${conf.apiKey}` },
          body: JSON.stringify({ model: conf.model, temperature: conf.temperature ?? 0.7, max_tokens: conf.maxTokens ?? 3000, messages }),
          signal: ctl.signal,
        });
      } catch (e) {
        clearTimeout(timer);
        if ((e as { name?: string })?.name === 'AbortError') throw new LlmError('timeout', 'مدل در زمان مجاز پاسخ نداد.');
        throw new LlmError('network', 'درخواست به سرویس انجام نشد؛ آدرس را بررسی کنید. در مرورگر ممکن است CORS مانع باشد؛ جایگزین: اجرای Agent در خط فرمان.');
      }
      clearTimeout(timer);
      if ((res.status === 429 || res.status === 503) && attempt === 0) {
        await sleep(conf.retryDelayMs ?? 1500);
        continue;
      }
      if (res.status === 401 || res.status === 403) throw new LlmError('auth', 'سرویس کلید را نپذیرفت (۴۰۱/۴۰۳).', res.status);
      if (!res.ok) {
        let detail = '';
        try {
          detail = redact(String((await res.json())?.error?.message ?? '').slice(0, 160), conf.apiKey);
        } catch {}
        throw new LlmError('http', `سرویس پاسخ ${res.status} داد.${detail ? ` ${detail}` : ''}`, res.status);
      }
      let j: any;
      try {
        j = await res.json();
      } catch {
        throw new LlmError('format', 'پاسخ سرویس JSON معتبر نبود.');
      }
      const text = j?.choices?.[0]?.message?.content;
      if (typeof text !== 'string' || !text.trim()) throw new LlmError('format', 'پاسخ سرویس متن نداشت.');
      return cleanLlm(text);
    }
    throw new LlmError('http', 'سرویس شلوغ است؛ کمی بعد دوباره تلاش کنید.', 429);
  };
}
