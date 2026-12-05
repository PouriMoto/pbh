import { tokens } from './text';

export interface Hit<T> {
  item: T;
  score: number;
}

/** BM25 ساده روی هر نوع سند؛ `text` متن قابل جست‌وجوی سند را می‌دهد */
export class Bm25<T> {
  private tfs: Map<string, number>[] = [];
  private lens: number[] = [];
  private df = new Map<string, number>();
  private avg = 0;
  constructor(
    private items: T[],
    text: (x: T) => string,
    private k1 = 1.5,
    private b = 0.75
  ) {
    for (const it of items) {
      const tf = new Map<string, number>();
      const ts = tokens(text(it));
      for (const t of ts) tf.set(t, (tf.get(t) ?? 0) + 1);
      for (const t of tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
      this.tfs.push(tf);
      this.lens.push(ts.length);
    }
    this.avg = this.lens.reduce((a, b2) => a + b2, 0) / (this.lens.length || 1) || 1;
  }
  search(query: string, k = 3): Hit<T>[] {
    const q = [...new Set(tokens(query))];
    const n = this.items.length;
    const hits: Hit<T>[] = [];
    this.items.forEach((item, i) => {
      let score = 0;
      for (const t of q) {
        const f = this.tfs[i].get(t);
        if (!f) continue;
        const df = this.df.get(t) ?? 0;
        const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
        score += (idf * f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * this.lens[i]) / this.avg));
      }
      if (score > 0) hits.push({ item, score });
    });
    return hits.sort((a, b2) => b2.score - a.score).slice(0, k);
  }
}
