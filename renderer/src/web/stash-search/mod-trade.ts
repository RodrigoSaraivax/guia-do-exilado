// Trade search for a saved Tablets/Relics/Bases search (the same choices that make its stash regex). No request is made here:
// the site reads the query from the URL. Tests: npm run test:mod-trade.
import { CLASS_TO_CATEGORY } from '../price-check/filters/item-classes';
import { TRADE_SEARCH_BASE, flipWords, statKey } from '../map-check/waystone-trade';
import type { PriceCurrency, TradeStatGroup } from '../map-check/waystone-trade';
import { BASE_CLASSES } from './base-classes';
import { type RegexModData, statLines } from './mod-regex';
import type { ModKind, ModSelection } from './mod-selection';
import { MOD_RARITIES, chosenBases, possibleLines } from './mod-search';
import type { OverrideStat } from './mod-trade-overrides';

type ModListingStatus = 'securable' | 'available' | 'online' | 'any';

// neg: the site keeps the opposite wording ("reduced" as negative "increased"). types: only on these base types.
export interface ModStat {
  id: string;
  neg: boolean;
  types?: string[];
}

export interface ModDef {
  key: string;
  // The game wording first, then the other wordings of the same stat.
  texts: string[];
}

export interface ModStatMatch {
  ids: Map<string, ModStat[]>;
  missing: { id: string; text: string }[];
}

// Relic modifiers are listed under "sanctum" on the site, not "explicit".
export const TRADE_STAT_GROUP: Record<ModKind, string> = { tablet: 'explicit', relic: 'sanctum', base: 'explicit' };

export function modDefs(data: RegexModData): ModDef[] {
  return statLines(data).map((l) => ({ key: l.key, texts: [l.en, ...l.alt.map((a) => a.en)] }));
}

const flip = (key: string): string => flipWords(key).replace(/\b(slower|faster)\b/g, (w) => (w === 'slower' ? 'faster' : 'slower'));

function uniqueStats(list: ModStat[]): ModStat[] {
  const seen = new Set<string>();
  return list.filter((s) => s.id && !seen.has(s.id) && !!seen.add(s.id));
}

// The override table wins (it also splits ids by type); otherwise the exact text, then its opposite wording. Never a looser
// form: it picked ids of other modifiers. Several exact ids for one line stay together as "any of these".
export function matchModStats(defs: ModDef[], groups: TradeStatGroup[], overrides: Record<string, OverrideStat[]> = {}, group = 'explicit'): ModStatMatch {
  const byKey = new Map<string, string[]>();
  for (const e of groups.find((g) => g.id === group)?.entries ?? []) {
    const k = statKey(e.text);
    const list = byKey.get(k);
    if (!list) byKey.set(k, [e.id]);
    else if (!list.includes(e.id)) list.push(e.id);
  }
  const ids = new Map<string, ModStat[]>();
  const missing: { id: string; text: string }[] = [];
  for (const d of defs) {
    const over = overrides[d.key];
    const found: ModStat[] = over ? over.map((o) => ({ id: o.id, neg: !!o.neg, ...(o.types ? { types: o.types } : {}) })) : [];
    if (!over) {
      for (const t of d.texts) {
        const k = statKey(t);
        for (const id of byKey.get(k) ?? []) found.push({ id, neg: false });
        if (!byKey.has(k) && flip(k) !== k) for (const id of byKey.get(flip(k)) ?? []) found.push({ id, neg: true });
      }
    }
    const list = uniqueStats(found);
    if (list.length) ids.set(d.key, list);
    else missing.push({ id: d.key, text: d.texts[0] ?? d.key });
  }
  return { ids, missing };
}

// Ids for the chosen types: an id with `types` only for those; one without for any type no typed id covers. No type = all.
export function statsForTypes(stats: readonly ModStat[], types: readonly string[]): ModStat[] {
  if (!types.length) return [...stats];
  const covered = new Set(stats.flatMap((s) => s.types ?? []));
  const rest = types.some((t) => !covered.has(t));
  return stats.filter((s) => (s.types ? s.types.some((t) => types.includes(t)) : rest));
}

export function modTradeCategory(kind: ModKind, cls: string): string {
  if (kind === 'tablet') return CLASS_TO_CATEGORY['Tablets'];
  if (kind === 'relic') return CLASS_TO_CATEGORY['Relics'];
  const en = BASE_CLASSES.find((c) => c.id === cls)?.en;
  return (en && CLASS_TO_CATEGORY[en]) || '';
}

export interface ModTradeContext {
  data: RegexModData;
  stats: Map<string, ModStat[]>;
  league?: string;
  status?: ModListingStatus;
  price?: { currency: PriceCurrency; min?: number; max?: number };
  // Language of the type name on the site (the Brazilian site takes it in Portuguese).
  lang?: 'en' | 'pt';
  // Bases with "all mods": every equipment's lines can be picked.
  all?: boolean;
}

export interface ModTradeSearch {
  query: Record<string, unknown>;
  url: string;
  // Wanted or avoided keys with no stat on the site.
  skipped: string[];
}

type StatFilter = { id: string; value?: { min?: number; max?: number } };
type StatGroup = { type: 'and' | 'not' | 'count'; value?: { min: number }; filters: StatFilter[] };

const positive = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

function statFilter(s: ModStat, min: number): StatFilter {
  if (!positive(min)) return { id: s.id };
  return { id: s.id, value: s.neg ? { max: -min } : { min } };
}

function uniqueFilters(list: StatFilter[]): StatFilter[] {
  const seen = new Set<string>();
  return list.filter((f) => !seen.has(f.id) && !!seen.add(f.id));
}

function wantedGroups(mode: ModSelection['mode'], want: { stats: ModStat[]; min: number }[], needN: number): StatGroup[] {
  if (!want.length) return [];
  if (mode === 'any' || mode === 'atleast') {
    // An item shows each modifier once, under one of its ids, so counting over every id of every mod counts mods.
    const filters = uniqueFilters(want.flatMap((w) => w.stats.map((s) => statFilter(s, w.min))));
    // Two wanted lines on the same site id count once, so "at least N" may not ask for more than the distinct mods.
    const seen = new Set<string>();
    const distinct = want.filter((w) => w.stats.some((s) => !seen.has(s.id)) && w.stats.every((s) => !!seen.add(s.id))).length;
    const min = mode === 'any' ? 1 : Math.max(1, Math.min(distinct, Math.floor(needN) || 1));
    return [{ type: 'count', value: { min }, filters }];
  }
  // "all" (and "1 of each", which the site cannot express): a mod with several ids needs its own "one of these" group.
  const groups: StatGroup[] = [];
  const single = want.filter((w) => w.stats.length === 1).map((w) => statFilter(w.stats[0], w.min));
  if (single.length) groups.push({ type: 'and', filters: uniqueFilters(single) });
  for (const w of want.filter((x) => x.stats.length > 1)) groups.push({ type: 'count', value: { min: 1 }, filters: w.stats.map((s) => statFilter(s, w.min)) });
  return groups;
}

export function buildModTradeQuery(kind: ModKind, sel: ModSelection, ctx: ModTradeContext): ModTradeSearch {
  const possible = new Set(possibleLines(ctx.data, sel, ctx.all).map((l) => l.key));
  const bases = chosenBases(ctx.data, sel);
  const types = bases.map((b) => b.en);
  const skipped: string[] = [];
  const resolve = (key: string): ModStat[] => {
    const stats = statsForTypes(ctx.stats.get(key) ?? [], types);
    if (!stats.length) skipped.push(key);
    return stats;
  };

  const typeFilters: Record<string, unknown> = {};
  const category = modTradeCategory(kind, sel.cls);
  if (category) typeFilters['category'] = { option: category };
  const rarity = sel.rarity.filter((r) => MOD_RARITIES[kind].includes(r));
  if (rarity.length === 1) typeFilters['rarity'] = { option: rarity[0] };
  if (kind === 'base' && positive(sel.minItemLevel)) typeFilters['ilvl'] = { min: sel.minItemLevel };
  const filters: Record<string, unknown> = { type_filters: { disabled: false, filters: typeFilters } };
  const p = ctx.price;
  if (p && (positive(p.min) || positive(p.max))) {
    const price: Record<string, unknown> = { option: p.currency };
    if (positive(p.min)) price['min'] = p.min;
    if (positive(p.max)) price['max'] = p.max;
    filters['trade_filters'] = { filters: { price } };
  }

  const want = Object.keys(sel.mods)
    .filter((k) => possible.has(k))
    .map((k) => ({ stats: resolve(k), min: sel.mods[k] }))
    .filter((w) => w.stats.length);
  const stats = wantedGroups(sel.mode, want, sel.needN);
  // An id that is also wanted would make the search return nothing.
  const wantedIds = new Set(want.flatMap((w) => w.stats.map((s) => s.id)));
  const avoid = uniqueFilters(
    (sel.avoid ?? [])
      .filter((k) => possible.has(k) && !Object.hasOwn(sel.mods, k))
      .flatMap(resolve)
      .filter((s) => !wantedIds.has(s.id))
      .map((s) => ({ id: s.id })),
  );
  if (avoid.length) stats.push({ type: 'not', filters: avoid });

  const inner: Record<string, unknown> = { status: { option: ctx.status ?? 'securable' } };
  // Several types cannot go in one search: then any type of the category.
  if (bases.length === 1) inner['type'] = ctx.lang === 'pt' ? bases[0].pt : bases[0].en;
  inner['filters'] = filters;
  if (stats.length) inner['stats'] = stats;
  const query = { query: inner, sort: { price: 'asc' } };
  return { query, url: buildModTradeUrl(ctx.league ?? '', query), skipped };
}

export function buildModTradeUrl(league: string, query: Record<string, unknown>): string {
  return TRADE_SEARCH_BASE + encodeURIComponent(league.trim() || 'Standard') + '?q=' + encodeURIComponent(JSON.stringify(query));
}
