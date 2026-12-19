import type { PricePlan, PricePreset, StatFilter } from './interfaces';
import { AUG_CLASSES, baseRuneSockets, ilvlCap, ilvlIrrelevant } from './item-classes';
import { pseudoFilters } from './pseudo/pseudo-mods';
import { emptyModifierFilter } from './pseudo/empty-modifiers';
import { applyQuality, propertyFilters } from './pseudo/item-property';
import { mapFilters, mapModCountFilter } from './pseudo/map-property';
import { applyAnointRules } from './pseudo/anointments';
import { applyRange } from './adjust-filters';
import type { ParsedItem } from '../../../parser/item-parser';
import type { PriceDataService } from '../trade/price-data.service';

// Like EE2's exact presets: at most 2% below the value.
const EXACT_PRESET_RANGE = 2;

export function applyPreset(item: ParsedItem, plan: PricePlan, stats: StatFilter[], unmatched: string[], range: number, preset: PricePreset, data: Pick<PriceDataService, 'oilsOf' | 'statId'>): PricePlan {
  const rarity = item.rarity;
  const isUnique = rarity === 'Unique';
  const isWaystone = plan.isWaystone;
  const isFlask = /Flasks$/.test(item.itemClass);
  const socketCount = plan.sockets.total;
  // Base with craft value: high ilvl, fractured or exceptional quality, not finished or corrupted.
  const fractured = item.mods.some((m) => m.origin === 'fractured');
  const craftingValue = (item.itemLevel ?? 0) >= ilvlCap(item.itemClass) - 15 || fractured || (item.quality ?? 0) > 20 || (item.itemClass === 'Jewels' && rarity === 'Magic') || socketCount > baseRuneSockets(item.itemClass);
  // Like EE2: crafted mods no longer make an item finished.
  const finished = (item.quality ?? 0) === 20;
  plan.canBase = !!plan.category && !isUnique && !isWaystone && !item.unidentified && !item.corrupted && (rarity === 'Rare' || rarity === 'Magic') && craftingValue && !finished && !/Charm|Relic|Tablet|Flask|Coin/.test(item.itemClass);
  const baseMode = preset === 'base' && plan.canBase;
  plan.preset = baseMode ? 'base' : 'pseudo';
  // Magic item priced by its base (see createItemPlan): its own mods are the search, not pseudo totals.
  const magicByBase = !baseMode && rarity === 'Magic' && plan.filters.byBase && !item.unidentified && !isWaystone && !isFlask && !/^(Charms|Relics|Tablets)$/.test(item.itemClass);
  // Uniques do not use pseudo mods (the price depends on each mod); waystones only use the properties; the base sums nothing.
  const pseudo = isWaystone || isUnique || baseMode || magicByBase || isFlask || item.itemClass === 'Tablets' ? [] : pseudoFilters(stats, range);
  // Like EE2: a unique's defences and damage come with its name, so they are not filters.
  const props = isWaystone ? [...mapFilters(item, range), ...mapModCountFilter(item, data)] : baseMode || isUnique ? [] : propertyFilters(item, range);
  plan.stats = [...tabletUses(item, stats, data), ...pseudo, ...props, ...stats];
  const empty = emptyModifierFilter(item, stats, isWaystone, baseMode);
  if (empty) plan.stats.push(empty);
  if (baseMode) {
    const f = plan.filters;
    f.byBase = true;
    f.reqLevel = { enabled: false, min: null, max: null };
    f.ilvl = { enabled: !!item.itemLevel && !ilvlIrrelevant(item.itemClass), min: item.itemLevel ? Math.min(item.itemLevel, ilvlCap(item.itemClass)) : null, max: null };
    // Like EE2's exact preset: a magic item keeps the magic rarity checked.
    f.rarity = { enabled: true, value: rarity === 'Magic' ? 'magic' : 'nonunique' };
    f.noFractured = !fractured;
    for (const x of stats) {
      // Like EE2: only tier 1-2 explicit mods checked; desecrated and crafted ones start unchecked.
      if (x.tag === 'explicit') x.enabled = !fractured && (x.tier ?? 9) <= 2;
      else if (x.tag === 'desecrated' || x.tag === 'crafted') x.enabled = false;
      else x.enabled = x.tag !== 'rune' && (x.tag !== 'implicit' || !fractured);
    }
  }
  if (magicByBase) for (const x of stats) if (!x.hidden && ['explicit', 'fractured', 'crafted', 'desecrated'].includes(x.tag)) x.enabled = true;
  // Relics, tablets and coins: all mods count (EE2 exact preset); a tablet's implicit comes with its base, so it stays off.
  if (!isUnique && /^(Relics|Tablets|Coins?)$/.test(item.itemClass)) for (const x of stats) if (!x.hidden) x.enabled = !(item.itemClass === 'Tablets' && x.tag === 'implicit');
  // Flasks (EE2 exact preset): only tier 1 and 2 mods.
  if (!isUnique && isFlask) for (const x of stats) if (!x.hidden) x.enabled = x.tag === 'explicit' ? (x.tier ?? 9) <= 2 : x.tag === 'implicit';
  // Quality: charm from 10 up, flask above 20, exceptional equipment above 20 (not rares).
  const q = item.quality ?? 0;
  if (item.itemClass === 'Charms') plan.filters.quality.enabled = q >= 10;
  else if (/Flasks$/.test(item.itemClass)) plan.filters.quality.enabled = q > 20;
  else if (AUG_CLASSES.has(item.itemClass) && q > 20 && rarity !== 'Rare') plan.filters.quality.enabled = true;
  // Uniques: variable-value mods and variants set the price; fixed ones, runes and the granted skill do not.
  // Like EE2, more than 3 of them all stay off (the player picks); without any, up to 3 fixed ones count.
  if (isUnique) {
    const visible = plan.stats.filter((s) => !s.hidden && s.kind === 'stat' && s.tag !== 'rune' && s.tag !== 'skill');
    const variable = visible.filter((s) => s.ranged || s.variant);
    const pick = variable.length ? variable : visible;
    for (const s of visible) s.enabled = pick.length <= 3 && pick.includes(s);
  }
  plan.stats = applyAnointRules(item, plan.stats, (text) => data.oilsOf(text));
  // Corruption enhancement is part of the price.
  for (const s of plan.stats) if (s.origin === 'corrupted' && !isWaystone && !s.hidden) s.enabled = true;
  // Twice corrupted: the price comes from the item type; no modifier enters by default (can be checked by hand).
  if (item.twiceCorrupted) {
    plan.statsIgnored = true;
    for (const s of plan.stats) if (s.kind === 'stat') s.enabled = false;
  }
  plan.unmatched = unmatched;
  plan.fixedRange = item.itemClass === 'Tablets';
  // Like EE2: relic mods exact; base preset and flasks at most 2%; uniques by the roll spread (see applyRange).
  plan.maxRange = item.itemClass === 'Relics' && !isUnique ? 0 : baseMode || (isFlask && !isUnique) ? EXACT_PRESET_RANGE : undefined;
  if (plan.maxRange !== undefined || isUnique) plan = applyRange(plan, range);
  // Defense and physical damage compared at quality 20: a 0% item is searched as if 20%.
  if (!baseMode && AUG_CLASSES.has(item.itemClass) && q < 20 && plan.stats.some((x) => x.kind === 'prop' && x.propKey && ['ar', 'ev', 'es', 'pdps'].includes(x.propKey))) {
    return applyQuality(plan, item, 20, range);
  }
  return plan;
}

// The site's tablet implicit carries the uses ("Adds ... to a Map\n# use remaining"): like EE2, the uses also become the pseudo, checked.
// Only when the site knows the pseudo: an unknown stat id makes the whole search fail.
function tabletUses(item: ParsedItem, stats: StatFilter[], data: Pick<PriceDataService, 'statId'>): StatFilter[] {
  const id = 'pseudo.pseudo_number_of_uses_remaining';
  if (item.itemClass !== 'Tablets' || stats.some((s) => s.tradeId === id) || !data.statId('# uses remaining (tablets)', ['pseudo'])) return [];
  const n = Number(/(\d+) uses? remaining/i.exec(stats.find((s) => s.tag === 'implicit')?.text ?? '')?.[1]);
  return n ? [{ key: id, kind: 'stat', tradeId: id, tag: 'pseudo', text: `${n} uses remaining (Tablets)`, value: n, enabled: true, min: n, max: null }] : [];
}
