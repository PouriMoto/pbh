// نصب/پاک‌سازی داده‌های آزمایشی موقت (پیشوند zz-test) و ساخت سایت در پوشهٔ جدا
import { execSync } from 'node:child_process';
import { cpSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export const ROOT = process.cwd();
const DIRS = ['src/content/projects', 'src/content/articles', 'src/content/roadmaps', 'src/content/ai-library'];
export const ADMIN = { phone: '09120000000', pass: 'correct horse battery staple test 2026' };

export const rmTest = () => {
  for (const d of DIRS) {
    const p = join(ROOT, d);
    if (!existsSync(p)) continue;
    for (const f of readdirSync(p)) if (f.startsWith('zz-test')) rmSync(join(p, f), { recursive: true, force: true });
  }
  rmSync(join(ROOT, 'src/content/graph.yaml'), { force: true });
};
export const installFixtures = ({ graph = true, library = false } = {}) => {
  const fx = join(ROOT, 'tests/fixtures');
  for (const [from, to] of [['projects', 'src/content/projects'], ['articles', 'src/content/articles'], ['roadmaps', 'src/content/roadmaps']])
    for (const f of readdirSync(join(fx, from))) cpSync(join(fx, from, f), join(ROOT, to, f), { recursive: true });
  if (library) for (const f of readdirSync(join(fx, 'ai-library'))) cpSync(join(fx, 'ai-library', f), join(ROOT, 'src/content/ai-library', f), { recursive: true });
  if (graph) cpSync(join(fx, 'graph.yaml'), join(ROOT, 'src/content/graph.yaml'));
};
export const build = (outDir, { admin = true } = {}) =>
  execSync('node scripts/admin-auth.mjs && npx astro build', {
    cwd: ROOT,
    stdio: 'pipe',
    env: { ...process.env, PBH_OUT: outDir, ADMIN_PHONE: admin ? ADMIN.phone : '', ADMIN_PASSWORD: admin ? ADMIN.pass : '' },
  });
export const cleanup = (outs = []) => {
  rmTest();
  for (const o of outs) rmSync(join(ROOT, o), { recursive: true, force: true });
  execSync('node scripts/admin-auth.mjs', { cwd: ROOT, stdio: 'pipe', env: { ...process.env, ADMIN_PHONE: '', ADMIN_PASSWORD: '' } });
};
