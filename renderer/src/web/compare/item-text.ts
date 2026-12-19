// Display only: the comparison itself always uses the full text.

type ModKind = 'explicit' | 'implicit' | 'enchant' | 'rune' | 'fractured' | 'desecrated' | 'crafted';

export interface ItemTextView {
  name: string;
  base: string;
  rarity: string;
  props: { label: string; value: string }[];
  mods: { text: string; kind: ModKind }[];
  flags: string[];
}

const SEPARATOR = /^-{4,}$/;
const RARITY = /^(Rarity|Raridade):\s*/i;
const ITEM_CLASS = /^(Item Class|Classe do Item):/i;
const RARITY_PT: Record<string, string> = { raro: 'rare', 'mágico': 'magic', 'único': 'unique', normal: 'normal' };
const PROP_LINE = /^([^:]{2,40}):\s*(.+)$/;
const SKIP_PROP = /^(Item Class|Rarity|Requires|Requirements|Level|Str|Dex|Int|Sockets|Stack Size|Note|Requisitos|Requer|N[ií]vel(?! do Item)|Encaixes|Tamanho da Pilha|Nota)\b/i;
const MAX_PROPS = 4;
const MOD_HEADER = /^\{.*\}$/;
const LINE_TAG = /\s*\((implicit|rune|enchant|crafted|fractured|desecrated)\)$/i;
// Same test as the item parser: a block without mod headers is mods only if every line has a number or a tag; else it is lore.
const isLore = (b: string[]) => !b.some((l) => MOD_HEADER.test(l)) && !b.every((l) => /\d/.test(l) || LINE_TAG.test(l));
// The range is for crafters; the card shows the rolled value.
const VALUE_RANGE = /(\d)\([+-]?\d+(?:\.\d+)?(?:[-–][+-]?\d+(?:\.\d+)?)?\)/g;
const FLAG_LINE = /^(Corrupted|Sanctified|Mirrored|Unidentified|Fractured Item|Split|Corrompido|Santificado|Espelhado|N[ãa]o Identificado|Item Fraturado|Item Rompido|Dividido)$/i;
// Order matters: "quarterstaff" before "staff", "crossbow" before "bow".
const WEAPON_WORDS = ['crossbow', 'bow', 'wand', 'sceptre', 'quarterstaff', 'staff', 'mace', 'axe', 'spear', 'claw', 'dagger', 'flail', 'quiver', 'focus', 'buckler', 'shield', 'targe'];
const WEAPON_ICON: Record<string, string> = { quarterstaff: 'qstaff', shield: 'buckler', targe: 'buckler' };
const SLOT_ICON: Record<string, string> = { Helmet: 'helmet', 'Body Armour': 'armour', Gloves: 'glove', Boots: 'boot', Amulet: 'amuletIc', Belt: 'belt' };

function blocks(raw: string): string[][] {
  const out: string[][] = [[]];
  for (const line of raw.replace(/\r/g, '').split('\n')) {
    const t = line.trim();
    if (SEPARATOR.test(t)) out.push([]);
    else if (t) out[out.length - 1].push(t);
  }
  return out.filter((b) => b.length);
}

export function readItemText(raw: string): ItemTextView | null {
  const all = blocks(raw);
  const head = all[0] ?? [];
  const rarityLine = head.find((l) => RARITY.test(l));
  if (!rarityLine) return null;
  const word = rarityLine.replace(RARITY, '').toLowerCase();
  const rarity = RARITY_PT[word] ?? word;
  const names = head.filter((l) => !RARITY.test(l) && !ITEM_CLASS.test(l));
  const props: ItemTextView['props'] = [];
  const mods: ItemTextView['mods'] = [];
  const flags: string[] = [];
  for (const b of all.slice(1)) {
    if (b.every((l) => FLAG_LINE.test(l))) {
      flags.push(...b);
      continue;
    }
    const isProps = b.every((l) => PROP_LINE.test(l) || /^(Requires|Requer)\b/i.test(l));
    if (!isProps) {
      if (!isLore(b)) mods.push(...modLines(b));
      continue;
    }
    for (const l of b) {
      const m = PROP_LINE.exec(l);
      if (m && !SKIP_PROP.test(m[1]) && props.length < MAX_PROPS) props.push({ label: m[1], value: m[2].replace(/\s*\((?:augmented|aumentad[oa])\)/i, '') });
    }
  }
  return { name: names[0] ?? '', base: names[1] ?? '', rarity, props, mods, flags };
}

function headerKind(header: string): ModKind {
  if (/fractured|fraturad|rompid/i.test(header)) return 'fractured';
  if (/desecrated|profanad/i.test(header)) return 'desecrated';
  if (/crafted|master|criad|criou/i.test(header)) return 'crafted';
  if (/implicit|impl[ií]cit/i.test(header)) return 'implicit';
  return 'explicit';
}

function modLines(block: string[]): ItemTextView['mods'] {
  const out: ItemTextView['mods'] = [];
  let kind: ModKind = 'explicit';
  for (const line of block) {
    if (MOD_HEADER.test(line)) {
      kind = headerKind(line);
      continue;
    }
    const tag = LINE_TAG.exec(line)?.[1]?.toLowerCase() as ModKind | undefined;
    out.push({ text: line.replace(LINE_TAG, '').replace(VALUE_RANGE, '$1'), kind: tag ?? kind });
  }
  return out;
}

// Weapons by base name, since a bow and a sceptre share "Weapon 1".
export function slotIcon(pobSlot: string, base: string): string {
  if (/^Weapon/.test(pobSlot)) {
    const b = base.toLowerCase();
    const hit = WEAPON_WORDS.find((w) => b.includes(w));
    return hit ? (WEAPON_ICON[hit] ?? hit) : 'sword';
  }
  if (SLOT_ICON[pobSlot]) return SLOT_ICON[pobSlot];
  return /^Ring/.test(pobSlot) ? 'ringIc' : 'gem';
}
