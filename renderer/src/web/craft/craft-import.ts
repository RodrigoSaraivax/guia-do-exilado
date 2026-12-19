import type { ItemMod, ModPart, ParsedItem } from '../../parser/item-parser';
import { defaultSockets, newUid, rareCap, tierMap, tierOf, variantOf } from './craft-engine';
import type { CraftClassData, CraftItem, CraftMod, CraftRow, Rarity } from './craft-types';

const RANGE = /\(([+-]?\d+(?:\.\d+)?)[—–-]([+-]?\d+(?:\.\d+)?)\)/g;
const RARITY: Record<string, Rarity> = { Normal: 'normal', Magic: 'magic', Rare: 'rare' };

export interface ImportResult {
  item: CraftItem;
  // Explicit modifiers that matched no row of this class (left out of the item).
  missed: number;
}

// Classes that may hold this base: same item class title, or the base itself for jewels ("Ruby").
export function importCandidates(p: Pick<ParsedItem, 'itemClass' | 'base'>, classes: { slug: string; title: { en: string } }[]): string[] {
  const cls = p.itemClass.trim().toLowerCase();
  const base = p.base.trim().toLowerCase();
  return classes.filter((c) => c.title.en.toLowerCase() === cls || c.title.en.toLowerCase() === base).map((c) => c.slug);
}

export const canImport = (p: ParsedItem): boolean => !!RARITY[p.rarity] && !!p.base;

const partText = (p: ModPart): string => p.text ?? p.shown ?? String(p.value ?? '');
const lineKey = (m: ItemMod): string => m.lines.map((l) => l.map(partText).join('')).join('\n').replace(/\d+(?:\.\d+)?/g, '#');
const rolled = (m: ItemMod): number[] => m.lines.flat().filter((p) => p.min !== undefined && p.value !== undefined).map((p) => p.value!);

function fits(row: CraftRow, vals: number[]): boolean {
  const rs = [...row.en.matchAll(RANGE)].map((x) => [Number(x[1]), Number(x[2])]);
  if (!rs.length || rs.length !== vals.length) return false;
  return rs.every(([a, b], i) => vals[i] >= Math.min(a, b) && vals[i] <= Math.max(a, b));
}

// Prefers a row whose ranges hold the rolled values in any source, then falls back to the first source with that line.
function pickRow(m: ItemMod, data: CraftClassData, ilvl: number, tm: Map<string, number>): CraftRow | null {
  const gen = m.kind === 'prefix' ? 1 : m.kind === 'suffix' ? 2 : 0;
  if (!gen) return null;
  const key = lineKey(m);
  const sources = m.origin === 'desecrated' ? [data.desecrated, data.mods] : m.origin === 'essence' || m.origin === 'crafted' ? [data.essences, data.mods] : [data.mods, data.desecrated, data.essences, ...(data.sources ?? []).map((s) => s.rows)];
  const vals = rolled(m);
  const lists = sources.map((list) => list.filter((r) => r.gen === gen && variantOf(r) === key)).filter((rows) => rows.length);
  for (const rows of lists) {
    const hit = rows.find((r) => m.tier && tierOf(tm, r) === m.tier && fits(r, vals)) ?? rows.find((r) => fits(r, vals));
    if (hit) return hit;
  }
  const rows = lists[0];
  if (!rows) return null;
  return rows.find((r) => m.tier && tierOf(tm, r) === m.tier) ?? [...rows].filter((r) => r.lvl <= ilvl).sort((a, b) => b.lvl - a.lvl)[0] ?? rows[0];
}

// The game allows one fractured and one desecrated modifier: a second one is kept as a normal modifier.
function toMod(m: ItemMod, row: CraftRow, mods: CraftMod[]): CraftMod {
  const vals = rolled(m);
  const ranges = [...row.en.matchAll(RANGE)];
  const desecrated = m.origin === 'desecrated' && !mods.some((x) => x.src === 'desecrated');
  const src: CraftMod['src'] = desecrated ? 'desecrated' : m.origin === 'essence' || m.origin === 'crafted' ? 'essence' : 'explicit';
  return {
    uid: newUid(),
    row,
    vals: vals.length === ranges.length ? vals : ranges.map((x) => Math.round((Number(x[1]) + Number(x[2])) / 2)),
    src,
    fractured: m.origin === 'fractured' && !desecrated && !mods.some((x) => x.fractured),
  };
}

// Builds the simulator item from a copied item: base, item level, rarity, sockets and every modifier found in the class data.
export function importItem(p: ParsedItem, data: CraftClassData): ImportResult | null {
  const base = data.bases.find((b) => b.name === p.base);
  const rarity = RARITY[p.rarity];
  if (!base || !rarity) return null;
  const ilvl = p.itemLevel ?? 82;
  const tm = tierMap(data);
  const cap = rareCap(data);
  const mods: CraftMod[] = [];
  let missed = 0;
  for (const m of p.mods) {
    if (m.kind !== 'prefix' && m.kind !== 'suffix') continue;
    const row = pickRow(m, data, ilvl, tm);
    // Never more modifiers on a side than a rare item holds.
    if (!row || mods.some((x) => x.row.fam === row.fam) || mods.filter((x) => x.row.gen === row.gen).length >= cap) {
      missed++;
      continue;
    }
    mods.push(toMod(m, row, mods));
  }
  const sockets = Math.max((p.sockets ?? '').split(/\s+/).filter(Boolean).length, 0) || defaultSockets(data);
  const magicFits = mods.length <= 2 && ([1, 2] as const).every((g) => mods.filter((x) => x.row.gen === g).length <= 1);
  return {
    item: { slug: data.slug, base, ilvl, rarity: rarity === 'magic' && !magicFits ? 'rare' : rarity, mods, sockets, socketed: [], cap, corrupted: p.corrupted || undefined, sanctified: p.sanctified || undefined },
    missed,
  };
}
