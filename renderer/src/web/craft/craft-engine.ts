import type { Action, ApplyResult, CraftClassData, CraftItem, CraftMod, CraftRow, Material, Omen, Rarity } from './craft-types';

// PoE2 craft rules (patch 1.0). Pure functions.

const MAX_PER_SIDE: Record<Rarity, number> = { normal: 0, magic: 1, rare: 3 };
// Jewels hold up to 4 modifiers (2 prefixes + 2 suffixes).
const JEWEL_RARE_PER_SIDE = 2;

export const rareCap = (data: CraftClassData): number => (data.group === 'jewel' ? JEWEL_RARE_PER_SIDE : MAX_PER_SIDE.rare);

// +1 suffix allowed; Limited to 1, cannot leave the socket.
export const SERLE_FAM = 'SerlesTriumph';
// +1 crafted modifier allowed; Limited to 1, socket-bound.
export const ASTRID_FAM = 'AstridsCreativity';
export const isBound = (s: { fam: string }): boolean => s.fam === SERLE_FAM || s.fam === ASTRID_FAM;

export const essenceMax = (item: CraftItem): number => 1 + ((item.socketed ?? []).some((s) => s.fam === ASTRID_FAM) ? 1 : 0);

// Base implicits (Dusk Ring, Twisted Amulet...) and augments (Serle's Triumph) read "+1 Prefix Modifier allowed".
export function sideBonus(item: CraftItem, gen: 1 | 2): number {
  const lines = [...(item.base?.implicit ?? []), ...(item.socketed ?? []).map((s) => s.en)];
  let n = 0;
  for (const line of lines) for (const m of line.matchAll(/([+-]\d+) (Prefix|Suffix) Modifiers? allowed/gi)) if ((m[2].toLowerCase() === 'prefix') === (gen === 1)) n += Number(m[1]);
  return n;
}

// The shift applies to the rare cap; a magic item only loses its slot when the rare cap reaches 0 (not confirmed in game).
export const sideMax = (item: CraftItem, gen: 1 | 2, rarity: Rarity = item.rarity): number => {
  const rare = Math.max(0, (item.cap ?? MAX_PER_SIDE.rare) + sideBonus(item, gen));
  return rarity === 'rare' ? rare : Math.min(MAX_PER_SIDE[rarity], rare);
};

export const totalMax = (item: CraftItem): number => sideMax(item, 1, 'rare') + sideMax(item, 2, 'rare');

const PUTREFACTION_MAX = 6;

const orb = (id: string, action: Action, name: string, g = 0, p = 0): Material[] => {
  const list: Material[] = [{ id, action, name, minLvl: 0, tier: 'normal' }];
  if (g || p) {
    list.push({ id: id + ':greater', action, name: 'Greater ' + name.replace(/^Orb of /, 'Orb of '), minLvl: g, tier: 'greater' });
    list.push({ id: id + ':perfect', action, name: 'Perfect ' + name, minLvl: p, tier: 'perfect' });
  }
  return list;
};

export const CURRENCIES: Material[] = [
  ...orb('transmute', 'transmute', 'Orb of Transmutation', 44, 70),
  ...orb('augment', 'augment', 'Orb of Augmentation', 44, 70),
  ...orb('regal', 'regal', 'Regal Orb', 35, 50),
  ...orb('alchemy', 'alchemy', 'Orb of Alchemy'),
  ...orb('chaos', 'chaos', 'Chaos Orb', 35, 50),
  ...orb('exalt', 'exalt', 'Exalted Orb', 35, 50),
  ...orb('annul', 'annul', 'Orb of Annulment'),
  ...orb('divine', 'divine', 'Divine Orb'),
  ...orb('fracture', 'fracture', 'Fracturing Orb'),
];

// Homogenising Exaltation and Coronation stopped dropping in 0.4 (still listed in the data).
export const OMENS: Omen[] = [
  { id: 'om-sin-alch', name: 'Omen of Sinistral Alchemy', effect: 'sinistral', actions: ['alchemy'] },
  { id: 'om-dex-alch', name: 'Omen of Dextral Alchemy', effect: 'dextral', actions: ['alchemy'] },
  { id: 'om-sin-coro', name: 'Omen of Sinistral Coronation', effect: 'sinistral', actions: ['regal'] },
  { id: 'om-dex-coro', name: 'Omen of Dextral Coronation', effect: 'dextral', actions: ['regal'] },
  { id: 'om-sin-eras', name: 'Omen of Sinistral Erasure', effect: 'sinistral', actions: ['chaos'] },
  { id: 'om-dex-eras', name: 'Omen of Dextral Erasure', effect: 'dextral', actions: ['chaos'] },
  { id: 'om-whit', name: 'Omen of Whittling', effect: 'whittling', actions: ['chaos'] },
  { id: 'om-sin-exal', name: 'Omen of Sinistral Exaltation', effect: 'sinistral', actions: ['exalt'] },
  { id: 'om-dex-exal', name: 'Omen of Dextral Exaltation', effect: 'dextral', actions: ['exalt'] },
  { id: 'om-gr-exal', name: 'Omen of Greater Exaltation', effect: 'greater', actions: ['exalt'] },
  { id: 'om-sin-ann', name: 'Omen of Sinistral Annulment', effect: 'sinistral', actions: ['annul'] },
  { id: 'om-dex-ann', name: 'Omen of Dextral Annulment', effect: 'dextral', actions: ['annul'] },
  { id: 'om-gr-ann', name: 'Omen of Greater Annulment', effect: 'greater', actions: ['annul'] },
  { id: 'om-sin-crys', name: 'Omen of Sinistral Crystallisation', effect: 'sinistral', actions: ['essence'] },
  { id: 'om-dex-crys', name: 'Omen of Dextral Crystallisation', effect: 'dextral', actions: ['essence'] },
  { id: 'om-sanct', name: 'Omen of Sanctification', effect: 'sanctify', actions: ['divine'] },
  { id: 'om-light', name: 'Omen of Light', effect: 'light', actions: ['annul'] },
  { id: 'om-sin-necro', name: 'Omen of Sinistral Necromancy', effect: 'sinistral', actions: ['desecrate'] },
  { id: 'om-dex-necro', name: 'Omen of Dextral Necromancy', effect: 'dextral', actions: ['desecrate'] },
  { id: 'om-putre', name: 'Omen of Putrefaction', effect: 'putrefaction', actions: ['desecrate'] },
  { id: 'om-black', name: 'Omen of the Blackblooded', effect: 'kurgal', actions: ['desecrate'] },
  { id: 'om-liege', name: 'Omen of the Liege', effect: 'amanamu', actions: ['desecrate'] },
  { id: 'om-sover', name: 'Omen of the Sovereign', effect: 'ulaman', actions: ['desecrate'] },
  { id: 'om-echoes', name: 'Omen of Abyssal Echoes', effect: 'echoes', actions: ['reveal'] },
];

// Bone per class, from the PoE2DB bone pages: weapon or quiver = Jawbone, armour = Rib, amulet/ring/belt = Collarbone, jewel = Cranium (Preserved only).
export function boneMaterials(data: CraftClassData): Material[] {
  // Classes without Abyss-only modifiers (Sceptres, Traps) still take bones: the reveal draws the base's normal modifiers.
  if (data.group === 'jewel') return [{ id: 'desecrate:Preserved Cranium', action: 'desecrate', name: 'Preserved Cranium', minLvl: 0, tier: 'normal' }];
  const part = data.group === 'jewellery' ? 'Collarbone' : data.group === 'weapon' || data.kind === 'quiver' ? 'Jawbone' : 'Rib';
  const altered: Material[] = data.group === 'jewellery' && (data.sources ?? []).some((s) => s.id === 'otherworldly') ? [{ id: 'desecrate:Altered Collarbone', action: 'desecrate', name: 'Altered Collarbone', minLvl: 0, tier: 'corrupted', altered: true }] : [];
  return [
    { id: 'desecrate:Gnawed ' + part, action: 'desecrate', name: 'Gnawed ' + part, minLvl: 0, tier: 'lesser', maxIlvl: 64 },
    { id: 'desecrate:Preserved ' + part, action: 'desecrate', name: 'Preserved ' + part, minLvl: 0, tier: 'normal' },
    { id: 'desecrate:Ancient ' + part, action: 'desecrate', name: 'Ancient ' + part, minLvl: 40, tier: 'greater' },
    ...altered,
  ];
}

export function essenceMaterials(data: CraftClassData): Material[] {
  const out: Material[] = [];
  const seen = new Set<string>();
  for (const r of data.essences) {
    const name = r.essence?.en ?? '';
    if (!name || r.alloy || seen.has(name + '|' + r.gen)) continue;
    seen.add(name + '|' + r.gen);
    // Corrupted essences (Hysteria, Delirium, Abyss...) act like Perfect ones: they remove a modifier and guarantee the new one.
    const tier = /^Lesser /.test(name) ? 'lesser' : /^Greater /.test(name) ? 'greater' : /^Perfect /.test(name) || r.perfect ? 'perfect' : r.removes ? 'corrupted' : 'normal';
    out.push({ id: 'essence:' + name + (r.gen === 2 ? ':s' : ''), action: 'essence', name, minLvl: 0, tier, row: r });
  }
  return out;
}

export function alloyMaterials(data: CraftClassData): Material[] {
  const seen = new Set<string>();
  const out: Material[] = [];
  for (const r of data.alloys ?? []) {
    const name = r.essence?.en ?? '';
    const id = 'alloy:' + name + ':' + r.gen;
    if (!name || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, action: 'essence', name, minLvl: 0, tier: 'alloy', row: r });
  }
  return out;
}

export const FLUXES: Material[] = [
  { id: 'flux:fire', action: 'flux', name: 'Blazing Flux', minLvl: 0, tier: 'normal', flux: { from: ['ColdResistance', 'LightningResistance'], to: 'FireResistance' } },
  { id: 'flux:cold', action: 'flux', name: 'Chilling Flux', minLvl: 0, tier: 'normal', flux: { from: ['FireResistance', 'LightningResistance'], to: 'ColdResistance' } },
  { id: 'flux:lightning', action: 'flux', name: 'Crackling Flux', minLvl: 0, tier: 'normal', flux: { from: ['FireResistance', 'ColdResistance'], to: 'LightningResistance' } },
  { id: 'flux:chaos', action: 'flux', name: 'Void Flux', minLvl: 0, tier: 'normal', flux: { from: ['FireResistance', 'ColdResistance', 'LightningResistance'], to: 'ChaosResistance' } },
];

// Starting sockets: two-hand weapons and body armours 2, other weapons and armour pieces 1; one more is allowed (corruption). Not confirmed in game per class.
const TWO_HAND = new Set(['bow', 'crossbow', 'quarterstaff', 'staff', 'talisman', 'axe2', 'mace2', 'sword2']);
const TWO_SOCKETS = new Set([...TWO_HAND, 'body']);
const NO_SOCKETS = new Set(['ring', 'amulet', 'belt', 'quiver', 'jewel']);

export type CraftCategory = 'weapon1' | 'weapon2' | 'offhand' | 'armour' | 'jewellery' | 'jewel';
export const CATEGORIES: CraftCategory[] = ['weapon1', 'weapon2', 'offhand', 'armour', 'jewellery', 'jewel'];
export const categoryOf = (c: { group: string; kind: string }): CraftCategory => (c.group === 'weapon' ? (TWO_HAND.has(c.kind) ? 'weapon2' : 'weapon1') : (c.group as CraftCategory));

export const defaultSockets = (data: CraftClassData): number => (NO_SOCKETS.has(data.kind) || data.group === 'jewel' ? 0 : TWO_SOCKETS.has(data.kind) ? 2 : 1);

export const maxSockets = (data: CraftClassData): number => {
  const n = defaultSockets(data);
  return n ? n + 1 : 0;
};

export function socketMaterials(data: CraftClassData): Material[] {
  return (data.sockets ?? []).map((s, i) => {
    const n = s.name.en;
    const tier = /^Lesser /.test(n) ? 'lesser' : /^Greater /.test(n) ? 'greater' : /^Perfect /.test(n) ? 'perfect' : 'normal';
    return { id: 'socket:' + i, action: 'socket' as const, name: n, minLvl: 0, tier, socket: s };
  });
}

const BREACH = /Essence of the Breach$/;

export const essenceType = (name: string): string => name.replace(/^(Lesser|Greater|Perfect) /, '');

const RANGE = /\(([+-]?\d+(?:\.\d+)?)[—–-]([+-]?\d+(?:\.\d+)?)\)/g;

function rangesOf(text: string): [number, number][] {
  return [...text.matchAll(RANGE)].map((m) => [Number(m[1]), Number(m[2])]);
}

const roll = (min: number, max: number, rnd: () => number): number => {
  const dec = Math.max(String(min).split('.')[1]?.length ?? 0, String(max).split('.')[1]?.length ?? 0);
  if (dec) return Math.round((min + rnd() * (max - min)) * 10 ** dec) / 10 ** dec;
  return Math.floor(min + rnd() * (max - min + 1));
};

const rollValues = (row: CraftRow, rnd: () => number): number[] => rangesOf(row.en).map(([a, b]) => roll(a, b, rnd));

export function modText(m: CraftMod, lang: 'en' | 'pt'): string {
  const t = lang === 'pt' && m.row.pt ? m.row.pt : m.row.en;
  let i = 0;
  return t.replace(RANGE, () => String(m.vals[i++] ?? ''));
}

export const genericText = (row: CraftRow, lang: 'en' | 'pt'): string => (lang === 'pt' && row.pt ? row.pt : row.en).replace(RANGE, '#');

export type TierMap = Map<string, number>;

// One family can hold several lines (staff "+# to Level of all Spell Skills" and "... Fire Spell Skills"): each line has its own tiers.
export const variantOf = (row: CraftRow): string => row.en.replace(RANGE, '#').replace(/\d+(?:\.\d+)?/g, '#');
const variantKey = (r: CraftRow): string => r.fam + '|' + r.gen + '|' + variantOf(r);

// T1 = the line's highest level (as in game). Each source ranks on its own, so essence levels don't shift the base tiers.
export function tierMap(data: CraftClassData): TierMap {
  const out: TierMap = new Map();
  for (const list of [data.mods, data.essences, data.desecrated]) {
    const byLine = new Map<string, Set<number>>();
    for (const r of list) {
      const k = variantKey(r);
      (byLine.get(k) ?? byLine.set(k, new Set()).get(k)!).add(r.lvl);
    }
    const rank = new Map<string, number>();
    for (const [k, set] of byLine) [...set].sort((a, b) => b - a).forEach((lvl, i) => rank.set(k + '|' + lvl, i + 1));
    for (const r of list) if (!out.has(r.id)) out.set(r.id, rank.get(variantKey(r) + '|' + r.lvl) ?? 1);
  }
  return out;
}

export const tierOf = (tm: TierMap, r: CraftRow): number => tm.get(r.id) ?? 1;

let uidSeq = 1;
export const newUid = (): number => uidSeq++;

const count = (item: CraftItem, gen: 1 | 2): number => item.mods.filter((m) => m.row.gen === gen).length;

const slotOpen = (item: CraftItem, gen: 1 | 2, rarity: Rarity = item.rarity): boolean => count(item, gen) < sideMax(item, gen, rarity);

function eligibleRows(item: CraftItem, data: CraftClassData, opts: { minLvl?: number; side?: 1 | 2; rarity?: Rarity } = {}): CraftRow[] {
  const fams = new Set(item.mods.map((m) => m.row.fam));
  const rarity = opts.rarity ?? item.rarity;
  return data.mods.filter(
    (r) => r.w > 0 && r.lvl <= item.ilvl && r.lvl >= (opts.minLvl ?? 0) && !fams.has(r.fam) && (!opts.side || r.gen === opts.side) && slotOpen(item, r.gen, rarity),
  );
}

function pickWeighted<T extends { w: number }>(rows: T[], rnd: () => number): T | null {
  const total = rows.reduce((s, r) => s + r.w, 0);
  if (!total) return null;
  let x = rnd() * total;
  for (const r of rows) {
    x -= r.w;
    if (x < 0) return r;
  }
  return rows[rows.length - 1];
}

const clone = (item: CraftItem): CraftItem => ({ ...item, mods: item.mods.map((m) => ({ ...m, vals: [...m.vals] })), socketed: [...(item.socketed ?? [])], sockets: item.sockets ?? 0 });
const fail = (key: string, params?: Record<string, string | number>): ApplyResult => ({ ok: false, key, params });
const sideFull = (item: CraftItem, gen: 1 | 2): ApplyResult => fail(gen === 1 ? 'craft.err.noPrefix' : 'craft.err.noSuffix', { n: sideMax(item, gen) });

const makeMod = (row: CraftRow, rnd: () => number, src: CraftMod['src'] = 'explicit'): CraftMod => ({ uid: newUid(), row, vals: rollValues(row, rnd), src, fractured: false });

function addRandom(item: CraftItem, data: CraftClassData, rnd: () => number, minLvl: number, side?: 1 | 2, sameTag = false): CraftMod | null {
  let rows = eligibleRows(item, data, { minLvl, side });
  if (sameTag) {
    // Homogenising: only modifiers that share some tag with the ones the item already has.
    const tags = new Set(item.mods.flatMap((m) => m.row.tags));
    rows = rows.filter((r) => r.tags.some((t) => tags.has(t)));
  }
  const row = pickWeighted(rows, rnd);
  if (!row) return null;
  const m = makeMod(row, rnd);
  item.mods.push(m);
  return m;
}

function removeOne(item: CraftItem, rnd: () => number, side?: 1 | 2, lowest = false, onlyDesecrated = false): CraftMod | null {
  const cand = item.mods.filter((m) => !m.fractured && (!side || m.row.gen === side) && (!onlyDesecrated || m.src === 'desecrated'));
  if (!cand.length) return null;
  const m = lowest ? cand.reduce((a, b) => (b.row.lvl < a.row.lvl ? b : a)) : cand[Math.floor(rnd() * cand.length)];
  item.mods.splice(item.mods.indexOf(m), 1);
  return m;
}

// The game removes a random one; the lowest-level one stands in so a full item still shows chances.
export function chaosPoolItem(item: CraftItem, side?: 1 | 2): CraftItem {
  const copy: CraftItem = { ...item, mods: [...item.mods] };
  removeOne(copy, () => 0, side, true);
  return copy;
}

export const sideOf = (omens: Omen[]): 1 | 2 | undefined => (omens.some((o) => o.effect === 'sinistral') ? 1 : omens.some((o) => o.effect === 'dextral') ? 2 : undefined);

const LORDS: string[] = ['kurgal', 'amanamu', 'ulaman'];

export function whyNot(item: CraftItem, data: CraftClassData, mat: Material, omen: Omen[]): { key: string; params?: Record<string, string | number> } | null {
  const r = apply(item, data, mat, omen, () => 0.5);
  return r.ok ? null : { key: r.key, params: r.params };
}

export function apply(src: CraftItem, data: CraftClassData, mat: Material, omens: Omen[], rnd: () => number = Math.random): ApplyResult {
  if (omens.some((o) => !o.actions.includes(mat.action))) return fail('craft.err.omen');
  const has = (e: Omen['effect']): boolean => omens.some((o) => o.effect === e);
  const lordOmen = omens.find((o) => LORDS.includes(o.effect));
  if (src.corrupted) return fail('craft.err.corrupted');
  if (src.sanctified) return fail('craft.err.sanctified');
  const item = clone(src);
  const added: CraftMod[] = [];
  const removed: CraftMod[] = [];
  const min = mat.minLvl;
  const side = sideOf(omens);
  switch (mat.action) {
    case 'transmute': {
      if (src.rarity !== 'normal') return fail('craft.err.needNormal');
      item.rarity = 'magic';
      const m = addRandom(item, data, rnd, min);
      if (!m) return fail('craft.err.noPool');
      added.push(m);
      break;
    }
    case 'augment': {
      if (src.rarity !== 'magic') return fail('craft.err.needMagic');
      if (item.mods.length >= 2) return fail('craft.err.full');
      const m = addRandom(item, data, rnd, min);
      if (!m) return fail('craft.err.noPool');
      added.push(m);
      break;
    }
    case 'regal': {
      if (src.rarity !== 'magic') return fail('craft.err.needMagic');
      item.rarity = 'rare';
      if (side && !slotOpen(item, side)) return sideFull(item, side);
      const m = addRandom(item, data, rnd, min, side, has('homogenising'));
      if (!m) return fail('craft.err.noPool');
      added.push(m);
      break;
    }
    case 'alchemy': {
      // 1.0: normal or magic; the current modifiers are not kept (a fractured one stays: not confirmed in game).
      if (src.rarity === 'rare') return fail('craft.err.needNormalOrMagic');
      item.rarity = 'rare';
      item.mods = item.mods.filter((m) => m.fractured);
      // Sinistral/Dextral Alchemy: "the maximum number of prefix/suffix modifiers" (3, or what the base allows), the rest on the other side.
      const most = side ? Math.min(sideMax(item, side), 4) : 0;
      for (let i = item.mods.length; i < 4; i++) {
        const only = side ? (count(item, side) < most ? side : ((side === 1 ? 2 : 1) as 1 | 2)) : undefined;
        const m = addRandom(item, data, rnd, min, only);
        if (!m) return fail('craft.err.noPool');
        added.push(m);
      }
      break;
    }
    case 'exalt': {
      if (src.rarity !== 'rare') return fail('craft.err.needRare');
      const n = has('greater') ? 2 : 1;
      if (item.mods.length + n > totalMax(item)) return fail('craft.err.full');
      for (let i = 0; i < n; i++) {
        if (side && !slotOpen(item, side)) return sideFull(item, side);
        const m = addRandom(item, data, rnd, min, side, has('homogenising'));
        if (!m) return fail('craft.err.noPool');
        added.push(m);
      }
      break;
    }
    case 'chaos': {
      if (src.rarity !== 'rare') return fail('craft.err.needRare');
      const out = removeOne(item, rnd, side, has('whittling'));
      if (!out) return fail(side ? 'craft.err.noSideMods' : 'craft.err.noRemovable');
      removed.push(out);
      const m = addRandom(item, data, rnd, min);
      if (!m) return fail('craft.err.noPool');
      added.push(m);
      break;
    }
    case 'annul': {
      if (src.rarity === 'normal') return fail('craft.err.needMagicOrRare');
      const n = has('greater') ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const out = removeOne(item, rnd, side, false, has('light'));
        if (!out) return fail(has('light') ? 'craft.err.noDesecrated' : side ? 'craft.err.noSideMods' : 'craft.err.noRemovable');
        removed.push(out);
      }
      if (item.rarity === 'magic' && !item.mods.length) item.rarity = 'normal';
      break;
    }
    case 'divine': {
      if (!item.mods.length) return fail('craft.err.noMods');
      if (has('sanctify')) {
        if (src.rarity !== 'rare') return fail('craft.err.needRare');
        // Each value is scaled by its own 78%..122% (1% steps) and rounded up; the item can't be changed afterwards.
        for (const m of item.mods) m.vals = m.vals.map((v) => Math.ceil(v * (78 + Math.floor(rnd() * 45)) / 100));
        item.sanctified = true;
        return { ok: true, item, added, removed, rerolled: true };
      }
      for (const m of item.mods) m.vals = rollValues(m.row, rnd);
      return { ok: true, item, added, removed, rerolled: true };
    }
    case 'fracture': {
      if (src.mods.some((m) => m.fractured)) return fail('craft.err.alreadyFractured');
      // Since 1.0 desecrated modifiers (revealed or not) can't be fractured and don't count toward the 4.
      const cand = item.mods.filter((x) => x.src !== 'desecrated' && !x.unrevealed);
      if (src.rarity !== 'rare' || cand.length < 4) return fail('craft.err.fractureNeed4');
      const m = cand[Math.floor(rnd() * cand.length)];
      m.fractured = true;
      return { ok: true, item, added, removed, rerolled: false };
    }
    case 'desecrate': {
      if (src.rarity !== 'rare') return fail('craft.err.needRare');
      if (mat.maxIlvl && src.ilvl > mat.maxIlvl) return fail('craft.err.maxIlvl', { n: mat.maxIlvl });
      if (lordOmen && !['weapon', 'jewellery'].includes(data.group)) return fail('craft.err.omenLord');
      if (src.mods.some((m) => m.src === 'desecrated')) return fail('craft.err.hasDesecrated');
      if (has('putrefaction')) {
        item.mods = [];
        // Alternates sides so a base with an uneven cap (Penumbra 5+1) still fills every slot.
        for (let i = 0; i < PUTREFACTION_MAX * 2 && added.length < PUTREFACTION_MAX; i++) {
          const gen = i % 2 ? 2 : 1;
          if (slotOpen(item, gen)) added.push(unrevealed(item, gen));
        }
        item.corrupted = true;
        break;
      }
      const sides = desecrateSides(data).filter((g) => !side || g === side);
      if (!sides.length) return fail('craft.err.noDesecratedSide');
      if (lordOmen) {
        const lvls = data.desecrated.filter((r) => r.lord === lordOmen.effect && sides.includes(r.gen)).map((r) => r.lvl);
        if (!lvls.length) return fail('craft.err.noDesecratedSide');
        if (src.ilvl < Math.min(...lvls)) return fail('craft.err.ilvlLow', { n: Math.min(...lvls) });
      }
      // PoE2DB: "If modifiers are full then a random modifier is also removed."
      const open = sides.filter((g) => slotOpen(item, g));
      let gen: 1 | 2;
      if (open.length) gen = open[Math.floor(rnd() * open.length)];
      else {
        const out = removeOne(item, rnd, sides.length === 1 ? sides[0] : undefined);
        if (!out) return side ? sideFull(item, side) : fail('craft.err.noRemovable');
        removed.push(out);
        gen = out.row.gen;
      }
      const u = unrevealed(item, gen);
      if (lordOmen) u.lord = lordOmen.effect;
      if (mat.altered) u.altered = true;
      if (mat.minLvl) u.minLvl = mat.minLvl;
      added.push(u);
      break;
    }
    case 'flux': {
      if (src.rarity === 'normal') return fail('craft.err.needMagicOrRare');
      const f = mat.flux;
      if (!f) return fail('craft.err.noPool');
      const targets = data.mods.filter((r) => r.fam === f.to && r.gen === 2).sort((a, b) => b.lvl - a.lvl);
      const todo = item.mods.filter((m) => f.from.includes(m.row.fam) && !m.fractured);
      if (!todo.length || !targets.length) return fail('craft.err.noResist');
      if (item.mods.some((m) => m.row.fam === f.to)) return fail('craft.err.sameFamily');
      // Since 1.0 a flux transforms a single random eligible modifier.
      const m = todo[Math.floor(rnd() * todo.length)];
      // Same tier as the source family; the value keeps its position within the range.
      const from = data.mods.filter((r) => r.fam === m.row.fam && r.gen === 2).sort((a, b) => b.lvl - a.lvl);
      const idx = Math.max(0, from.findIndex((r) => r.id === m.row.id));
      const to = targets[Math.min(idx, targets.length - 1)];
      const old = rangesOf(m.row.en)[0];
      const frac = old && old[1] > old[0] ? ((m.vals[0] ?? old[0]) - old[0]) / (old[1] - old[0]) : 0.5;
      const nr = rangesOf(to.en)[0];
      const nm: CraftMod = { uid: newUid(), row: to, vals: nr ? [Math.round(nr[0] + frac * (nr[1] - nr[0]))] : [], src: m.src, fractured: false };
      item.mods.splice(item.mods.indexOf(m), 1, nm);
      removed.push(m);
      added.push(nm);
      break;
    }
    case 'socket': {
      if (src.sockets <= 0) return fail('craft.err.noSockets');
      if (src.socketed.length >= src.sockets) return fail('craft.err.socketsFull');
      if (!mat.socket) return fail('craft.err.noPool');
      if (isBound(mat.socket) && src.socketed.some((s) => s.fam === mat.socket!.fam)) return fail('craft.err.limited');
      item.socketed = [...item.socketed, mat.socket];
      return { ok: true, item, added, removed, rerolled: false };
    }
    case 'essence': {
      const row = mat.row;
      if (!row) return fail('craft.err.noPool');
      const perfect = mat.tier === 'perfect' || mat.tier === 'corrupted' || mat.tier === 'alloy' || !!row.removes;
      if (perfect ? src.rarity !== 'rare' : src.rarity !== 'magic') return fail(perfect ? 'craft.err.needRare' : 'craft.err.needMagic');
      if (item.mods.some((m) => m.row.fam === row.fam)) return fail('craft.err.sameFamily');
      if (row.lvl > item.ilvl) return fail('craft.err.ilvlLow', { n: row.lvl });
      // Crystallisation omens only work with the essences that remove a modifier.
      if (side && !perfect) return fail('craft.err.omen');
      // PoE2DB: Essence of the Breach adds a "Fractured Crafted modifier" (one fractured per item; not confirmed in game).
      const breach = BREACH.test(mat.name);
      if (breach && src.mods.some((m) => m.fractured)) return fail('craft.err.alreadyFractured');
      if (perfect) {
        // If the side of the guaranteed modifier is full, the removal comes from that side (otherwise it would not fit).
        const from = side ?? (slotOpen(item, row.gen) ? undefined : row.gen);
        const out = removeOne(item, rnd, from);
        if (!out) return fail(side ? 'craft.err.noSideMods' : 'craft.err.noRemovable');
        removed.push(out);
      } else item.rarity = 'rare';
      if (!slotOpen(item, row.gen)) return sideFull(item, row.gen);
      if (item.mods.filter((m) => m.src === 'essence').length >= essenceMax(item)) return fail(essenceMax(item) > 1 ? 'craft.err.essenceLimitMax' : 'craft.err.essenceLimit');
      const m = makeMod(row, rnd, 'essence');
      m.fractured = breach;
      item.mods.push(m);
      added.push(m);
      break;
    }
  }
  return { ok: true, item, added, removed, rerolled: false };
}

// PoE2DB: Body Armour, Gloves, Boots and Helmet (and shields) have no prefix desecrated modifiers. A class with none at all (Sceptres) takes either side.
export function desecrateSides(data: CraftClassData): (1 | 2)[] {
  const sides = ([1, 2] as const).filter((g) => data.desecrated.some((r) => r.gen === g));
  return sides.length ? [...sides] : [1, 2];
}

function unrevealed(item: CraftItem, gen: 1 | 2): CraftMod {
  const uid = newUid();
  const row: CraftRow = { id: 'unrevealed-' + uid, fam: '__unrevealed_' + uid, gen, lvl: 0, w: 0, tags: [], en: '', pt: '' };
  const m: CraftMod = { uid, row, vals: [], src: 'desecrated', fractured: false, unrevealed: true };
  item.mods.push(m);
  return m;
}

// Pick a modifier straight from the pool (like Craft of Exile): rarity goes up only as far as the new mod needs.
// `as` lets the player set up a starting item: a fractured or desecrated modifier they already have.
export function addManual(src: CraftItem, row: CraftRow, rnd: () => number = Math.random, as: 'normal' | 'fractured' | 'desecrated' = 'normal'): ApplyResult {
  if (src.corrupted) return fail('craft.err.corrupted');
  if (as === 'fractured' && src.mods.some((m) => m.fractured)) return fail('craft.err.alreadyFractured');
  // Since 1.0 a desecrated modifier can't be fractured, and Abyss-only ones only come desecrated.
  if (as === 'fractured' && row.lord) return fail('craft.err.fractureDesecrated');
  if (src.sanctified) return fail('craft.err.sanctified');
  if (src.mods.some((m) => m.row.fam === row.fam)) return fail('craft.err.sameFamily');
  if (row.lvl > src.ilvl) return fail('craft.err.ilvlLow', { n: row.lvl });
  const desecrated = as === 'desecrated' || !!row.lord;
  if (desecrated && src.mods.some((m) => m.src === 'desecrated')) return fail('craft.err.hasDesecrated');
  const order: Rarity[] = ['magic', 'rare'];
  const fits = (r: Rarity): boolean => ([1, 2] as const).every((g) => count(src, g) + (row.gen === g ? 1 : 0) <= sideMax(src, g, r));
  const rarity = order.slice(src.rarity === 'rare' ? 1 : 0).find(fits);
  if (!rarity) return sideFull(src, row.gen);
  const item = clone(src);
  item.rarity = rarity;
  const m = makeMod(row, rnd, desecrated ? 'desecrated' : 'explicit');
  m.fractured = as === 'fractured';
  item.mods.push(m);
  return { ok: true, item, added: [m], removed: [], rerolled: false };
}

export const firstUnrevealed = (item: CraftItem): CraftMod | undefined => item.mods.find((m) => m.unrevealed);

// Options roll by weight among normal and Abyss mods; a lord omen guarantees one option from that lord.
export function revealOptions(item: CraftItem, data: CraftClassData, rnd: () => number = Math.random): CraftRow[] {
  const u = firstUnrevealed(item);
  if (!u) return [];
  const fams = new Set(item.mods.map((m) => m.row.fam));
  const other = u.altered ? (data.sources ?? []).filter((s) => s.id === 'otherworldly').flatMap((s) => s.rows) : [];
  const min = u.minLvl ?? 0;
  const ok = (r: CraftRow): boolean => r.w > 0 && r.gen === u.row.gen && r.lvl <= item.ilvl && r.lvl >= min && !fams.has(r.fam);
  const pool = [...data.mods.filter(ok), ...[...data.desecrated, ...other].filter(ok)];
  const out: CraftRow[] = [];
  const take = (from: CraftRow[]) => {
    const row = pickWeighted(
      from.filter((r) => !out.some((o) => o.fam === r.fam)),
      rnd,
    );
    if (row) out.push(row);
  };
  if (u.lord) take(pool.filter((r) => r.lord === u.lord));
  const max = new Set(pool.map((r) => r.fam)).size;
  while (out.length < 3 && out.length < max) take(pool);
  return out;
}

export function reveal(src: CraftItem, row: CraftRow, rnd: () => number = Math.random): { item: CraftItem; added: CraftMod } | null {
  const item = clone(src);
  const u = firstUnrevealed(item);
  if (!u || u.row.gen !== row.gen) return null;
  const m: CraftMod = { uid: newUid(), row, vals: rollValues(row, rnd), src: 'desecrated', fractured: false };
  item.mods.splice(item.mods.indexOf(u), 1, m);
  return { item, added: m };
}

export interface PoolGroup {
  fam: string;
  gen: 1 | 2;
  rows: { row: CraftRow; chance: number }[];
  // Each distinct line of the family, with its top tier (PoE2DB lists them all in the group header).
  lines: { row: CraftRow; chance: number }[];
  // 0..1, sum of the eligible tiers.
  chance: number;
  onItem: boolean;
  total: number;
}

function groupRows(rows: CraftRow[], chanceOf: (r: CraftRow) => number, onItem: Set<string>): PoolGroup[] {
  const byKey = new Map<string, PoolGroup>();
  for (const r of rows) {
    if (r.w <= 0) continue;
    const k = r.fam + '|' + r.gen;
    let g = byKey.get(k);
    if (!g) byKey.set(k, (g = { fam: r.fam, gen: r.gen, rows: [], lines: [], chance: 0, onItem: onItem.has(r.fam), total: 0 }));
    const chance = chanceOf(r);
    g.rows.push({ row: r, chance });
    g.chance += chance;
    g.total += r.w;
    const v = variantOf(r);
    const line = g.lines.find((l) => variantOf(l.row) === v);
    if (!line) g.lines.push({ row: r, chance });
    else {
      line.chance += chance;
      if (r.lvl > line.row.lvl) line.row = r;
    }
  }
  for (const g of byKey.values()) {
    const order = g.lines.map((l) => variantOf(l.row));
    g.rows.sort((a, b) => order.indexOf(variantOf(a.row)) - order.indexOf(variantOf(b.row)) || b.row.lvl - a.row.lvl);
  }
  return [...byKey.values()].sort((a, b) => a.gen - b.gen || b.chance - a.chance || b.total - a.total);
}

// With no free slot the chance is 0 and the list still shows the pool.
export function poolGroups(item: CraftItem, data: CraftClassData, opts: { minLvl?: number; side?: 1 | 2; rarity?: Rarity } = {}): { groups: PoolGroup[]; totalWeight: number } {
  const elig = new Set(eligibleRows(item, data, opts));
  const total = [...elig].reduce((s, r) => s + r.w, 0);
  const groups = groupRows(data.mods, (r) => (elig.has(r) && total ? r.w / total : 0), new Set(item.mods.map((m) => m.row.fam)));
  return { groups, totalWeight: total };
}

// Abyss-only modifiers, with the chance of each one being among the reveal draws on its side
// (the reveal also draws the base's normal modifiers, so they share the weight).
export function desecratedGroups(item: CraftItem, data: CraftClassData): PoolGroup[] {
  const fams = new Set(item.mods.map((m) => m.row.fam));
  const ok = (r: CraftRow): boolean => r.w > 0 && r.lvl <= item.ilvl && !fams.has(r.fam);
  const total = { 1: 0, 2: 0 } as Record<1 | 2, number>;
  for (const r of [...data.mods, ...data.desecrated]) if (ok(r)) total[r.gen] += r.w;
  return groupRows(data.desecrated, (r) => (ok(r) && total[r.gen] ? r.w / total[r.gen] : 0), fams);
}
