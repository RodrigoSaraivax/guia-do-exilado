import type { ServiceItem, ServiceKind, ServiceRequest, ServiceSchedule, ServicesMe } from '../background/bridge';

// Sample data for the browser test (#/servicos?demo=1); never used in the app.
export const DEMO_LEAGUE = 'Conquerors of Wraeclast';
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const BR = -180;
const EU = 60;
const WEEKDAYS = 62;
const WEEKEND = 65;
const ALL = 127;

// Hours that are (or are not) open right now in the poster's time zone, so every pill state shows.
function hours(tz: number, open: boolean, days = ALL): ServiceSchedule {
  const local = new Date(Date.now() + tz * MIN);
  const now = local.getUTCHours() * 60 + local.getUTCMinutes();
  const at = (d: number) => (((now + d) % 1440) + 1440) % 1440;
  const round = (m: number) => Math.floor(m / 30) * 30;
  return open ? { days, fromMin: round(at(-90)), toMin: round(at(180)), tz } : { days, fromMin: round(at(240)), toMin: round(at(480)), tz };
}

interface DemoOwner {
  character: string;
  name: string;
  tier: ServiceItem['rep']['tier'];
  count: number;
  average: number | null;
}
const BRASA: DemoOwner = { character: 'BrasaViva', name: 'brasa', tier: 'gold', count: 87, average: 4.9 };
const MARTELO: DemoOwner = { character: 'MarteloDeCobre', name: 'martelo', tier: 'platinum', count: 128, average: 5 };
const NOTURNO: DemoOwner = { character: 'GuiaNoturno', name: 'noturno', tier: 'silver', count: 43, average: 4.8 };
const ESTRELA: DemoOwner = { character: 'EstrelaGelida', name: 'estrela', tier: 'bronze', count: 9, average: 4.6 };
const NOVATO: DemoOwner = { character: 'Ferreiro_Novo', name: 'ferreiro', tier: 'none', count: 1, average: null };

let nextId = 1;
function item(kind: ServiceKind, o: DemoOwner, fields: Partial<ServiceItem> & Pick<ServiceItem, 'type' | 'title' | 'amount' | 'currency'>, ageH: number): ServiceItem {
  const created = Date.now() - ageH * HOUR;
  return {
    id: nextId++,
    kind,
    qty: null,
    minQty: null,
    eta: null,
    needs: '',
    schedule: null,
    details: '',
    league: DEMO_LEAGUE,
    character: o.character,
    verified: true,
    owner: { id: String(1000 + nextId), name: o.name },
    rep: { count: o.count, average: o.average, tier: o.tier },
    createdAt: created,
    expiresAt: created + 7 * DAY,
    ...fields,
  };
}

export function demoServices(kind: ServiceKind): ServiceItem[] {
  nextId = kind === 'service' ? 1 : 100;
  if (kind === 'sell') {
    return [
      item('sell', BRASA, { type: 'bases', title: 'Heavy Belt', amount: 0.1, currency: 'divine', qty: 1200, minQty: 30, schedule: hours(BR, true) }, 3),
      item('sell', NOTURNO, { type: 'waystone', title: 'Waystone (Tier 15)', amount: 2, currency: 'exalted', qty: 85, minQty: 20, schedule: hours(BR, false, WEEKDAYS) }, 8),
      item('sell', NOTURNO, { type: 'tablet', title: 'Breach Precursor Tablet', amount: 8, currency: 'chaos', qty: 64, minQty: 10, schedule: hours(EU, true) }, 20),
      item('sell', ESTRELA, { type: 'gold', title: 'Quad tab de raros (nível 80+)', amount: 4, currency: 'divine', qty: 10, minQty: 1, schedule: hours(BR, false, WEEKEND), details: 'Entrego no meu esconderijo.' }, 30),
      item('sell', MARTELO, { type: 'trial', title: 'Djinn Barya', amount: 1, currency: 'divine', qty: 20, minQty: 5, schedule: hours(EU, true) }, 50),
      item('sell', NOVATO, { type: 'expedition', title: 'Expedition Logbook', amount: 1.5, currency: 'divine', qty: 12, minQty: 2, schedule: null }, 60),
    ];
  }
  return [
    item('service', BRASA, { type: 'ascendancy', title: '4ª Ascensão (Trial of the Sekhemas)', amount: 1.5, currency: 'divine', eta: '30m', needs: 'Ter as chaves do Trial', schedule: hours(BR, true, WEEKDAYS), details: 'Trial completo, você só entra e pega o ponto.' }, 2),
    item('service', MARTELO, { type: 'boss', title: 'Arbiter of Ash', amount: 2, currency: 'divine', eta: '15m', needs: 'Os fragmentos do Arbiter', schedule: hours(EU, true, WEEKEND | 32), details: 'O loot é todo seu. Combine antes de abrir.' }, 1),
    item('service', NOTURNO, { type: 'atlas', title: 'Desbloquear as cidadelas', amount: 120, currency: 'exalted', eta: '1h', needs: 'Waystones T15 ou mais', schedule: hours(BR, false, 42) }, 5),
    item('service', ESTRELA, { type: 'campaign', title: 'Campanha rápida até o Ato 4', amount: 60, currency: 'exalted', eta: 'deal', schedule: hours(BR, false, WEEKEND), details: 'Puxo você pela campanha, sem pressa.' }, 3),
    item('service', NOVATO, { type: 'craft', title: 'Arco com mods bons', amount: 300, currency: 'chaos', eta: 'deal', needs: 'A base do arco', schedule: null }, 30),
    item('service', NOTURNO, { type: 'maps', title: 'Mapa T16 com chefe', amount: 0.5, currency: 'mirror', eta: '1h', schedule: hours(EU, true) }, 70),
  ];
}

export function demoMe(): ServicesMe {
  const now = Date.now();
  const link = { id: 9, character: 'ExiladoDemo', account: 'Exilado#1234', league: DEMO_LEAGUE, verified: true, verifiedAt: now - 3 * DAY };
  const me: DemoOwner = { character: link.character, name: 'exilado', tier: 'bronze', count: 6, average: 4.7 };
  nextId = 900;
  const own = (s: ServiceItem, leftH: number): ServiceItem => ({ ...s, owner: { id: '9999', name: 'exilado' }, expiresAt: now + leftH * HOUR });
  return {
    loggedIn: true,
    user: { id: '9999', name: 'exilado' },
    links: [link, { id: 10, character: 'ReservaDemo', account: 'Exilado#1234', league: DEMO_LEAGUE, verified: false, verifiedAt: null }],
    services: [
      own(item('service', me, { type: 'boss', title: 'Xesht no Ato 2', amount: 2, currency: 'divine', eta: '15m', schedule: hours(BR, true, WEEKDAYS) }, 24), 6 * 24),
      own(item('sell', me, { type: 'bases', title: 'Utility Belt', amount: 0.12, currency: 'divine', qty: 300, minQty: 30, schedule: hours(BR, false) }, 96), 3 * 24),
      own(item('sell', me, { type: 'waystone', title: 'Waystone (Tier 16)', amount: 5, currency: 'exalted', qty: 40, minQty: 5, schedule: hours(BR, true) }, 150), 18),
    ],
    rep: { count: 6, average: 4.7, tier: 'bronze' },
    verifyUrl: 'https://discord.com/channels/0/0',
  };
}

export function demoRequests(): ServiceRequest[] {
  const now = Date.now();
  return [
    { id: 1, serviceId: 1, character: 'BrasaViva', title: '4ª Ascensão (Trial of the Sekhemas)', qty: null, kind: 'service', createdAt: now - 3 * HOUR, canVouch: true, vouched: false },
    { id: 2, serviceId: 101, character: 'BrasaViva', title: "Greater Jeweller's Orb", qty: 20, kind: 'sale', createdAt: now - 20 * MIN, canVouch: false, vouched: false },
    { id: 3, serviceId: 2, character: 'MarteloDeCobre', title: 'Arbiter of Ash', qty: null, kind: 'service', createdAt: now - 2 * DAY, canVouch: false, vouched: true },
  ];
}
