// ورود (PBKDF2) و گاوصندوق توکن (AES-GCM). همه با WebCrypto؛ هیچ داده‌ای به بیرون نمی‌رود.
const enc = new TextEncoder();
const dec = new TextDecoder();

export interface AuthData {
  configured: boolean;
  iter?: number;
  salt?: string;
  hash?: string;
}

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const faDigits = '۰۱۲۳۴۵۶۷۸۹';
const arDigits = '٠١٢٣٤٥٦٧٨٩';
export const normPhone = (s: string) =>
  s
    .replace(/[۰-۹]/g, (d) => String(faDigits.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(arDigits.indexOf(d)))
    .replace(/\D/g, '');

const pbkdf2Bits = async (pass: string, salt: Uint8Array, iter: number, bits = 256) => {
  const key = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: iter }, key, bits));
};

const safeEqual = (a: Uint8Array, b: Uint8Array) => {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a[i] ^ b[i];
  return r === 0;
};

export async function verifyLogin(phone: string, password: string, auth: AuthData): Promise<boolean> {
  if (!auth.configured || !auth.salt || !auth.hash || !auth.iter) return false;
  const bits = await pbkdf2Bits(`${normPhone(phone)}\n${password}`, unb64(auth.salt), auth.iter);
  return safeEqual(bits, unb64(auth.hash));
}

// ───── گاوصندوق: کلید از رمز ورود + salt محلی ساخته می‌شود و فقط در حافظه می‌ماند ─────
const SALT_KEY = 'pbh.vault.salt';
const VAULT_KEY = 'pbh.vault';
const VAULT_ITER = 310000;

export async function deriveVaultKey(password: string): Promise<CryptoKey> {
  let saltB64 = localStorage.getItem(SALT_KEY);
  if (!saltB64) {
    saltB64 = b64(crypto.getRandomValues(new Uint8Array(16)));
    localStorage.setItem(SALT_KEY, saltB64);
  }
  const base = await crypto.subtle.importKey('raw', enc.encode(`vault\n${password}`), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: unb64(saltB64) as BufferSource, iterations: VAULT_ITER },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

// رازهای دیگر (کلید AI، پیش‌نویس رمزنگاری‌شده) با همان کلید گاوصندوق
async function sealTo(storeKey: string, key: CryptoKey, value: string): Promise<void> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(value)));
  localStorage.setItem(storeKey, JSON.stringify({ v: 1, iv: b64(iv), ct: b64(ct) }));
}
async function openFrom(storeKey: string, key: CryptoKey): Promise<string | null> {
  const raw = localStorage.getItem(storeKey);
  if (!raw) return null;
  try {
    const { iv, ct } = JSON.parse(raw);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) as BufferSource }, key, unb64(ct) as BufferSource);
    return dec.decode(pt);
  } catch {
    return null; // رمز عوض شده یا داده خراب است
  }
}

export const saveToken = (key: CryptoKey, token: string) => sealTo(VAULT_KEY, key, token);
export const loadToken = (key: CryptoKey) => openFrom(VAULT_KEY, key);
export const hasToken = () => !!localStorage.getItem(VAULT_KEY);
export const clearToken = () => localStorage.removeItem(VAULT_KEY);

// کلید API هوش مصنوعی (BYOK): فقط روی همین دستگاه و رمزشده؛ هر زمان خواستید پاک می‌شود
const AI_KEY = 'pbh.vault.ai';
export const saveAiKey = (key: CryptoKey, v: string) => sealTo(AI_KEY, key, v);
export const loadAiKey = (key: CryptoKey) => openFrom(AI_KEY, key);
export const hasAiKey = () => !!localStorage.getItem(AI_KEY);
export const clearAiKey = () => localStorage.removeItem(AI_KEY);

/** شیء JSON را با کلید گاوصندوق رمز می‌کند (برای پیش‌نویس‌های رمزنگاری‌شده در IndexedDB). */
export async function encryptJson(key: CryptoKey, obj: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj))));
  return `${b64(iv)}.${b64(ct)}`;
}
export async function decryptJson<T = unknown>(key: CryptoKey, s: string): Promise<T | null> {
  try {
    const [iv, ct] = s.split('.');
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) as BufferSource }, key, unb64(ct) as BufferSource);
    return JSON.parse(dec.decode(pt)) as T;
  } catch {
    return null;
  }
}
