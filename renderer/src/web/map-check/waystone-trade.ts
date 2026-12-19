// No request is made here: the site reads the query from the URL. Tests: npm run test:trade.

export { TRADE_SEARCH_BASE } from '../background/trade-site';
import { TRADE_SEARCH_BASE } from '../background/trade-site';
export const DELIRIOUS_STAT = 'enchant.stat_1715784068';
export const TIER_MIN = 1;
export const TIER_MAX = 16;

export type WaystoneRarity = 'any' | 'normal' | 'magic' | 'rare';
export type FlagState = 'any' | 'yes' | 'no';
export type CorruptedState = FlagState;
export type PriceCurrency = string;
export const DEFAULT_PRICE_CURRENCY = 'chaos';
type ListingStatus = 'securable' | 'available' | 'online' | 'any';

export interface WaystoneTradeOptions {
  tierMin?: number;
  tierMax?: number;
  rarity?: WaystoneRarity;
  corrupted?: CorruptedState;
  delirious?: FlagState;
  sanctified?: FlagState;
  // Site filter ids are older names: map_magic_monsters is "Monster Effectiveness", map_rare_monsters is "Monster Rarity".
  itemRarity?: number;
  packSize?: number;
  dropChance?: number;
  monsterRarity?: number;
  effectiveness?: number;
  // Revives Available; 0 is a valid maximum.
  revivesMin?: number;
  revivesMax?: number;
  want?: string[];
  wantMode?: 'all' | 'any';
  avoid?: string[];
  price?: { currency: PriceCurrency; min?: number; max?: number };
  status?: ListingStatus;
}

type Range = { min?: number; max?: number };
type StatGroup = { type: 'and' | 'not' | 'count'; value?: { min: number }; filters: { id: string }[] };

const positive = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
const nonNegative = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const unique = (ids: string[] | undefined) => [...new Set((ids ?? []).filter(Boolean))];

export function buildWaystoneTradeQuery(o: WaystoneTradeOptions = {}): Record<string, unknown> {
  const filters: Record<string, unknown> = {};

  const typeFilters: Record<string, unknown> = { category: { option: 'map.waystone' } };
  if (o.rarity && o.rarity !== 'any') typeFilters['rarity'] = { option: o.rarity };
  filters['type_filters'] = { disabled: false, filters: typeFilters };

  const mapFilters: Record<string, Range> = {};
  const tier: Range = {};
  if (positive(o.tierMin) && o.tierMin > TIER_MIN) tier.min = Math.min(TIER_MAX, Math.floor(o.tierMin));
  if (positive(o.tierMax) && o.tierMax < TIER_MAX) tier.max = Math.max(TIER_MIN, Math.floor(o.tierMax));
  if (tier.min !== undefined || tier.max !== undefined) mapFilters['map_tier'] = tier;
  if (positive(o.itemRarity)) mapFilters['map_iir'] = { min: o.itemRarity };
  if (positive(o.packSize)) mapFilters['map_packsize'] = { min: o.packSize };
  if (positive(o.dropChance)) mapFilters['map_bonus'] = { min: o.dropChance };
  if (positive(o.monsterRarity)) mapFilters['map_rare_monsters'] = { min: o.monsterRarity };
  if (positive(o.effectiveness)) mapFilters['map_magic_monsters'] = { min: o.effectiveness };
  const revives: Range = {};
  if (positive(o.revivesMin)) revives.min = Math.floor(o.revivesMin);
  if (nonNegative(o.revivesMax)) revives.max = Math.floor(o.revivesMax);
  if (revives.min !== undefined || revives.max !== undefined) mapFilters['map_revives'] = revives;
  if (Object.keys(mapFilters).length) filters['map_filters'] = { disabled: false, filters: mapFilters };

  const misc: Record<string, unknown> = {};
  for (const key of ['corrupted', 'sanctified'] as const) {
    const v = o[key];
    if (v === 'yes' || v === 'no') misc[key] = { option: v === 'yes' ? 'true' : 'false' };
  }
  if (Object.keys(misc).length) filters['misc_filters'] = { disabled: false, filters: misc };

  if (o.price && (positive(o.price.min) || positive(o.price.max))) {
    const price: Record<string, unknown> = { option: o.price.currency };
    if (positive(o.price.min)) price['min'] = o.price.min;
    if (positive(o.price.max)) price['max'] = o.price.max;
    filters['trade_filters'] = { filters: { price } };
  }

  const stats: StatGroup[] = [];
  const want = unique(o.want);
  if (want.length) {
    const f = want.map((id) => ({ id }));
    stats.push(o.wantMode === 'all' ? { type: 'and', filters: f } : { type: 'count', value: { min: 1 }, filters: f });
  }
  const avoid = unique([...(o.avoid ?? []), ...(o.delirious === 'no' ? [DELIRIOUS_STAT] : [])]);
  if (avoid.length) stats.push({ type: 'not', filters: avoid.map((id) => ({ id })) });
  if (o.delirious === 'yes') stats.push({ type: 'and', filters: [{ id: DELIRIOUS_STAT }] });

  const query: Record<string, unknown> = { status: { option: o.status ?? 'securable' }, filters };
  if (stats.length) query['stats'] = stats;
  return { query, sort: { price: 'asc' } };
}

export function buildWaystoneTradeUrl(league: string, o: WaystoneTradeOptions = {}): string {
  const q = JSON.stringify(buildWaystoneTradeQuery(o));
  return TRADE_SEARCH_BASE + encodeURIComponent(league.trim() || 'Standard') + '?q=' + encodeURIComponent(q);
}

export function statKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[+-]?(?:\d+(?:\.\d+)?|#)%?/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
}

const OPPOSITE: Record<string, string> = { less: 'more', more: 'less', reduced: 'increased', increased: 'reduced' };

// The site keeps some stats in the opposite form, with a negative value.
export function flipWords(key: string): string {
  return key.replace(/\b(less|more|reduced|increased)\b/g, (w) => OPPOSITE[w]);
}

export interface TradeStatGroup {
  id: string;
  entries: { id: string; text: string }[];
}

export interface WaystoneModDef {
  id: string;
  patterns: string[][];
  prop?: string;
  // 'abyss' = desecrated mod: the site indexes it under desecrated.stat_*, not explicit.stat_*.
  type?: string;
}

export interface WaystoneStatMatch {
  ids: Map<string, string[][]>;
  missing: { id: string; text: string }[];
}

const DESECRATED_TYPE = 'abyss';

// Same stat, wording picked by value: tablets say "twice as likely", the desecrated waystone mod says "always".
const SITE_WORDING: Record<string, string> = {
  'abyss pits in area always have rewards': 'abyss pits in area are twice as likely to have rewards',
  'abyss pits in map always have rewards': 'abyss pits in map are twice as likely to have rewards',
};

const singular = (w: string): string => w.replace(/ies$/, 'y').replace(/(ss|x)es$/, '$1').replace(/([^s])s$/, '$1');

// The site words numeric stats in the singular ("an additional Shrine", "for 1 second") and adds notes in brackets.
function looseKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[+-]?(?:\d+(?:\.\d+)?|#)%?/g, ' ')
    .replace(/\b(an?)\b/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map(singular)
    .join(' ');
}

type LineFinder = (line: string) => string | undefined;

function lineFinder(entries: { id: string; text: string }[]): LineFinder {
  const byKey = new Map<string, string>();
  const byLoose = new Map<string, Set<string>>();
  for (const e of entries) {
    const k = statKey(e.text);
    if (!byKey.has(k)) byKey.set(k, e.id);
    const l = looseKey(e.text);
    byLoose.set(l, (byLoose.get(l) ?? new Set()).add(e.id));
  }
  return (line) => {
    const k0 = statKey(line);
    const k = SITE_WORDING[k0] ?? k0;
    // "#% less X" in the game can be "#% more X" (negative) on the site.
    const hit = byKey.get(k) ?? byKey.get(flipWords(k));
    if (hit) return hit;
    const loose = byLoose.get(looseKey(k));
    if (loose?.size === 1) return [...loose][0];
    if (k.includes('#')) return undefined;
    const partial = [...byKey.entries()].filter(([key]) => key.includes(k));
    return partial.length === 1 ? partial[0][1] : undefined;
  };
}

// Whole text first, then its opposite or singular wording; a line without numbers also accepts a single stat that contains it.
// Every line of a variant must come from the same group (explicit or desecrated).
export function matchWaystoneStats(defs: WaystoneModDef[], groups: TradeStatGroup[]): WaystoneStatMatch {
  const finder = (id: string) => lineFinder(groups.find((g) => g.id === id)?.entries ?? []);
  const explicit = finder('explicit');
  const desecrated = finder('desecrated');

  const ids = new Map<string, string[][]>();
  const missing: { id: string; text: string }[] = [];
  for (const d of defs) {
    if (d.prop || !d.patterns.length) continue;
    const order = d.type === DESECRATED_TYPE ? [desecrated, explicit] : [explicit, desecrated];
    const variants: string[][] = [];
    for (const lines of d.patterns.filter((p) => p.length)) {
      for (const find of order) {
        const v = lines.map(find);
        if (v.every(Boolean)) {
          variants.push(v as string[]);
          break;
        }
      }
    }
    if (variants.length) ids.set(d.id, variants);
    else missing.push({ id: d.id, text: d.patterns.map((p) => p.join(' / ')).join(' | ') });
  }
  return { ids, missing };
}

// Wanted: first line of the first variant (so all/any count modifiers, not lines). Unwanted: every line of every variant.
export function tradeIdsFor(modIds: string[], match: WaystoneStatMatch, kind: 'want' | 'avoid'): { ids: string[]; missing: string[] } {
  const ids: string[] = [];
  const missing: string[] = [];
  for (const id of modIds) {
    const v = match.ids.get(id);
    if (!v) {
      missing.push(id);
      continue;
    }
    if (kind === 'want') ids.push(v[0][0]);
    else ids.push(...v.flat());
  }
  return { ids: [...new Set(ids)], missing };
}
