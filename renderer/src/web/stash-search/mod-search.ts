// One saved search (ModSelection) makes the stash regex here and the trade search in mod-trade.ts. Tests: npm run test:mod-search.
import { BASE_CLASSES } from './base-classes';
import { type ModLang, type ModSearch, type ModTokens, type RegexBase, type RegexModData, type StatLine, buildModSearch, numberAtLeast, statLines } from './mod-regex';
import type { ModKind, ModSelection } from './mod-selection';
import { VENDOR_GROUPS, type VendorOption, optPattern } from './vendor-regex';

export const MOD_RARITIES: Record<ModKind, string[]> = { tablet: ['rare', 'magic', 'normal'], relic: [], base: ['rare', 'magic', 'normal'] };

export function rarityOptions(kind: ModKind): VendorOption[] {
  const group = VENDOR_GROUPS.find((g) => g.id === 'rarity');
  return MOD_RARITIES[kind].map((id) => group?.options.find((o) => o.id === id)).filter((o): o is VendorOption => !!o);
}

export function chosenBases(data: RegexModData, sel: ModSelection): RegexBase[] {
  return data.bases.filter((b) => sel.bases.includes(b.en));
}

// Lines that can roll on the chosen types (all of them when no type); `all` = every equipment's lines (bases "all mods").
export function possibleLines(data: RegexModData, sel: ModSelection, all = false): StatLine[] {
  const lines = statLines(data);
  if (all) return lines;
  const subs = new Set(chosenBases(data, sel).map((b) => b.sub).filter(Boolean));
  if (!subs.size && sel.attr) subs.add(sel.attr);
  return lines.filter((l) => !subs.size || !l.subs.length || l.subs.some((s) => subs.has(s)));
}

// Mode "1 of each" with picks on one side only would be a plain "any of these".
export function needsBothSides(sel: ModSelection, picked: readonly StatLine[]): boolean {
  return sel.mode === 'affix' && picked.length > 0 && !(picked.some((l) => l.gen === 1) && picked.some((l) => l.gen === 2));
}

const EMPTY: ModSearch = { text: '', over: false, cut: [] };

export interface SelectionSearchInput {
  kind: ModKind;
  sel: ModSelection;
  // For bases with "all mods": the merged data; tokens must come from the same data.
  data: RegexModData;
  tokens: ModTokens;
  lang: ModLang;
  all?: boolean;
}

export function selectionSearch(i: SelectionSearchInput): ModSearch {
  const { kind, sel, data, tokens, lang } = i;
  const required: string[] = [];
  const bases = chosenBases(data, sel);
  if (bases.length) required.push(bases.map((b) => tokens.base(b.en)).join('|'));
  // A base token is only unique inside its class ("gold" is also in other items), so the class always goes along.
  if (kind === 'base') {
    const cls = BASE_CLASSES.find((c) => c.id === sel.cls);
    if (cls) required.push(optPattern(cls, lang));
  }
  required.push(rarityOptions(kind).filter((r) => sel.rarity.includes(r.id)).map((r) => optPattern(r, lang)).join('|'));
  if (kind === 'tablet' && sel.minUses > 0) required.push(lang === 'pt' ? `restam ${numberAtLeast(sel.minUses)} util` : `${numberAtLeast(sel.minUses)} uses rem`);
  if (kind === 'base' && sel.minItemLevel > 0) required.push(`${lang === 'pt' ? 'do item: ' : 'm level: '}${numberAtLeast(sel.minItemLevel)}`);
  const possible = possibleLines(data, sel, i.all);
  const byKey = new Map(possible.map((l) => [l.key, l]));
  // Pick order (insertion order of `mods`) decides what is cut first past the limit.
  const pickedLines = Object.keys(sel.mods).flatMap((k) => byKey.get(k) ?? []);
  if (needsBothSides(sel, pickedLines)) return EMPTY;
  const avoid = (sel.avoid ?? []).filter((k) => byKey.has(k) && !Object.hasOwn(sel.mods, k));
  const picked = pickedLines.map((l) => ({ key: l.key, gen: l.gen, min: sel.mods[l.key] }));
  // A class alone (nothing chosen) is not worth a search.
  const something = picked.length || avoid.length || bases.length || sel.rarity.length || sel.minUses || sel.minItemLevel;
  return something ? buildModSearch({ required, picked, mode: sel.mode, avoid }, tokens) : EMPTY;
}
