import { TRADE_EXCHANGE_BASE } from '../../background/trade-site';
import type { Listing, PricePlan } from '../filters/interfaces';

export function buildExchangeQuery(want: string, have: string[], listing: Listing, minimum?: number): unknown {
  return {
    engine: 'new',
    query: { status: { option: listing === 'any' ? 'any' : 'online' }, have, want: [want], ...(minimum ? { minimum } : {}) },
    sort: { have: 'asc' },
  };
}

// The exchange page opens with the search in the address, paying with `have`.
export function exchangeSiteUrl(league: string, want: string, have: string, listing: Listing, minimum?: number): string {
  const { query } = buildExchangeQuery(want, [have], listing, minimum) as { query: unknown };
  return `${TRADE_EXCHANGE_BASE}${encodeURIComponent(league)}?q=${encodeURIComponent(JSON.stringify({ exchange: query }))}`;
}

// A stack of 1 has nothing to filter.
export function exchangeMinimum(bulk: Pick<NonNullable<PricePlan['bulk']>, 'stack' | 'minStock'>): number | undefined {
  return bulk.minStock && bulk.stack > 1 ? bulk.stack : undefined;
}
