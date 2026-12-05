// چیدمان قطعی مسیر: ستون اصلی در مرکز، شاخه‌ها به دو طرف (در RTL اولین شاخه سمت راست). خالص و بدون وابستگی.
import type { RmNode, NodeKind } from './schema';

export interface Placed {
  id: string;
  level: 0 | 1;
  x: number;
  y: number;
  w: number;
  h: number;
  side: 'center' | 'left' | 'right';
  parent?: string;
  kind: NodeKind;
  node: RmNode;
}
export interface Edge {
  from: string;
  to: string;
  d: string;
  kind: NodeKind;
}
export interface Layout {
  width: number;
  height: number;
  items: Placed[];
  edges: Edge[];
}

export const DIM = { W: 1000, spineW: 280, spineH: 64, childW: 232, childH: 56, gapY: 40, childGap: 14, sideGap: 64, pad: 24 };

export function layoutRoadmap(nodes: RmNode[], dir: 'rtl' | 'ltr' = 'rtl'): Layout {
  const { W, spineW, spineH, childW, childH, gapY, childGap, sideGap, pad } = DIM;
  const cx = W / 2;
  const items: Placed[] = [];
  const edges: Edge[] = [];
  let y = pad;
  const first: 'left' | 'right' = dir === 'rtl' ? 'right' : 'left';
  const second = first === 'right' ? 'left' : 'right';
  const spine: Placed[] = [];

  for (const n of nodes) {
    const kids = n.children ?? [];
    const sideOf = (i: number) => (i % 2 === 0 ? first : second);
    const cnt = { left: 0, right: 0 } as Record<'left' | 'right', number>;
    kids.forEach((_, i) => cnt[sideOf(i)]++);
    const colH = (c: number) => (c ? c * childH + (c - 1) * childGap : 0);
    const slotH = Math.max(spineH, colH(cnt.left), colH(cnt.right));
    const sp: Placed = { id: n.id, level: 0, x: cx - spineW / 2, y: y + (slotH - spineH) / 2, w: spineW, h: spineH, side: 'center', kind: 'core', node: n };
    items.push(sp);
    spine.push(sp);
    const tops = { left: y + (slotH - colH(cnt.left)) / 2, right: y + (slotH - colH(cnt.right)) / 2 };
    const used = { left: 0, right: 0 };
    kids.forEach((k, i) => {
      const side = sideOf(i);
      const cy = tops[side] + used[side] * (childH + childGap);
      used[side]++;
      const x = side === 'right' ? cx + spineW / 2 + sideGap : cx - spineW / 2 - sideGap - childW;
      const kind: NodeKind = k.kind ?? 'optional';
      items.push({ id: k.id, level: 1, x, y: cy, w: childW, h: childH, side, parent: n.id, kind, node: k });
      const x1 = side === 'right' ? cx + spineW / 2 : cx - spineW / 2;
      const y1 = sp.y + spineH / 2;
      const x2 = side === 'right' ? x : x + childW;
      const y2 = cy + childH / 2;
      const dx = (sideGap * 0.55) * (side === 'right' ? 1 : -1);
      edges.push({ from: n.id, to: k.id, kind, d: `M${x1} ${y1} C${x1 + dx} ${y1} ${x2 - dx} ${y2} ${x2} ${y2}` });
    });
    y += slotH + gapY;
  }
  for (let i = 0; i < spine.length - 1; i++) {
    const a = spine[i];
    const b = spine[i + 1];
    edges.push({ from: a.id, to: b.id, kind: 'core', d: `M${cx} ${a.y + a.h} L${cx} ${b.y}` });
  }
  return { width: W, height: Math.max(y - gapY + pad, 200), items, edges };
}
