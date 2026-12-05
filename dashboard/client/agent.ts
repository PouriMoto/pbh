// رابط تب Agent: اجرای agent/core در مرورگر با کلید BYOK، لحن (پروفایل، آمار، diff) و پرامپت‌ها/قواعد
import { runAgent, proposeToneUpdate, makeLlm, loadLinkIndex, docsFromLlmsFull, parsePair, parseProfile, toneStats, voiceFromProfile, endpointOk, type AgentResult, type RagDoc, type LinkIndex, type Issue, type ArticleDoc } from '../../agent/core';
import { buildPlanPrompt, buildSectionPrompt, buildSummaryPrompt, buildFaqPrompt, buildRepairPrompt, buildEnrichPrompt, buildDistillPrompt, faDigits, type AgentCtx, type AgentPlan } from '~/lib/ai-prompts';
import type { CommitFile } from './github';

export interface AgentUi {
  $: <T extends HTMLElement = HTMLElement>(id: string) => T;
  val: (id: string) => string;
  setVal: (id: string, v: string) => void;
  esc: (s: string) => string;
  ico: (n: string, cls?: string) => string;
  log: (html: string, kind?: 'info' | 'ok' | 'error' | 'warn') => void;
  issuesHtml: (l: Issue[]) => string;
  today: () => string;
  /** تنظیمات AI ذخیره‌شده؛ کلید فقط در حافظهٔ این صفحه است */
  ai: () => { endpoint: string; model: string; key?: string };
  linkIndex: () => LinkIndex | null;
  existingSlugs: () => string[];
  locked: () => boolean;
  /** ذخیرهٔ فایل‌ها: اولویت ذخیرهٔ محلی (dev)، بعد GitHub، وگرنه zip */
  save: (files: CommitFile[], message: string, label: string) => void;
  openInEditor: (doc: ArticleDoc, original: string) => void;
}

export function initAgentUi(u: AgentUi) {
  const { $, val, setVal, esc, ico } = u;
  const data = (() => {
    try {
      return JSON.parse($('agent-data').textContent || '{}') as { profile?: string; rules?: string; pairs?: string[]; own?: string[] };
    } catch {
      return {};
    }
  })();
  const pairs = (data.pairs ?? []).map(parsePair).filter((p): p is NonNullable<ReturnType<typeof parsePair>> => !!p);
  const own = data.own ?? [];
  setVal('ag-profile', data.profile ?? '');
  setVal('ag-rules', data.rules ?? '');
  const enc = new TextEncoder();
  const base = import.meta.env.BASE_URL;

  // ── زیرتب‌ها
  const showTab = (name: string) => {
    document.querySelectorAll<HTMLElement>('[data-ag-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.agPanel !== name));
    document.querySelectorAll<HTMLElement>('[data-ag-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.agTab === name)));
    if (name === 'prompts') renderPrompt();
    if (name === 'tone') renderTone();
  };
  document.querySelectorAll<HTMLElement>('[data-ag-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.agTab!)));
  document.querySelectorAll<HTMLInputElement>('input[name="ag-mode"]').forEach((r) => r.addEventListener('change', () => $('ag-enrich-wrap').classList.toggle('hidden', (document.querySelector('input[name="ag-mode"]:checked') as HTMLInputElement).value !== 'enrich')));

  const mode = () => (document.querySelector('input[name="ag-mode"]:checked') as HTMLInputElement).value as 'write' | 'enrich';
  const ctx = (): AgentCtx => ({ rulesText: val('ag-rules'), voice: voiceFromProfile(parseProfile(val('ag-profile'))), samples: [] });

  // ── اجرا
  let last: AgentResult | null = null;
  const fetchText = async (p: string) => {
    try {
      const r = await fetch(base + p, { cache: 'no-store' });
      return r.ok ? await r.text() : null;
    } catch {
      return null;
    }
  };
  $('ag-run').addEventListener('click', async () => {
    if (u.locked()) return u.log('Agent هنوز قفل است.', 'warn');
    const ai = u.ai();
    if (!ai.endpoint || !ai.model || !ai.key || !endpointOk(ai.endpoint)) return u.log('اول در «تنظیمات» آدرس سرویس، مدل و کلید AI را ذخیره کنید.', 'error');
    const btn = $<HTMLButtonElement>('ag-run');
    btn.disabled = true;
    $('ag-result').classList.add('hidden');
    const prog = (m: string) => ($('ag-progress').textContent = m);
    try {
      prog('در حال خواندن محتوای سایت…');
      const [full, idxLoad] = await Promise.all([fetchText('llms-full.txt'), u.linkIndex() ? Promise.resolve({ index: u.linkIndex(), source: 'llms-articles.json' as const }) : loadLinkIndex((p) => fetch(p, { cache: 'no-store' }), base)]);
      const docs: RagDoc[] = full ? docsFromLlmsFull(full) : [];
      const r = await runAgent(
        { mode: mode(), topic: val('ag-topic').trim(), slug: val('ag-slug').trim(), audience: val('ag-audience').trim() || undefined, goal: val('ag-goal').trim() || undefined, keywords: val('ag-keywords').trim() || undefined, body: val('ag-body') },
        { llm: makeLlm({ baseUrl: ai.endpoint, model: ai.model, apiKey: ai.key }), docs, index: idxLoad.index, rules: val('ag-rules'), profile: val('ag-profile'), date: u.today(), existingSlugs: u.existingSlugs(), onProgress: prog }
      );
      last = r;
      renderResult(r, idxLoad.index ? idxLoad.source : 'none');
    } catch (e) {
      u.log(esc(String((e as Error)?.message ?? 'اجرا انجام نشد.')), 'error');
    } finally {
      btn.disabled = false;
      prog('');
    }
  });

  function renderResult(r: AgentResult, source: string) {
    const el = $('ag-result');
    el.classList.remove('hidden');
    const show = (l: Issue[]) => (l.filter((i) => i.level !== 'ok').length ? `<ul class="space-y-1 text-sm">${u.issuesHtml(l.filter((i) => i.level !== 'ok'))}</ul>` : '');
    const meta = `فراخوانی مدل: ${faDigits(r.calls)} · ترمیم: ${faDigits(r.repairs)} · لینک داخلی: ${r.links.length ? esc(r.links.join('، ')) : 'ندارد'}${source === 'none' ? ' · فهرست لینک در دسترس نبود' : ''}`;
    if (!r.ok) {
      el.innerHTML = `<p class="flex items-start gap-2 text-red-700 dark:text-red-400">${ico('alert-triangle', 'size-5 mt-0.5')}<span data-agent-error>${esc(r.error ?? 'ناموفق')}</span></p>${show(r.issues)}<p class="text-sm text-muted">${meta}</p>`;
      return;
    }
    el.innerHTML = `<p class="flex items-start gap-2 text-green-800 dark:text-green-400">${ico('circle-check', 'size-5 mt-0.5')}<span data-agent-ok>پیش‌نویس ساخته شد؛ هنوز منتشر نشده و باید خودتان بخوانید و ویرایش کنید.</span></p><p class="font-medium text-heading">${esc(r.doc!.title)}</p>${show(r.issues)}${r.tone.length ? `<p class="text-sm font-medium text-heading">بررسی لحن</p>${show(r.tone)}` : ''}<p class="text-sm text-muted">${meta}</p><button type="button" id="ag-open" class="btn-primary">بازکردن در ویرایشگر مقاله</button>`;
    $('ag-open').addEventListener('click', () => u.openInEditor(last!.doc!, last!.doc!.body));
  }

  // ── لحن
  function renderTone() {
    const s = toneStats(own);
    $('ag-tone-stats').textContent = s ? `آمار نوشته‌های خودتان (${faDigits(s.samples)} مقاله): میانگین جمله ${faDigits(s.sentenceWords)} واژه، میانگین بند ${faDigits(s.paragraphWords)} واژه.` : 'هنوز مقالهٔ منتشرشدهٔ خودتان برای آمار لحن نیست.';
    $('ag-tone-pairs').textContent = `${faDigits(pairs.length)} جفت «پیش‌نویس Agent ← نسخهٔ نهایی شما» ثبت شده است.${own.length < 5 ? ' با کمتر از ۵ مقاله تقلید لحن ضعیف است.' : ''}`;
  }
  $('ag-profile-save').addEventListener('click', () => u.save([{ path: 'src/content/voice/profile.md', data: enc.encode(val('ag-profile').trim() + '\n') }], 'studio: voice profile', 'پروفایل لحن'));
  $('ag-rules-save').addEventListener('click', () => u.save([{ path: 'src/content/voice/rules.md', data: enc.encode(val('ag-rules').trim() + '\n') }], 'studio: agent rules', 'قواعد Agent'));

  let proposal: string | null = null;
  $('ag-tone-propose').addEventListener('click', async () => {
    const ai = u.ai();
    if (!ai.endpoint || !ai.model || !ai.key || !endpointOk(ai.endpoint)) return u.log('اول در «تنظیمات» آدرس سرویس، مدل و کلید AI را ذخیره کنید.', 'error');
    if (own.length < 3) return u.log('برای به‌روزرسانی لحن حداقل ۳ مقالهٔ منتشرشدهٔ خودتان لازم است.', 'warn');
    u.log('در حال ساخت پیشنهاد…');
    try {
      const p = await proposeToneUpdate({ llm: makeLlm({ baseUrl: ai.endpoint, model: ai.model, apiKey: ai.key }), profile: val('ag-profile'), date: u.today() }, { pairs, ownBodies: own });
      if (!p.changed) return u.log('پروفایل تغییری نمی‌کند.', 'ok');
      proposal = p.profile;
      $('ag-diff-view').innerHTML = p.diff
        .filter((l) => l.t !== 'same')
        .map((l) => `<span data-diff="${l.t}" class="block ${l.t === 'add' ? 'text-green-800 dark:text-green-400' : 'text-red-700 dark:text-red-400'}">${l.t === 'add' ? '+' : '−'} ${esc(l.s)}</span>`)
        .join('');
      $('ag-diff').classList.remove('hidden');
      u.log('پیشنهاد آماده است؛ تغییرات را ببینید و تأیید یا رد کنید.', 'ok');
    } catch (e) {
      u.log(esc(String((e as Error)?.message ?? 'پیشنهاد ساخته نشد.')), 'error');
    }
  });
  $('ag-diff-reject').addEventListener('click', () => {
    proposal = null;
    $('ag-diff').classList.add('hidden');
  });
  $('ag-diff-apply').addEventListener('click', () => {
    if (!proposal) return;
    setVal('ag-profile', proposal.trim());
    u.save([{ path: 'src/content/voice/profile.md', data: enc.encode(proposal) }], 'studio: voice profile update', 'پروفایل لحن');
    proposal = null;
    $('ag-diff').classList.add('hidden');
  });

  // ── پیش‌نمایش پرامپت‌ها (نمونهٔ ثابت؛ فقط برای دیدن و کپی)
  const plan: AgentPlan = { title: 'عنوان نمونه', description: '', tags: [], sections: [{ heading: 'بخش اول', points: ['نکتهٔ ۱'] }, { heading: 'بخش دوم', points: ['نکتهٔ ۲'] }], faq: ['پرسش نمونه؟'] };
  function promptText(kind: string): string {
    const b = { topic: '(موضوع)', index: u.linkIndex(), selfSlug: 'sample' };
    const c = ctx();
    switch (kind) {
      case 'plan':
        return buildPlanPrompt(b, c);
      case 'section':
        return buildSectionPrompt(b, c, plan, 0, { path: '/articles/sample/', title: 'مقالهٔ نمونه', description: 'توضیح' });
      case 'summary':
        return buildSummaryPrompt(b, c, plan.title, '(متن مقاله)');
      case 'faq':
        return buildFaqPrompt(b, c, plan.title, plan.faq, '(متن مقاله)');
      case 'repair':
        return buildRepairPrompt(b, c, '(فایل مقاله)', ['(ایراد نمونه)'], []);
      case 'enrich':
        return buildEnrichPrompt({ ...b, body: '(متن پیش‌نویس)', voice: c.voice }) + (c.rulesText?.trim() ? `\n\n## قواعد محتوای این سایت\n${c.rulesText.trim()}` : '');
      default:
        return buildDistillPrompt(val('ag-profile'), [], []);
    }
  }
  const renderPrompt = () => ($('ag-prompt-view').textContent = promptText(val('ag-prompt-pick')));
  $('ag-prompt-pick').addEventListener('change', renderPrompt);
  $('ag-rules').addEventListener('input', () => !$('ag-prompt-view').closest('[data-ag-panel]')!.classList.contains('hidden') && renderPrompt());
  $('ag-prompt-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(promptText(val('ag-prompt-pick')));
      u.log('پرامپت کپی شد.', 'ok');
    } catch {
      u.log('کپی انجام نشد؛ متن را دستی انتخاب کنید.', 'error');
    }
  });
  renderTone();
}
