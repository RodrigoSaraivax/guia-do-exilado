// Pure helpers of the Net worth tab (totals per tab and type, chart points); values in Divine.
import type { PatrimonyItem } from '../../../../ipc/types';

export const ACCOUNT_RE = /^[^#\s][^#]{1,40}#\d{4}$/;
export const UNPRICED = 'none';

export interface TabRow {
  name: string;
  icon: string;
  items: number;
  unpriced: number;
  value: number;
  on: boolean;
}

export interface KindChip {
  id: string;
  value: number;
  count: number;
}

export const kindGroup = (it: PatrimonyItem): string => (it.price == null ? UNPRICED : it.kind || UNPRICED);
export const itemTotal = (it: PatrimonyItem): number => (it.price == null ? 0 : it.price * it.qty);

export function tabRows(items: readonly PatrimonyItem[], off: readonly string[], iconOf: (it: PatrimonyItem) => string = (it) => it.icon): TabRow[] {
  const skip = new Set(off);
  const map = new Map<string, TabRow & { best: number }>();
  for (const it of items) {
    let t = map.get(it.tab);
    if (!t) map.set(it.tab, (t = { name: it.tab, icon: '', items: 0, unpriced: 0, value: 0, on: !skip.has(it.tab), best: -1 }));
    t.items += 1;
    if (it.price == null) t.unpriced += 1;
    const v = itemTotal(it);
    t.value += v;
    // The tab shows the picture of its most valuable item.
    const icon = v > t.best ? iconOf(it) : '';
    if (icon) {
      t.best = v;
      t.icon = icon;
    }
  }
  return [...map.values()].map(({ best: _best, ...t }) => t).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
}

export function chips(items: readonly PatrimonyItem[], off: readonly string[]): { total: number; unpriced: number; kinds: KindChip[] } {
  const skip = new Set(off);
  const map = new Map<string, KindChip>();
  let total = 0;
  let unpriced = 0;
  for (const it of items) {
    if (skip.has(it.tab)) continue;
    const id = kindGroup(it);
    if (id === UNPRICED) {
      unpriced += 1;
      continue;
    }
    const v = itemTotal(it);
    total += v;
    const c = map.get(id) ?? { id, value: 0, count: 0 };
    c.value += v;
    c.count += 1;
    map.set(id, c);
  }
  return { total, unpriced, kinds: [...map.values()].sort((a, b) => b.value - a.value) };
}

// Polyline points in a 400 x 58 box (one point per update).
export function sparkPoints(values: readonly number[], w = 400, h = 58, pad = 4): string {
  if (values.length < 2) return '';
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  return values.map((v, i) => `${Math.round((i / (values.length - 1)) * w)},${Math.round(h - pad - ((v - min) / span) * (h - 2 * pad))}`).join(' ');
}

// A type filter whose items all went away (tab unchecked, no unpriced left) falls back to all.
export function activeKind(kind: string, sums: { unpriced: number; kinds: readonly KindChip[] }): string {
  if (!kind) return '';
  if (kind === UNPRICED) return sums.unpriced > 0 ? kind : '';
  return sums.kinds.some((c) => c.id === kind) ? kind : '';
}
