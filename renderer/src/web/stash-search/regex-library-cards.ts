// Turns a saved search into what its card in the saved-searches view shows.
import type { SavedModSel, SavedString, SavedVendorSel } from '../background/models';
import { BASE_CLASSES } from './base-classes';
import { type ModLang, type RegexModData, statLines } from './mod-regex';
import { rarityOptions } from './mod-search';
import type { ModKind } from './mod-selection';
import { CLASS_ICON, savedIcon } from './regex';
import { isModSel } from './saved-sel';
import { MOVE_SPEED_NAME, VENDOR_CLASSES, VENDOR_GROUPS } from './vendor-regex';

interface LibChip {
  // b = base/type/rarity/uses, w = wanted, x = avoided.
  type: 'b' | 'w' | 'x';
  text: string;
}

export interface LibCard {
  s: SavedString;
  icon: string;
  cat: string;
  chips: LibChip[];
  more: number;
  rx: string;
  // Has the Create choices: the edit button (and trade, for the mod kinds) can rebuild it.
  editable: boolean;
  tradeable: boolean;
}

export interface CardDeps {
  lang: ModLang;
  t: (key: string, params?: Record<string, string | number>) => string;
  // Null while the file loads (the keys are shown meanwhile).
  data: (fileId: string) => RegexModData | null;
  selOf: (s: SavedString) => SavedString['sel'];
}

const MAX_CHIPS = 8;
const KIND_ICON: Record<ModKind, string> = { tablet: 'layers', relic: 'gem', base: 'shield' };

const pick = (o: { en: string; pt: string }, lang: ModLang): string => (lang === 'pt' ? o.pt : o.en);

// Mod lines start with the number ("#% increased ..."): the rest is what tells them apart on a small chip.
export const shortLine = (line: string): string => line.replace(/^[+-]?#%?\s*/, '').replace(/^./, (c) => c.toUpperCase());

const typeName = (name: string): string =>
  name.replace(/^Relíquia: |^Tábua (de |do |da )?| (Tablet|Relic)$/g, '').replace(/^./, (c) => c.toUpperCase());

function modChips(kind: ModKind, sel: SavedModSel, d: CardDeps): LibChip[] {
  const data = d.data(kind === 'base' ? sel.cls : kind);
  const lines = new Map(data ? statLines(data).map((l) => [l.key, pick(l, d.lang)]) : []);
  const lineName = (key: string): string => shortLine(lines.get(key) ?? key);
  const bases = (data?.bases ?? []).filter((b) => sel.bases.includes(b.en)).map((b) => (kind === 'base' ? pick(b, d.lang) : typeName(pick(b, d.lang))));
  if (!data) bases.push(...sel.bases);
  if (!bases.length && kind === 'base') {
    const cls = BASE_CLASSES.find((c) => c.id === sel.cls);
    if (cls) bases.push(pick(cls, d.lang));
  }
  const rarity = rarityOptions(kind).filter((r) => sel.rarity.includes(r.id)).map((r) => pick(r, d.lang));
  return [
    ...[...bases, ...rarity].map((text): LibChip => ({ type: 'b', text })),
    ...(sel.minUses ? [{ type: 'b' as const, text: d.t('regex.sum.uses', { n: sel.minUses }) }] : []),
    ...(sel.minItemLevel ? [{ type: 'b' as const, text: d.t('rxl.chip.ilvl', { n: sel.minItemLevel }) }] : []),
    ...Object.entries(sel.mods).map(([k, min]): LibChip => ({ type: 'w', text: min ? `${lineName(k)} ≥ ${min}` : lineName(k) })),
    ...(sel.avoid ?? []).map((k): LibChip => ({ type: 'x', text: lineName(k) })),
  ];
}

function vendorChips(sel: SavedVendorSel, d: CardDeps): LibChip[] {
  const classes = VENDOR_CLASSES.flatMap((g) => g.options).filter((o) => sel.classes.includes(o.id));
  const chips: LibChip[] = classes.map((o) => ({ type: 'b', text: pick(o, d.lang) }));
  for (const g of VENDOR_GROUPS) {
    for (const o of g.options) {
      if (sel.options.includes(`${g.id}:${o.id}`)) chips.push({ type: g.id === 'rarity' ? 'b' : 'w', text: pick(o, d.lang) });
    }
  }
  if (sel.moveSpeed) chips.push({ type: 'w', text: `${pick(MOVE_SPEED_NAME, d.lang)} ≥ ${sel.moveSpeed}` });
  if (sel.minItemLevel) chips.push({ type: 'b', text: d.t('rxl.chip.ilvl', { n: sel.minItemLevel }) });
  if (sel.maxReqLevel) chips.push({ type: 'b', text: d.t('rxl.chip.req', { n: sel.maxReqLevel }) });
  return chips;
}

function cardIcon(s: SavedString, sel: SavedString['sel']): string {
  if (s.kind === 'base' && sel && isModSel(sel)) return CLASS_ICON[sel.cls] || KIND_ICON.base;
  if (s.kind) return KIND_ICON[s.kind];
  if (sel && !isModSel(sel)) return CLASS_ICON[sel.classes[0] ?? ''] || 'swords';
  return savedIcon(s.name);
}

export function libCard(s: SavedString, d: CardDeps): LibCard {
  const sel = d.selOf(s);
  const mod = !!s.kind && !!sel && isModSel(sel);
  const chips = !sel ? [] : s.kind && isModSel(sel) ? modChips(s.kind, sel, d) : !isModSel(sel) ? vendorChips(sel, d) : [];
  const cat = d.t('regex.cat.' + (s.kind ?? 'vendor'));
  return {
    s,
    icon: cardIcon(s, sel),
    cat: s.category && s.category !== cat ? `${cat} · ${s.category}` : cat,
    chips: chips.slice(0, MAX_CHIPS),
    more: Math.max(0, chips.length - MAX_CHIPS),
    rx: s.variants[0] ?? '',
    editable: !!sel && (mod || (!s.kind && !isModSel(sel))),
    tradeable: mod,
  };
}
