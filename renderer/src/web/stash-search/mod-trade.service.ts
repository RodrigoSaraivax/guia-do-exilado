import { Injectable, computed, inject, signal } from '@angular/core';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { I18n } from '../i18n/i18n';
import { copyTradeRegex, type RegexCopyNote } from '../background/trade-regex-copy';
import { tradeSiteUrl } from '../background/trade-site';
import { DEFAULT_PRICE_CURRENCY, type PriceCurrency, type TradeStatGroup } from '../map-check/waystone-trade';
import { WaystoneTradeService } from '../map-check/waystone-trade.service';
import { type RegexModData, modTokens } from './mod-regex';
import { type ModKind, ModRegexStore, type ModSelection } from './mod-regex.store';
import { selectionSearch } from './mod-search';
import { type ModStatMatch, TRADE_STAT_GROUP, buildModTradeQuery, matchModStats, modDefs } from './mod-trade';
import { NO_TRADE, tradeOverrides } from './mod-trade-overrides';
import { BASE_CLASS_IDS } from './base-classes';

export interface ModTradePrice {
  currency: PriceCurrency;
  // 0 = no limit.
  min: number;
  max: number;
}

export interface ModTradeOpenResult {
  ok: boolean;
  // Wanted or avoided keys with no stat on the site (left out of the trade search).
  skipped: string[];
  // Keys left out of the copied regex (past the 250 characters or no token).
  cut: string[];
  copy: RegexCopyNote;
  url?: string;
  league?: string;
  error?: string;
}

const STATE_KEY = 'gde.regextrade.v1';
const OLD_KEY = 'gde.tablettrade.v1';
const DEFAULT_PRICE: ModTradePrice = { currency: DEFAULT_PRICE_CURRENCY, min: 0, max: 0 };

// League and currencies are shared with the Maps trade search and the price check.
@Injectable({ providedIn: 'root' })
export class ModTradeService {
  private cfg = inject(ConfigService);
  private names = inject(DataService);
  private store = inject(ModRegexStore);
  private site = inject(WaystoneTradeService);
  private i18n = inject(I18n);

  readonly leagues = this.site.leagues;
  readonly currencies = this.site.currencies;
  readonly league = computed(() => this.site.league());
  readonly price = signal<ModTradePrice>(this.loadPrice());

  private readonly stats = signal<TradeStatGroup[] | null>(null);
  private loading: Promise<string | null> | null = null;
  private readonly logged = new Set<string>();

  // "data"/"stats" are ours (file or site data missing); anything else came from the site.
  errorText(err: string | undefined): string {
    return !err || err === 'data' || err === 'stats' ? this.i18n.t('rxl.trade.fail') : this.i18n.t('mp.t.error', { msg: err });
  }

  setLeague(id: string): void {
    this.site.setLeague(id);
  }

  setPrice(p: Partial<ModTradePrice>): void {
    this.price.update((cur) => ({ ...cur, ...p }));
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify({ price: this.price() }));
    } catch {
      /* just not remembered */
    }
  }

  load(): Promise<string | null> {
    if (this.stats() && this.site.leagues().length) return Promise.resolve(null);
    this.loading ??= this.doLoad().finally(() => (this.loading = null));
    return this.loading;
  }

  // Reactive: lines the trade site has no stat for, for the chosen file (empty until the site data loads).
  noTrade(kind: ModKind, data: RegexModData | null, cls = ''): ReadonlySet<string> {
    const m = data && this.match(kind, data, cls);
    return new Set([...NO_TRADE[kind], ...(m ? m.missing.map((x) => x.id) : [])]);
  }

  match(kind: ModKind, data: RegexModData, cls = ''): ModStatMatch | null {
    const stats = this.stats();
    if (!stats) return null;
    if (this.cacheFor !== stats) {
      this.cache = new WeakMap();
      this.cacheFor = stats;
    }
    const perData = this.cache.get(data) ?? new Map<string, ModStatMatch>();
    this.cache.set(data, perData);
    const id = `${kind}:${cls}`;
    const hit = perData.get(id) ?? matchModStats(modDefs(data), stats, tradeOverrides(kind, cls), TRADE_STAT_GROUP[kind]);
    perData.set(id, hit);
    return hit;
  }

  private cache = new WeakMap<RegexModData, Map<string, ModStatMatch>>();
  private cacheFor: TradeStatGroup[] | null = null;

  // Copies the stash regex first (the player pastes it at the seller), then opens the trade site with the same choices.
  async open(kind: ModKind, sel: ModSelection): Promise<ModTradeOpenResult> {
    const fileId = kind === 'base' ? sel.cls : kind;
    const [err, own] = await Promise.all([this.load(), this.store.need(fileId)]);
    const data = own && sel.allMods && kind === 'base' ? await this.mergedAll(fileId) : own;
    if (!data) return { ok: false, skipped: [], cut: [], copy: null, error: 'data' };
    const lang = this.names.namesMode();
    const all = kind === 'base' && sel.allMods;
    const regex = selectionSearch({ kind, sel, data, tokens: modTokens(data, lang), lang, all });
    const copy = await copyTradeRegex(regex);
    const match = this.match(kind, data, sel.cls);
    if (!match) return { ok: false, skipped: [], cut: regex.cut, copy, error: err ?? 'stats' };
    this.logMissing(kind, fileId, match);
    const p = this.price();
    const league = this.site.league();
    const search = buildModTradeQuery(kind, sel, {
      data,
      stats: match.ids,
      league,
      status: this.cfg.config().price.listing,
      price: { currency: p.currency, min: p.min, max: p.max },
      lang,
      all,
    });
    const url = tradeSiteUrl(search.url, lang);
    await bridge.files.openExternal(url);
    return { ok: true, skipped: search.skipped, cut: regex.cut, copy, url, league };
  }

  private async mergedAll(own: string): Promise<RegexModData | null> {
    await Promise.all(BASE_CLASS_IDS.map((id) => this.store.need(id)));
    return this.store.merged(own, BASE_CLASS_IDS);
  }

  private async doLoad(): Promise<string | null> {
    const [err, d] = await Promise.all([this.site.load(), this.stats() ? null : bridge.price.data()]);
    if (d) {
      if (!d.ok) return d.error;
      this.stats.set(d.data.stats as TradeStatGroup[]);
    }
    return err;
  }

  // Never silent: lines with no id go to debug.log once per file.
  private logMissing(kind: ModKind, fileId: string, m: ModStatMatch): void {
    if (this.logged.has(fileId)) return;
    this.logged.add(fileId);
    const list = m.missing.filter((x) => !NO_TRADE[kind].has(x.id)).map((x) => ({ id: fileId, text: x.text }));
    if (list.length) bridge.price.logUnmatched(list);
  }

  // An old or hand-edited value falls back to the default; the tablet trade tab's old key is dropped.
  private loadPrice(): ModTradePrice {
    try {
      localStorage.removeItem(OLD_KEY);
      const parsed: unknown = JSON.parse(localStorage.getItem(STATE_KEY) ?? '{}');
      const raw = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>)['price'] : null;
      if (!raw || typeof raw !== 'object') return DEFAULT_PRICE;
      const o = raw as Record<string, unknown>;
      const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : 0);
      return {
        currency: typeof o['currency'] === 'string' && o['currency'] ? o['currency'].slice(0, 40) : DEFAULT_PRICE.currency,
        min: num(o['min']),
        max: num(o['max']),
      };
    } catch {
      return DEFAULT_PRICE;
    }
  }
}
