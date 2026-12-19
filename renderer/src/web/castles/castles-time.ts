import type { I18n } from '../i18n/i18n';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// "3 min", "2 h", "1 d": how long ago (or how long until) in short words.
export function span(i18n: I18n, ms: number): string {
  const m = Math.max(0, ms);
  if (m < MIN) return i18n.t('castles.time.now');
  if (m < HOUR) return i18n.t('castles.time.min', { n: Math.floor(m / MIN) });
  if (m < DAY) return i18n.t('castles.time.h', { n: Math.floor(m / HOUR) });
  return i18n.t('castles.time.d', { n: Math.floor(m / DAY) });
}

export function clockHM(i18n: I18n, at: number): string {
  return new Date(at).toLocaleTimeString(i18n.locale(), { hour: '2-digit', minute: '2-digit' });
}

export const parseTime = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
};
