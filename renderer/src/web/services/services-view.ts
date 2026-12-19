import type { BulkCategory, ServiceCategory, ServiceCurrency, ServiceEta, ServiceItem, ServiceKind, ServiceSchedule } from '../background/bridge';
import type { I18n } from '../i18n/i18n';

export type ServicesView = 'services' | 'market' | 'mine' | 'history';
export const VIEWS: readonly ServicesView[] = ['services', 'market', 'mine', 'history'];

export const SERVICE_TYPES: readonly ServiceCategory[] = ['ascendancy', 'boss', 'atlas', 'maps', 'campaign', 'craft', 'other'];
export const BULK_TYPES: readonly BulkCategory[] = ['abyss', 'gold', 'bases', 'expedition', 'relic', 'fragment', 'gem', 'tablet', 'trial', 'waystone', 'other'];
export const CURRENCIES: readonly ServiceCurrency[] = ['exalted', 'chaos', 'divine', 'mirror'];
export const ETAS: readonly ServiceEta[] = ['15m', '30m', '1h', 'deal'];
export const VOUCH_WAIT_MS = 15 * 60 * 1000;
export const STARS = [1, 2, 3, 4, 5] as const;
export const WEEK = [0, 1, 2, 3, 4, 5, 6] as const;
// Listings up at the same time per person; the Worker holds the same caps.
export const MAX_ACTIVE: Readonly<Record<ServiceKind, number>> = { service: 2, sell: 4 };

// Game pictures from the GGG image server (the same ones poe.ninja shows).
const CDN = 'https://web.poecdn.com/gen/image/';
export const CURRENCY_IMAGES: Readonly<Record<ServiceCurrency, string>> = {
  exalted: CDN + 'WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lBZGRNb2RUb1JhcmUiLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/ad7c366789/CurrencyAddModToRare.png',
  chaos: CDN + 'WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lSZXJvbGxSYXJlIiwic2NhbGUiOjEsInJlYWxtIjoicG9lMiJ9XQ/c0ca392a78/CurrencyRerollRare.png',
  divine: CDN + 'WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lNb2RWYWx1ZXMiLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/2986e220b3/CurrencyModValues.png',
  mirror: CDN + 'WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lEdXBsaWNhdGUiLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/26bc31680e/CurrencyDuplicate.png',
};
export const CURRENCY_NAMES: Readonly<Record<ServiceCurrency, string>> = { exalted: 'Exalted', chaos: 'Chaos', divine: 'Divine', mirror: 'Mirror' };

// One icon per category (names from ui/icon.component.ts).
export const TYPE_ICONS: Readonly<Record<string, string>> = {
  ascendancy: 'steps',
  boss: 'skull',
  atlas: 'compass',
  maps: 'map',
  campaign: 'route',
  craft: 'hammer',
  abyss: 'moon',
  gold: 'coins',
  bases: 'belt',
  expedition: 'pin',
  relic: 'library',
  fragment: 'spark',
  gem: 'gem',
  tablet: 'layers',
  trial: 'hourglass',
  waystone: 'diamond',
  other: 'star',
};

export const typesOf = (kind: ServiceKind): readonly string[] => (kind === 'service' ? SERVICE_TYPES : BULK_TYPES);
export const typeKey = (kind: ServiceKind, type: string): string => (kind === 'service' ? 'svc.type.' : 'svc.bulkType.') + type;

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const DAY_MIN = 1440;
const ALL_DAYS = 127;
const WEEKDAYS = 62;
const WEEKEND = 65;

// "3 min", "2 h", "4 d": a short span, for "ago" and "in" texts.
export function span(i18n: I18n, ms: number): string {
  const m = Math.max(0, ms);
  if (m < MIN) return i18n.t('svc.time.now');
  if (m < HOUR) return i18n.t('svc.time.min', { n: Math.floor(m / MIN) });
  if (m < DAY) return i18n.t('svc.time.h', { n: Math.floor(m / HOUR) });
  return i18n.t('svc.time.d', { n: Math.floor(m / DAY) });
}

// Up to 2 decimals, in the interface language ("1,5" / "1.5").
export function fmtAmount(n: number, lang: string): string {
  return (Math.round(n * 100) / 100).toLocaleString(lang === 'en' ? 'en-US' : 'pt-BR', { maximumFractionDigits: 2 });
}

const mod = (n: number, m: number) => ((n % m) + m) % m;
export const dayOn = (mask: number, day: number): boolean => (mask & (1 << mod(day, 7))) !== 0;

// Inside the declared hours right now? Worked out in the poster's own clock, so it is right for any viewer.
export function inHours(s: ServiceSchedule | null, now: number): boolean {
  if (!s) return false;
  const local = new Date(now + s.tz * MIN);
  const day = local.getUTCDay();
  const min = local.getUTCHours() * 60 + local.getUTCMinutes();
  if (s.fromMin === s.toMin) return dayOn(s.days, day);
  if (s.fromMin < s.toMin) return dayOn(s.days, day) && min >= s.fromMin && min <= s.toMin;
  return (dayOn(s.days, day) && min >= s.fromMin) || (dayOn(s.days, day - 1) && min <= s.toMin);
}

export interface ViewerHours {
  // Week days in the viewer's clock (the day each window starts).
  days: number;
  fromMin: number;
  toMin: number;
}

// The poster's hours moved to the viewer's time zone.
export function toViewer(s: ServiceSchedule, now: number): ViewerHours {
  // "All day" stays on the poster's days: shifting it would print a whole day on the wrong weekday.
  if (s.fromMin === s.toMin) return { days: s.days, fromMin: 0, toMin: 0 };
  const viewerTz = -new Date(now).getTimezoneOffset();
  const start = s.fromMin + viewerTz - s.tz;
  const shift = Math.floor(start / DAY_MIN);
  let days = 0;
  for (const d of WEEK) if (dayOn(s.days, d)) days |= 1 << mod(d + shift, 7);
  return { days, fromMin: mod(start, DAY_MIN), toMin: mod(s.toMin + viewerTz - s.tz, DAY_MIN) };
}

// "19h" / "19h30" in Portuguese, "19:00" in English.
function fmtTime(min: number, lang: string): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (lang === 'en') return `${h}:${String(m).padStart(2, '0')}`;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

function daysText(i18n: I18n, mask: number): string {
  if (mask === ALL_DAYS) return i18n.t('svc.days.all');
  if (mask === WEEKDAYS) return i18n.t('svc.days.weekdays');
  if (mask === WEEKEND) return i18n.t('svc.days.weekend');
  return WEEK.filter((d) => dayOn(mask, d))
    .map((d) => i18n.t('svc.day.' + d))
    .join(', ');
}

export function hoursText(i18n: I18n, h: ViewerHours): string {
  const lang = i18n.lang();
  const time = h.fromMin === h.toMin ? i18n.t('svc.days.allDay') : `${fmtTime(h.fromMin, lang)}–${fmtTime(h.toMin, lang)}`;
  return `${daysText(i18n, h.days)} · ${time}`;
}

// Value of one of each currency in Divine (poe.ninja). Without it: Chaos < Exalted < Divine < Mirror, then the amount.
export type DivRates = Partial<Record<ServiceCurrency, number>>;
const CURRENCY_RANK: Record<ServiceCurrency, number> = { chaos: 0, exalted: 1, divine: 2, mirror: 3 };

export function priceCompare(rates: DivRates | null, items: readonly ServiceItem[]): (a: ServiceItem, b: ServiceItem) => number {
  const r = rates && items.every((s) => (rates[s.currency] ?? 0) > 0) ? rates : null;
  if (r) return (a, b) => a.amount * r[a.currency]! - b.amount * r[b.currency]!;
  return (a, b) => CURRENCY_RANK[a.currency] - CURRENCY_RANK[b.currency] || a.amount - b.amount;
}

// Tier first, then the number of good vouches and the average.
const TIER_RANK: Record<string, number> = { none: 0, bronze: 1, silver: 2, gold: 3, platinum: 4 };
export function repCompare(a: ServiceItem, b: ServiceItem): number {
  return TIER_RANK[b.rep.tier] - TIER_RANK[a.rep.tier] || b.rep.count - a.rep.count || (b.rep.average ?? 0) - (a.rep.average ?? 0);
}

export function matches(s: ServiceItem, q: string): boolean {
  return !q || `${s.title} ${s.character} ${s.owner.name}`.toLowerCase().includes(q);
}
