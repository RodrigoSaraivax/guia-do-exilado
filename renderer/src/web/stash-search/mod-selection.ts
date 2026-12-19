// The choices of one Tablets/Relics/Bases search; pure so the tests can load it without Angular.
import type { ModMode } from './mod-regex';
import type { SavedModSel } from '../background/models';

export type ModKind = 'tablet' | 'relic' | 'base';
export type RegexCategory = 'vendor' | 'maps' | ModKind;

export interface ModSelection {
  cls: string;
  bases: string[];
  attr: string;
  rarity: string[];
  mods: Record<string, number>;
  mode: ModMode;
  // Tablets: uses remaining; bases: item level; 0 = off.
  minUses: number;
  minItemLevel: number;
  // Bases: every equipment modifier can be picked, not only the class's.
  allMods: boolean;
  // Mod keys the item must not have (never also in `mods`).
  avoid: string[];
  // Mode "atleast": how many of the wanted mods.
  needN: number;
}

// "all" by default: "any" made the trade search bring items with only one of the wanted mods.
export const emptySelection = (cls = 'rings', allMods = false): ModSelection => ({
  cls,
  bases: [],
  attr: '',
  rarity: [],
  mods: {},
  mode: 'all',
  minUses: 0,
  minItemLevel: 0,
  allMods,
  avoid: [],
  needN: 2,
});

// A saved search from before avoid/needN (or from an import) gets the defaults; its own mode is kept.
export function selectionFromSaved(sel: SavedModSel): ModSelection {
  const base = emptySelection(sel.cls);
  const avoid = (sel.avoid ?? []).filter((k) => !Object.hasOwn(sel.mods, k));
  return { ...base, ...sel, allMods: !!sel.allMods, avoid, needN: sel.needN && sel.needN >= 1 ? Math.floor(sel.needN) : base.needN };
}

// Picks that cannot roll on the chosen types are removed, not hidden: a hidden pick would still change the search.
export function pruneSelection(sel: ModSelection, possibleKeys: Iterable<string>): ModSelection {
  const keep = new Set(possibleKeys);
  const mods = Object.fromEntries(Object.entries(sel.mods).filter(([k]) => keep.has(k)));
  const avoid = sel.avoid.filter((k) => keep.has(k));
  if (Object.keys(mods).length === Object.keys(sel.mods).length && avoid.length === sel.avoid.length) return sel;
  return { ...sel, mods, avoid };
}
