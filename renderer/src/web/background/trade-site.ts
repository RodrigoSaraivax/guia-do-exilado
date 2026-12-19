import type { PriceReply } from '../../../../ipc/types';

// GGG moved the PoE2 trade site to its own domain on 18/12/2026.
const TRADE_SITE = 'https://pathofexile2.com';
export const TRADE_SEARCH_BASE = `${TRADE_SITE}/trade/search/poe2/`;
export const TRADE_EXCHANGE_BASE = `${TRADE_SITE}/trade/exchange/poe2/`;
// New or old address: players still paste old links.
export const TRADE_SEARCH_LINK_RE = /^https:\/\/(?:(?:www\.|br\.)?pathofexile\.com\/trade2|pathofexile2\.com(?:\/[a-z]{2})?\/trade)\/search\//i;

// Searches are shared by every language, so a Portuguese game opens the site in Portuguese.
export function tradeSiteUrl(url: string, gameLang: 'en' | 'pt'): string {
  return gameLang === 'pt' ? url.replace(/^https:\/\/pathofexile2\.com\/trade\//, `${TRADE_SITE}/br/trade/`) : url;
}

// Statuses where the site did not read the hideout token (session, limit): the button stays for another try.
const TRAVEL_KEEP_STATUS = new Set([401, 403, 408, 429]);

// The site read the hideout token (it works once). A wait, the login check, an expired session or a server error keep it.
export function travelSpent(r: PriceReply<unknown>): boolean {
  if (r.ok) return true;
  if (r.code === 'league') return false;
  const st = r.status ?? 0;
  return st >= 400 && st < 500 && !TRAVEL_KEEP_STATUS.has(st);
}
