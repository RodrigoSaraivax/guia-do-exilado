import type { LiveCardState, LiveState } from '../../../../ipc/types';

const EXALTED = 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lBZGRNb2RUb1JhcmUiLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/ad7c366789/CurrencyAddModToRare.png';
const DIVINE = 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lNb2RWYWx1ZXMiLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/2986e220b3/CurrencyModValues.png';

// Trade site shape of one listing's item (for the hover box).
const DEMO_ITEM = {
  name: 'Rapture Mast',
  typeLine: 'Roaring Staff',
  baseType: 'Roaring Staff',
  rarity: 'Rare',
  frameType: 2,
  ilvl: 56,
  identified: true,
  properties: [{ name: 'Staff', values: [], displayMode: 0 }],
  requirements: [{ name: 'Level', values: [['52', 0]], displayMode: 0 }, { name: '[Intelligence|Int]', values: [['121', 0]], displayMode: 1 }],
  implicitMods: ['Grants Skill: Level 15 Firestorm'],
  explicitMods: ['+3 to Level of all Fire Spell Skills', '112% increased Spell Damage', '+38% to Fire Resistance', '+24 to maximum Mana', '18% increased Cast Speed'],
};

// Sample data for the browser preview (#/ferramentas?tab=live&demo=1 and #/live-card?demo=1); nothing here reaches the site.
export function demoLiveState(): LiveState {
  const now = Date.now();
  const url = 'https://pathofexile2.com/trade/search/poe2/Standard/demo';
  return {
    max: 10,
    maxSaved: 30,
    runMs: 60 * 60 * 1000,
    warnMs: 2 * 60 * 1000,
    searches: [
      { id: 's1', name: 'Cajado +3', league: 'Standard', searchId: 'demo1', url, status: 'live', reason: '', expiresAt: now + 21 * 60 * 1000, found: 2, maxPrice: { amount: 8, currency: 'divine', text: 'Divine Orb', image: DIVINE } },
      { id: 's2', name: 'Anel de vida', league: 'Standard', searchId: 'demo2', url, status: 'live', reason: '', expiresAt: now + 90 * 1000, found: 0, maxPrice: { amount: 40, currency: 'exalted', text: 'Exalted Orb', image: EXALTED } },
      { id: 's3', name: '', league: 'Standard', searchId: 'demo3', url, status: 'paused', reason: 'time', expiresAt: 0, found: 5, maxPrice: null },
      { id: 's4', name: 'Botas de velocidade', league: 'Standard', searchId: 'demo4', url, status: 'paused', reason: 'saved', expiresAt: 0, found: 0, maxPrice: { amount: 15, currency: 'exalted', text: 'Exalted Orb', image: EXALTED } },
    ],
    found: [
      { key: 'a', searchId: 's1', searchName: 'Cajado +3', at: now - 20_000, name: 'Rapture Mast', typeLine: 'Roaring Staff', rarity: 'Rare', icon: '', ilvl: 56, price: { amount: 6, currency: 'divine', text: 'Divine Orb', image: DIVINE }, online: false, tokenExp: now + 4 * 60 * 1000, canTravel: true, canWhisper: false, item: DEMO_ITEM },
      { key: 'b', searchId: 's1', searchName: 'Cajado +3', at: now - 7 * 60_000, name: 'Corpse Mast', typeLine: 'Voltaic Staff', rarity: 'Rare', icon: '', ilvl: 59, price: { amount: 7.5, currency: 'divine', text: 'Divine Orb', image: DIVINE }, online: true, tokenExp: 0, canTravel: false, canWhisper: true },
    ],
  };
}

export function demoLiveCard(panel: boolean): LiveCardState {
  const s = demoLiveState();
  return { searches: s.searches, rows: s.found, more: 1, warnings: [{ id: 's2', name: 'Anel de vida', expiresAt: Date.now() + 90 * 1000 }], sound: false, volume: 0, panel, ding: false };
}
