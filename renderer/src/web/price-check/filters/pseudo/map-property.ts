import type { StatFilter } from '../interfaces';
import { num, withRange } from '../util';
import type { ParsedItem } from '../../../../parser/item-parser';
import type { PriceDataService } from '../../trade/price-data.service';

// Like EE2: every waystone property starts off.
const MAP_PROPS: { label: RegExp; key: string; text: string; on: boolean }[] = [
  { label: /^Item Rarity$/, key: 'map_iir', text: 'Item Rarity', on: false },
  { label: /^(Monster )?Pack Size$/, key: 'map_packsize', text: 'Pack Size', on: false },
  { label: /^Monster Rarity$/, key: 'map_rare_monsters', text: 'Monster Rarity', on: false },
  { label: /^Monster Effectiveness$/, key: 'map_magic_monsters', text: 'Monster Effectiveness', on: false },
  { label: /^Waystone Drop Chance$/, key: 'map_bonus', text: 'Waystone Drop Chance', on: false },
  { label: /^(Increased )?Gold Found$/, key: 'map_gold', text: 'Gold Found', on: false },
  { label: /^Revives Available$/, key: 'map_revives', text: 'Revives Available', on: false },
];

export function mapFilters(item: ParsedItem, range: number): StatFilter[] {
  const out: StatFilter[] = [];
  for (const m of MAP_PROPS) {
    const p = item.properties.find((x) => m.label.test(x.label));
    const v = num(p?.value);
    if (v === null || v <= 0) continue;
    const r = withRange(v, range);
    out.push({ key: 'map:' + m.key, kind: 'map', tradeId: '', propKey: m.key, tag: 'property', text: `${m.text}: ${p!.value.replace(/^\+/, '')}`, value: v, enabled: m.on, min: r.min, max: r.max });
  }
  return out;
}

const MAP_MOD_COUNT_ID = 'pseudo.pseudo_number_of_affix_mods';
// Like EE2: 8 or more explicit mods is what sets a waystone's price, so that count comes checked.
const MAP_MOD_COUNT_MIN = 8;

export function mapModCountFilter(item: ParsedItem, data: Pick<PriceDataService, 'statId'>): StatFilter[] {
  if (item.rarity === 'Unique' || item.unidentified) return [];
  const n = item.mods.filter((m) => (m.kind === 'prefix' || m.kind === 'suffix') && m.origin !== 'desecrated' && m.origin !== 'crafted').length;
  // An unknown stat id makes the whole search fail.
  if (n < MAP_MOD_COUNT_MIN || !data.statId('# modifiers', ['pseudo'])) return [];
  return [{ key: MAP_MOD_COUNT_ID, kind: 'stat', tradeId: MAP_MOD_COUNT_ID, tag: 'pseudo', text: `${n} Modifiers`, value: n, enabled: true, min: n, max: null }];
}
