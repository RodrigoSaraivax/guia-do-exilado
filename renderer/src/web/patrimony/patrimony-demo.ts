// Browser test data for #/patrimonio?demo=1 (&reading=1: reading in progress; &lock=1: Update locked; &first=1: one chart point). Invented prices.
import type { PatrimonyItem, PatrimonyProgress, PatrimonyState } from '../../../../ipc/types';

const HEADHUNTER = 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQmVsdHMvVW5pcXVlcy9IZWFkaHVudGVyIiwidyI6MiwiaCI6MSwic2NhbGUiOjEsInJlYWxtIjoicG9lMiJ9XQ/24accb4eec/Headhunter.png';

const row = (name: string, qty: number, price: number | null, tab: string, kind: string, extra: Partial<PatrimonyItem> = {}): PatrimonyItem => ({ name, base: name, icon: '', qty, price, tab, kind, unique: false, ...extra });

const ITEMS: PatrimonyItem[] = [
  row('Divine Orb', 58, 1, 'Moedas', 'Currency'),
  row('Exalted Orb', 812, 1 / 115, 'Moedas', 'Currency'),
  row('Chaos Orb', 940, 1 / 280, 'Moedas', 'Currency'),
  row('Orb of Annulment', 31, 8 / 115, 'Moedas', 'Currency'),
  row('Regal Orb', 210, 1 / 115, 'Moedas', 'Currency'),
  row('Simulacrum', 6, 3.8, 'Fragmentos', 'Fragments'),
  row('Breachstone', 3, 1.4, 'Fragmentos', 'Fragments'),
  row('Blazing Flux', 40, 14 / 115, 'Expedição', 'Expedition'),
  row('Essence of Abrasion', 22, 18 / 115, 'Essências e runas', 'Essences'),
  row('Greater Iron Rune', 30, 9 / 115, 'Essências e runas', 'Runes'),
  row('Headhunter', 1, 41, 'Únicos', 'unique', { base: 'Heavy Belt', icon: HEADHUNTER, unique: true }),
  row('Glacier Coil', 1, null, 'Venda 1', '', { base: 'Sapphire Ring' }),
  row('Storm Bite', 1, null, 'Venda 1', '', { base: 'Gemini Bow' }),
  row('Doom Grip', 1, null, 'Venda 1', '', { base: 'Vaal Gauntlets' }),
];

const DAY = 24 * 60 * 60 * 1000;

export function demoPatrimonyProgress(step: number): PatrimonyProgress {
  return step < 4
    ? { stage: 'search', cat: ['currency', 'fragment', 'unique', 'all'][step], step: step + 1, steps: 4, items: 0, itemsTotal: 0, etaS: 0 }
    : { stage: 'fetch', cat: '', step: step - 3, steps: 8, items: (step - 4) * 10, itemsTotal: 80, etaS: Math.max(0, (12 - step) * 3) };
}

export function demoPatrimonyState(reading = false, readyAt = 0, first = false): PatrimonyState {
  const now = Date.now();
  const history = (first ? [184.6] : [150.2, 158.9, 155.4, 166.8, 169.1, 172.2, 184.6]).map((div, i, all) => ({ at: now - (all.length - 1 - i) * DAY, div }));
  return {
    account: 'Exilado#1234',
    league: 'Fate of the Vaal',
    reading,
    progress: reading ? demoPatrimonyProgress(6) : null,
    readyAt,
    saved: { league: 'Fate of the Vaal', account: 'Exilado#1234', at: now - 2 * 60 * 1000, pricesAt: now - 4 * 60 * 1000, exPerDiv: 115, unread: 12, capped: false, partial: null, items: ITEMS, off: ['Venda 1'], history },
  };
}
