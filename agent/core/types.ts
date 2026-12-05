import type { LinkIndex } from '~/lib/ai-prompts';
import type { Issue } from '../../dashboard/client/rules';
import type { ArticleDoc } from '../../dashboard/client/article';

export type { LinkIndex, Issue, ArticleDoc };

/** سند مقالهٔ منتشرشده برای RAG */
export interface RagDoc {
  slug: string;
  title: string;
  description: string;
  tags: string[];
  body: string;
}

export type Role = 'system' | 'user' | 'assistant';
export interface Msg {
  role: Role;
  content: string;
}
/** تابعی که پیام‌ها را به مدل می‌دهد و متن پاسخ را برمی‌گرداند */
export type LlmFn = (messages: Msg[]) => Promise<string>;

export interface AgentInput {
  mode: 'write' | 'enrich';
  topic: string;
  /** نشانی مقالهٔ تازه (انگلیسی، حروف کوچک، خط‌تیره) */
  slug: string;
  audience?: string;
  goal?: string;
  keywords?: string;
  /** فقط برای enrich: متن پیش‌نویس خودتان */
  body?: string;
  title?: string;
  description?: string;
  tags?: string[];
}

export interface AgentDeps {
  llm: LlmFn;
  docs: RagDoc[];
  index: LinkIndex | null;
  /** متن src/content/voice/rules.md */
  rules: string;
  /** متن کامل src/content/voice/profile.md */
  profile: string;
  /** YYYY-MM-DD */
  date: string;
  existingSlugs?: string[];
  onProgress?: (msg: string) => void;
  /** پیش‌فرض ۲ */
  maxRepairs?: number;
}

export interface AgentResult {
  ok: boolean;
  slug: string;
  doc?: ArticleDoc;
  /** محتوای کامل فایل مقاله (draft: true، generatedBy: agent)؛ فقط وقتی ok */
  file?: string;
  issues: Issue[];
  tone: Issue[];
  repairs: number;
  links: string[];
  calls: number;
  error?: string;
}
