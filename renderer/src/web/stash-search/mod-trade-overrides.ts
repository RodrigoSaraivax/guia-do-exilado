// Trade ids for lines whose game text differs from the site's (singular, "1 second", note in parentheses) or that the site
// splits by tablet type. Checked by hand against /api/trade2/data/stats and the price check's STAT_WORDINGS (18/12/2026).
// Tests: npm run test:mod-trade (every id must exist in the site data).
import type { ModKind } from './mod-selection';

export interface OverrideStat {
  id: string;
  neg?: boolean;
  // Only for these base types (English name); without it the id is for every type not listed in another entry's `types`.
  types?: string[];
}

const OVERSEER = ['Overseer Tablet'];

// Overseer Tablets keep their own id for the same text; every other tablet uses the second one.
const byOverseer = (overseer: string, other: string): OverrideStat[] => [
  { id: `explicit.stat_${overseer}`, types: OVERSEER },
  { id: `explicit.stat_${other}` },
];

const TABLET: Record<string, OverrideStat[]> = {
  '#% increased Gold found in Map': [{ id: 'explicit.stat_1276056105' }],
  'Map contains # additional Rare Chests': [{ id: 'explicit.stat_231864447' }],
  'Map has # additional random Modifiers': [{ id: 'explicit.stat_588512487' }],
  'Unstable Breaches in Map spawn # additional Rare Monsters when Stabilised': [{ id: 'explicit.stat_3762913035' }],
  'Slaying Rare Monsters in Map pauses the Delirium Mirror Timer for # seconds': [{ id: 'explicit.stat_2323782229' }],
  'The first # unearthed Runic Monsters will be Rare Monsters in Map': [{ id: 'explicit.stat_3963944561' }],
  'Expeditions contain # Additional Verisium Sentries in Map': [{ id: 'explicit.stat_1109460697' }],
  'Expeditions contain # buried Strongboxes in Map': [{ id: 'explicit.stat_181823691' }],
  'Expeditions contain # Vaal Relics in Map': [{ id: 'explicit.stat_2852112245' }],
  'Ritual Altars in Map allow rerolling Favours # additional times': [{ id: 'explicit.stat_120737942' }],
  'Map contains # additional Shrines': byOverseer('3042527515', '1468737867'),
  'Map contains # additional Strongboxes': byOverseer('3040603554', '3240183538'),
  'Map contains # additional Essences': byOverseer('2162684861', '395808938'),
  'Map contains # additional Azmeri Spirits': byOverseer('775597083', '358129101'),
  // The other id with this text (3490187949) is the unique items' one.
  'Map contains # additional Abysses': [{ id: 'explicit.stat_1070816711' }],
};

const RELIC: Record<string, OverrideStat[]> = {
  '+# metres to Dodge Roll distance': [{ id: 'sanctum.stat_1040593638' }],
  '# additional Rooms are revealed on the Trial Map': [{ id: 'sanctum.stat_386901949' }],
};

const BASE: Record<string, OverrideStat[]> = {
  'Loads # additional bolts': [{ id: 'explicit.stat_1967051901' }],
};

// Same text, one id per item class (the site adds "(Charm)" / "(Flask)").
const BASE_BY_CLASS: Record<string, Record<string, OverrideStat[]>> = {
  charms: { '#% increased Duration': [{ id: 'explicit.stat_2541588185' }] },
  lflasks: { '#% increased Duration': [{ id: 'explicit.stat_1256719186' }] },
  mflasks: { '#% increased Duration': [{ id: 'explicit.stat_1256719186' }] },
};

export const MOD_TRADE_OVERRIDES: Record<ModKind, Record<string, OverrideStat[]>> = { tablet: TABLET, relic: RELIC, base: BASE };

// `cls`: the base class id (file name in data/regex) when kind is "base".
export function tradeOverrides(kind: ModKind, cls = ''): Record<string, OverrideStat[]> {
  return kind === 'base' ? { ...BASE, ...BASE_BY_CLASS[cls] } : MOD_TRADE_OVERRIDES[kind];
}

// Lines with no stat on the trade site at all (checked the same day); the screen shows them as "no trade".
export const NO_TRADE: Record<ModKind, ReadonlySet<string>> = {
  tablet: new Set(),
  relic: new Set(),
  base: new Set([
    '+#% Surpassing chance to fire an additional Arrow',
    '#% increased Charges',
    '#% chance for Attack Hits to apply Incision',
    '#% chance to Daze on Hit',
    '#% chance to Pierce an Enemy',
    'Gain additional Stun Threshold equal to #% of maximum Energy Shield',
    'Gain additional Ailment Threshold equal to #% of maximum Energy Shield',
    '+# to Level of all Trap Skill Gems',
    '#% increased Critical Hit Chance with Traps',
    '+#% to Critical Damage Bonus with Traps',
  ]),
};
