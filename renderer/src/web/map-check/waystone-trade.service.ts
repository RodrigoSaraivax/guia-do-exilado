import { Injectable, inject, signal } from '@angular/core';
import { tradeSiteUrl } from '../background/trade-site';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { IconsService } from '../background/icons.service';
import { MapInfoService, rankOfSkulls } from './map-info.service';
import { SearchOpts } from './maps.state';
import {
  CorruptedState,
  DEFAULT_PRICE_CURRENCY,
  FlagState,
  PriceCurrency,
  TIER_MAX,
  TIER_MIN,
  TradeStatGroup,
  WaystoneRarity,
  WaystoneStatMatch,
  WaystoneTradeOptions,
  buildWaystoneTradeUrl,
  matchWaystoneStats,
  tradeIdsFor,
} from './waystone-trade';

export interface WaystoneTradeFilters {
  tierMin: number;
  tierMax: number;
  rarity: WaystoneRarity;
  corrupted: CorruptedState;
  delirious: FlagState;
  sanctified: FlagState;
  priceCurrency: PriceCurrency;
  priceMin: number;
  priceMax: number;
}

const DEFAULT_TRADE_FILTERS: WaystoneTradeFilters = {
  tierMin: 1,
  tierMax: 16,
  rarity: 'any',
  corrupted: 'any',
  delirious: 'any',
  sanctified: 'any',
  priceCurrency: DEFAULT_PRICE_CURRENCY,
  priceMin: 0,
  priceMax: 0,
};

export interface TradeCurrency {
  id: string;
  text: string;
  image?: string;
}

const FALLBACK_CURRENCIES: TradeCurrency[] = [
  { id: 'chaos', text: 'Chaos Orb' },
  { id: 'exalted', text: 'Exalted Orb' },
  { id: 'divine', text: 'Divine Orb' },
];

const FILTERS_KEY = 'gde.waystonetrade.v2';

// Item Quantity has no filter on the site.
type PropOption = 'itemRarity' | 'packSize' | 'dropChance' | 'monsterRarity' | 'effectiveness';
const PROP_FILTER: Record<string, PropOption> = {
  'p-rarity': 'itemRarity',
  'p-pack': 'packSize',
  'p-waystones': 'dropChance',
  'p-monsterRarity': 'monsterRarity',
  'p-effectiveness': 'effectiveness',
};

export interface WaystoneTradeResult {
  url: string;
  league: string;
  skipped: string[];
}

type StaticGroup = { id: string; entries: { id: string; text: string; image?: string }[] };

const POE_CDN = 'https://web.poecdn.com';

@Injectable({ providedIn: 'root' })
export class WaystoneTradeService {
  private cfg = inject(ConfigService);
  private data = inject(DataService);
  private maps = inject(MapInfoService);
  private icons = inject(IconsService);

  readonly filters = signal<WaystoneTradeFilters>(this.loadFilters());
  readonly leagues = signal<{ id: string; text: string }[]>([]);
  readonly currencies = signal<TradeCurrency[]>(FALLBACK_CURRENCIES);
  private readonly suggested = signal('');
  private readonly match = signal<WaystoneStatMatch | null>(null);
  private loading: Promise<string | null> | null = null;

  // The saved league while it still exists (kept offline or for a private league); otherwise the suggested one.
  league(): string {
    const saved = this.cfg.config().price.league;
    const list = this.leagues();
    if (saved && (!list.length || /\(PL\d+\)$/.test(saved) || list.some((l) => l.id === saved))) return saved;
    return this.suggested() || saved || 'Standard';
  }

  setLeague(id: string): void {
    if (id) this.cfg.patch('price', { league: id });
  }

  patchFilters(p: Partial<WaystoneTradeFilters>): void {
    this.filters.update((f) => ({ ...f, ...p }));
    try {
      localStorage.setItem(FILTERS_KEY, JSON.stringify(this.filters()));
    } catch {
      /* just not remembered */
    }
  }

  load(): Promise<string | null> {
    if (this.match() && this.leagues().length) return Promise.resolve(null);
    this.loading ??= this.doLoad().finally(() => (this.loading = null));
    return this.loading;
  }

  private async doLoad(): Promise<string | null> {
    const [l, d] = await Promise.all([bridge.price.leagues(), this.match() ? null : bridge.price.data()]);
    if (l.ok) {
      this.leagues.set(l.data.list);
      this.suggested.set(l.data.suggested);
    }
    if (d) {
      if (!d.ok) return d.error;
      const match = matchWaystoneStats(
        this.data.mapMods().filter((m) => m.id !== '000' && !m.legacy),
        d.data.stats as TradeStatGroup[],
      );
      this.match.set(match);
      const cur = (d.data.static as StaticGroup[]).find((g) => g.id === 'Currency')?.entries ?? [];
      // "sep" entries (empty text) only separate the groups on the site: left out.
      const list = cur.filter((e) => e.id !== 'sep' && e.text).map((e) => ({ id: e.id, text: e.text, image: e.image ? POE_CDN + e.image : '' }));
      if (list.length) this.currencies.set(list);
      // Never silent: modifiers with no id go to debug.log (and show as a warning on screen).
      if (match.missing.length) bridge.price.logUnmatched(match.missing);
    }
    return l.ok ? null : l.error;
  }

  currencyImage(c: TradeCurrency): string {
    return this.icons.get(c.text) || c.image || '';
  }

  private modsBy(o: SearchOpts): { avoid: string[]; want: string[] } {
    const mods = this.data.mapMods().filter((m) => m.id !== '000' && !m.legacy);
    const avoidMin = rankOfSkulls(Math.max(1, o.avoidSkulls));
    return {
      avoid: mods.filter((m) => !m.prop && this.maps.rank(m.id) >= avoidMin).map((m) => m.id),
      want: mods.filter((m) => this.maps.interest(m.id) >= Math.max(1, o.minStars)).map((m) => m.id),
    };
  }

  // Reactive: reads only signals.
  options(o: SearchOpts, f: WaystoneTradeFilters): { opts: WaystoneTradeOptions; skipped: string[] } {
    const match = this.match() ?? { ids: new Map(), missing: [] };
    const { avoid, want } = this.modsBy(o);
    const mins = this.cfg.config().mapInfo.mins ?? {};
    const opts: WaystoneTradeOptions = {
      tierMin: f.tierMin,
      tierMax: f.tierMax,
      rarity: f.rarity,
      corrupted: f.corrupted,
      delirious: f.delirious,
      sanctified: f.sanctified,
      price: { currency: f.priceCurrency, min: f.priceMin, max: f.priceMax },
      wantMode: o.all ? 'all' : 'any',
      status: this.cfg.config().price.listing,
    };
    const skipped: string[] = [];
    if (o.find) {
      const mods: string[] = [];
      const props: { id: string; prop: string }[] = [];
      for (const id of want) {
        const prop = this.data.mapMods().find((m) => m.id === id)?.prop;
        if (prop) props.push({ id, prop });
        else mods.push(id);
      }
      // Property minimums are always required on the site; in "any" mode only the most-starred ones become filters.
      const usable = props.filter((p) => PROP_FILTER[p.id]);
      const top = Math.max(0, ...usable.map((p) => this.maps.interest(p.id)));
      for (const { id, prop } of props) {
        const required = o.all || this.maps.interest(id) === top;
        if (required && PROP_FILTER[id]) opts[PROP_FILTER[id]] = Math.max(1, mins[prop] ?? 0);
        else skipped.push(id);
      }
      const r = tradeIdsFor(mods, match, 'want');
      opts.want = r.ids;
      // Before the site data loads every modifier looks unmatched: only report real misses.
      if (this.match()) skipped.push(...r.missing);
    }
    if (o.avoid) {
      const r = tradeIdsFor(avoid, match, 'avoid');
      opts.avoid = r.ids;
      if (this.match()) skipped.push(...r.missing);
    }
    return { opts, skipped };
  }

  async open(o: SearchOpts): Promise<WaystoneTradeResult | { error: string }> {
    const err = await this.load();
    if (err && !this.match()) return { error: err };
    const { opts, skipped } = this.options(o, this.filters());
    const league = this.league();
    const url = tradeSiteUrl(buildWaystoneTradeUrl(league, opts), this.data.namesMode());
    await bridge.files.openExternal(url);
    return { url, league, skipped };
  }

  // An old or hand-edited value falls back to the default.
  private loadFilters(): WaystoneTradeFilters {
    let raw: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(FILTERS_KEY) ?? '{}');
      raw = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return DEFAULT_TRADE_FILTERS;
    }
    const d = DEFAULT_TRADE_FILTERS;
    const num = (v: unknown, def: number, min: number, max: number): number =>
      typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
    const flag = (v: unknown): FlagState => (v === 'yes' || v === 'no' ? v : 'any');
    const tierMin = Math.round(num(raw['tierMin'], d.tierMin, TIER_MIN, TIER_MAX));
    return {
      tierMin,
      tierMax: Math.max(tierMin, Math.round(num(raw['tierMax'], d.tierMax, TIER_MIN, TIER_MAX))),
      rarity: (['any', 'normal', 'magic', 'rare'] as const).find((r) => r === raw['rarity']) ?? d.rarity,
      corrupted: flag(raw['corrupted']),
      delirious: flag(raw['delirious']),
      sanctified: flag(raw['sanctified']),
      priceCurrency: typeof raw['priceCurrency'] === 'string' && raw['priceCurrency'] ? raw['priceCurrency'] : d.priceCurrency,
      priceMin: num(raw['priceMin'], 0, 0, Number.MAX_SAFE_INTEGER),
      priceMax: num(raw['priceMax'], 0, 0, Number.MAX_SAFE_INTEGER),
    };
  }
}
