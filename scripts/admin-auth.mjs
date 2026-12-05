// تولید src/config/admin-auth.json از متغیرهای محیطی (GitHub Secrets در CI).
// رمز و شماره هیچ‌جا نوشته نمی‌شوند؛ فقط salt و هش PBKDF2.
// توجه: این هش در JS عمومی سایت می‌ماند (قفل رابط است، امنیت واقعی نیست)؛ رمز باید عبارت بلند باشد.
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';

// فایل .env کنار package.json (اگر باشد). متغیرهایی که از قبل تنظیم شده‌اند (مثل GitHub Secrets) بازنویسی نمی‌شوند.
const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const ITER = 310000;
const faDigits = '۰۱۲۳۴۵۶۷۸۹';
const arDigits = '٠١٢٣٤٥٦٧٨٩';
export const normPhone = (s) =>
  String(s)
    .replace(/[۰-۹]/g, (d) => String(faDigits.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(arDigits.indexOf(d)))
    .replace(/\D/g, '');

const phone = process.env.ADMIN_PHONE;
const pass = process.env.ADMIN_PASSWORD;
const out = new URL('../src/config/admin-auth.json', import.meta.url);
mkdirSync(new URL('../src/config/', import.meta.url), { recursive: true });

if (!phone || !pass) {
  writeFileSync(out, JSON.stringify({ configured: false }) + '\n');
  console.log('admin-auth: admin login is OFF (ADMIN_PHONE / ADMIN_PASSWORD not set). This is normal for a local preview, not an error.');
} else {
  if (pass.length < 12) console.warn('admin-auth: warning: the password is short; its hash is public, use a long passphrase (4-5 words).');
  const salt = randomBytes(16);
  const hash = pbkdf2Sync(`${normPhone(phone)}\n${pass}`, salt, ITER, 32, 'sha256');
  writeFileSync(out, JSON.stringify({ configured: true, iter: ITER, salt: salt.toString('base64'), hash: hash.toString('base64') }) + '\n');
  console.log('admin-auth: admin login is ON (hash created).');
}
