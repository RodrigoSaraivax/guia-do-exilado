interface CraftBase {
  name: string;
  pt: string;
  img: string;
  props: string[];
  ptProps: string[];
  req: string;
  lvl: number;
  implicit: string[];
  ptImplicit: string[];
}

export interface CraftRow {
  id: string;
  fam: string;
  /** 1 = prefix, 2 = suffix. */
  gen: 1 | 2;
  lvl: number;
  // 0 = only through essence/desecration.
  w: number;
  tags: string[];
  en: string;
  pt: string;
  name?: { en: string; pt: string };
  lord?: string;
  essence?: { en: string; pt: string };
  perfect?: boolean;
  alloy?: boolean;
  removes?: boolean;
  req?: number;
  items?: string[];
  /** PoE2DB has no weight for this modifier yet (placeholder 1). */
  unk?: boolean;
}

export interface CraftClassData {
  slug: string;
  group: string;
  kind: string;
  attr: string;
  code: string;
  title: { en: string; pt: string };
  bases: CraftBase[];
  mods: CraftRow[];
  essences: CraftRow[];
  desecrated: CraftRow[];
  alloys: CraftRow[];
  sockets: CraftSocket[];
  sources: CraftSource[];
}

export interface CraftSocket {
  name: { en: string; pt: string };
  fam: string;
  en: string;
  pt: string;
}

interface CraftSource {
  id: string;
  title: { en: string; pt: string };
  rows: CraftRow[];
}

export interface CraftIndex {
  source: string;
  generated: string;
  classes: { slug: string; group: string; kind: string; attr: string; title: { en: string; pt: string }; bases: number }[];
}

export type Rarity = 'normal' | 'magic' | 'rare';

export interface CraftMod {
  uid: number;
  row: CraftRow;
  // In the order of the "(a—b)" ranges of the text.
  vals: number[];
  src: 'explicit' | 'essence' | 'desecrated';
  fractured: boolean;
  // Takes the slot; `row.gen` tells the side.
  unrevealed?: boolean;
  altered?: boolean;
  minLvl?: number;
  lord?: string;
}

export interface CraftItem {
  slug: string;
  base: CraftBase;
  ilvl: number;
  rarity: Rarity;
  mods: CraftMod[];
  corrupted?: boolean;
  sanctified?: boolean;
  sockets: number;
  socketed: CraftSocket[];
  /** Rare prefixes/suffixes per side before implicits and runes (3; jewels 2). */
  cap?: number;
}

export type Action = 'transmute' | 'augment' | 'regal' | 'alchemy' | 'chaos' | 'exalt' | 'annul' | 'divine' | 'fracture' | 'essence' | 'desecrate' | 'flux' | 'socket';

export interface Material {
  id: string;
  action: Action;
  name: string;
  minLvl: number;
  tier: 'lesser' | 'normal' | 'greater' | 'perfect' | 'corrupted' | 'alloy';
  row?: CraftRow;
  maxIlvl?: number;
  altered?: boolean;
  flux?: { from: string[]; to: string };
  socket?: CraftSocket;
}

export interface Omen {
  id: string;
  name: string;
  effect: 'sinistral' | 'dextral' | 'whittling' | 'greater' | 'light' | 'homogenising' | 'putrefaction' | 'echoes' | 'kurgal' | 'amanamu' | 'ulaman' | 'sanctify';
  // 'reveal' = when revealing desecrated.
  actions: (Action | 'reveal')[];
}

export type ApplyResult =
  | { ok: true; item: CraftItem; added: CraftMod[]; removed: CraftMod[]; rerolled: boolean }
  | { ok: false; key: string; params?: Record<string, string | number> };
