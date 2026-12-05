import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const slugPath = z.string().regex(/^\/[a-z0-9][a-z0-9\-_/.]*$/i, 'مسیر باید با / شروع شود و فقط حروف انگلیسی/عدد داشته باشد');

// پروژه‌ها، بازی‌ها و ابزارها: src/content/projects/<slug>/project.yaml
// کنار آن: cover.<ext> و پوشهٔ play/ (فایل‌های اجرایی؛ آدرس عمومی /play/<slug>/)
const folderId = ({ entry }: { entry: string }) => entry.split('/')[0];
const projects = defineCollection({
  loader: glob({ pattern: '*/project.{yaml,yml}', base: './src/content/projects', generateId: folderId }),
  schema: z.object({
    title: z.string().min(2),
    summary: z.string().min(10).max(200),
    kind: z.enum(['game', 'tool', 'simulation', 'prototype', 'other']),
    stage: z.enum(['ready', 'beta', 'prototype']).default('ready'),
    tags: z.array(z.string()).default([]),
    date: z.coerce.date(),
    cover: slugPath.optional(),
    coverAlt: z.string().optional(),
    embed: z
      .object({
        type: z.enum(['local', 'external', 'none']).default('none'),
        path: z.string().default('index.html'),
        url: z.url().optional(),
        height: z.number().int().min(240).max(1600).default(640),
        sandbox: z.enum(['trusted', 'strict']).optional(),
      })
      .default({ type: 'none', path: 'index.html', height: 640 }),
    links: z.array(z.object({ label: z.string(), url: z.url() })).default([]),
    showInPortfolio: z.boolean().default(true),
    featured: z.boolean().default(false),
    published: z.boolean().default(true),
  }),
});

// مقاله‌ها: src/content/articles/<slug>/index.md  (تصویرها کنار همان فایل؛ آدرس عمومی /articles/<slug>/…)
const articles = defineCollection({
  loader: glob({ pattern: '*/index.{md,mdx}', base: './src/content/articles', generateId: folderId }),
  schema: z.object({
    title: z.string().min(5),
    description: z.string().min(20).max(200),
    date: z.coerce.date(),
    updated: z.coerce.date().optional(),
    tags: z.array(z.string()).default([]),
    cover: slugPath.optional(),
    coverAlt: z.string().optional(),
    related: z.array(z.string()).default([]), // slug پروژه‌ها
    draft: z.boolean().default(false),
    generatedBy: z.enum(['human', 'agent']).default('human'),
  }),
});

// کتابخانهٔ هوش مصنوعی: src/content/ai-library/<slug>/index.md  (هر آیتم یک پوشه)
//   kind: prompt | skill → متن قابل کپی در فیلد text (YAML block literal)؛ kind: model → فقط کارت معرفی با لینک به منبع اصلی (model.url)
const aiLibrary = defineCollection({
  loader: glob({ pattern: '*/index.{md,mdx}', base: './src/content/ai-library', generateId: folderId }),
  schema: z
    .object({
      title: z.string().min(3),
      kind: z.enum(['prompt', 'skill', 'model']),
      summary: z.string().min(10).max(200),
      tags: z.array(z.string()).default([]),
      date: z.coerce.date(),
      updated: z.coerce.date().optional(),
      published: z.boolean().default(true),
      generatedBy: z.enum(['human', 'agent']).default('human'),
      // پرامپت و مهارت
      text: z.string().optional(),
      variables: z.array(z.string()).default([]),
      // مدل (فقط معرفی؛ خود مدل در این سایت نگهداری نمی‌شود)
      model: z
        .object({
          url: z.url(),
          provider: z.string().optional(),
          family: z.enum(['language', 'vision', 'speech', 'embedding', 'other']).default('language'),
          license: z.string().optional(),
          size: z.string().optional(),
        })
        .optional(),
    })
    .superRefine((d, ctx) => {
      if ((d.kind === 'prompt' || d.kind === 'skill') && (d.text ?? '').trim().length < 30) {
        ctx.addIssue({ code: 'custom', path: ['text'], message: 'برای پرامپت و مهارت فیلد text (متن قابل کپی، دست‌کم ۳۰ نویسه) لازم است' });
      }
      if (d.kind === 'model' && !d.model) {
        ctx.addIssue({ code: 'custom', path: ['model'], message: 'برای مدل فیلد model.url (لینک منبع اصلی) لازم است' });
      }
      if (d.kind !== 'model' && d.model) {
        ctx.addIssue({ code: 'custom', path: ['model'], message: 'فیلد model فقط برای kind: model است' });
      }
    }),
});

export const collections = { projects, articles, 'ai-library': aiLibrary };
