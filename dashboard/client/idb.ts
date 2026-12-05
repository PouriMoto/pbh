// پیش‌نویس‌ها در IndexedDB (فقط در مرورگر همین دستگاه؛ به GitHub فرستاده نمی‌شوند)
const DB = 'pbh-admin';
const STORE = 'drafts';

const open = () =>
  new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });

const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await open();
  return new Promise<T>((res, rej) => {
    const t = db.transaction(STORE, mode);
    const rq = fn(t.objectStore(STORE));
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
};

export interface Draft {
  id: string;
  kind: 'article' | 'roadmap' | 'library';
  title: string;
  updatedAt: number;
  data: Record<string, unknown>;
}

export const putDraft = (d: Draft) => tx('readwrite', (s) => s.put(d));
export const getDraft = (id: string) => tx<Draft | undefined>('readonly', (s) => s.get(id));
export const deleteDraft = (id: string) => tx('readwrite', (s) => s.delete(id));
export const listDrafts = async () => ((await tx<Draft[]>('readonly', (s) => s.getAll())) ?? []).sort((a, b) => b.updatedAt - a.updatedAt);
