import { Injectable, computed, inject, signal } from '@angular/core';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { IconsService } from '../background/icons.service';
import { I18n } from '../i18n/i18n';
import { SelectOption } from '../ui/select.component';
import { ninjaImage } from '../ui/ninja-image';

// slug = part of the site address.
// Menu pictures: the same items poe.ninja shows for each category, from the GGG image server.
const KIND_IMG = (path: string): string => `https://web.poecdn.com/gen/image/${path}`;

export const KINDS: { id: string; label: string; slug: string; icon: string; image: string; section?: string }[] = [
  { id: 'Currency', label: 'eco.kind.Currency', slug: 'currency', icon: 'coins', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lNb2RWYWx1ZXMiLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/2986e220b3/CurrencyModValues.png') },
  { id: 'Fragments', label: 'eco.kind.Fragments', slug: 'fragments', icon: 'layers', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQnJlYWNoL0JyZWFjaHN0b25lIiwic2NhbGUiOjEsInJlYWxtIjoicG9lMiJ9XQ/d60587d724/Breachstone.png') },
  { id: 'Runes', label: 'eco.kind.Runes', slug: 'runes', icon: 'target', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvUnVuZXMvTGlnaHRuaW5nUnVuZSIsInNjYWxlIjoxLCJyZWFsbSI6InBvZTIifV0/98319b3998/LightningRune.png') },
  { id: 'SoulCores', label: 'eco.kind.SoulCores', slug: 'soul-cores', icon: 'gem', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvU291bENvcmVzL0dyZWF0ZXJTb3VsQ29yZU1hbmEiLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/1437190de2/GreaterSoulCoreMana.png') },
  { id: 'Essences', label: 'eco.kind.Essences', slug: 'essences', icon: 'drop', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvRXNzZW5jZS9HcmVhdGVyQXR0cmlidXRlRXNzZW5jZSIsInNjYWxlIjoxLCJyZWFsbSI6InBvZTIifV0/8a8cb823af/GreaterAttributeEssence.png') },
  { id: 'Idols', label: 'eco.kind.Idols', slug: 'idols', icon: 'hood', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvVG9ybWVudGVkU3Bpcml0U29ja2V0YWJsZXMvQXptZXJpU29ja2V0YWJsZU1vbmtleVNwZWNpYWwiLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/8ffc9986a0/AzmeriSocketableMonkeySpecial.png') },
  { id: 'UncutGems', label: 'eco.kind.UncutGems', slug: 'uncut-gems', icon: 'diamond', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvR2Vtcy9VbmN1dFN1cHBvcnRHZW0iLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/d1ffe1c951/UncutSupportGem.png') },
  { id: 'LineageSupportGems', label: 'eco.kind.LineageSupportGems', slug: 'lineage-support-gems', icon: 'branch', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvR2Vtcy9OZXcvTmV3U3VwcG9ydC9MaW5lYWdlL1dpbGRzaGFyZHMiLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/6d700adf17/Wildshards.png') },
  { id: 'Abyss', label: 'eco.kind.Abyss', slug: 'abyssal-bones', icon: 'skull', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQWJ5c3NhbEV5ZVNvY2tldGFibGVzL1RlY3JvZHNHYXplIiwic2NhbGUiOjEsInJlYWxtIjoicG9lMiJ9XQ/ef2a9355b4/TecrodsGaze.png') },
  { id: 'Ritual', label: 'eco.kind.Ritual', slug: 'omens', icon: 'flame', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvT21lbnMvVm9vZG9vT21lbnMzUmVkIiwic2NhbGUiOjEsInJlYWxtIjoicG9lMiJ9XQ/9cfdcc9e1a/VoodooOmens3Red.png') },
  { id: 'Expedition', label: 'eco.kind.Expedition', slug: 'expedition', icon: 'compass', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvRXhwZWRpdGlvbi9CYXJ0ZXJSZWZyZXNoQ3VycmVuY3kiLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/8a4fe1f468/BarterRefreshCurrency.png') },
  { id: 'Delirium', label: 'eco.kind.Delirium', slug: 'liquid-emotions', icon: 'moon', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvRGlzdGlsbGVkRW1vdGlvbnMvRGlzdGlsbGVkUGFyYW5vaWEiLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/279e807e8f/DistilledParanoia.png') },
  { id: 'Breach', label: 'eco.kind.Breach', slug: 'breach-catalyst', icon: 'spark', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQnJlYWNoL0JyZWFjaENhdGFseXN0TWFuYSIsInNjYWxlIjoxLCJyZWFsbSI6InBvZTIifV0/61d3a7a832/BreachCatalystMana.png') },
  { id: 'Verisium', label: 'eco.kind.Verisium', slug: 'verisium', icon: 'hammer', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvRXhwZWRpdGlvbjIvUmVmaW5lZFZlcmlzaXVtIiwic2NhbGUiOjEsInJlYWxtIjoicG9lMiJ9XQ/35616acb9f/RefinedVerisium.png') },
  { id: 'UniqueWeapons', label: 'eco.kind.UniqueWeapons', slug: 'unique-weapons', icon: 'sword', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvV2VhcG9ucy9PbmVIYW5kV2VhcG9ucy9PbmVIYW5kTWFjZXMvVW5pcXVlcy9Nam9sbmVyIiwidyI6MiwiaCI6Mywic2NhbGUiOjEsInJlYWxtIjoicG9lMiJ9XQ/9216de28a2/Mjolner.png'), section: 'eco.uniques' },
  { id: 'UniqueArmours', label: 'eco.kind.UniqueArmours', slug: 'unique-armours', icon: 'armour', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvQXJtb3Vycy9HbG92ZXMvVW5pcXVlcy9NYWxpZ2Fyb3NWaXJ0dW9zaXR5IiwidyI6MiwiaCI6Miwic2NhbGUiOjEsInJlYWxtIjoicG9lMiJ9XQ/08f6808733/MaligarosVirtuosity.png'), section: 'eco.uniques' },
  { id: 'UniqueAccessories', label: 'eco.kind.UniqueAccessories', slug: 'unique-accessories', icon: 'amuletIc', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvQmVsdHMvVW5pcXVlcy9IZWFkaHVudGVyIiwidyI6MiwiaCI6MSwic2NhbGUiOjEsInJlYWxtIjoicG9lMiJ9XQ/24accb4eec/Headhunter.png'), section: 'eco.uniques' },
  { id: 'UniqueFlasks', label: 'eco.kind.UniqueFlasks', slug: 'unique-flasks', icon: 'heart', image: KIND_IMG('WzksMTQseyJmIjoiMkRJdGVtcy9GbGFza3MvVW5pcXVlcy9MYXZpYW5nYXNTcGlyaXQiLCJ3IjoxLCJoIjoyLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIiwibGV2ZWwiOjF9XQ/ef79cd6b0d/LaviangasSpirit.png'), section: 'eco.uniques' },
  { id: 'UniqueCharms', label: 'eco.kind.UniqueCharms', slug: 'unique-charms', icon: 'bolt', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvQ2hhcm1zL1VuaXF1ZXMvUnVieVVuaXF1ZUNoYXJtIiwidyI6MSwiaCI6MSwic2NhbGUiOjEsInJlYWxtIjoicG9lMiJ9XQ/f88d02b00c/RubyUniqueCharm.png'), section: 'eco.uniques' },
  { id: 'UniqueJewels', label: 'eco.kind.UniqueJewels', slug: 'unique-jewels', icon: 'globe', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvSmV3ZWxzL1VuaXF1ZXMvR3JhbmRTcGVjdHJ1bV9SdWJ5IiwidyI6MSwiaCI6MSwic2NhbGUiOjEsInJlYWxtIjoicG9lMiJ9XQ/8d964b3e88/GrandSpectrum_Ruby.png'), section: 'eco.uniques' },
  { id: 'UniqueRelics', label: 'eco.kind.UniqueRelics', slug: 'unique-relics', icon: 'bookmark', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvUmVsaWNzL1JlbGljVW5pcXVlMXgzIiwidyI6MSwiaCI6Mywic2NhbGUiOjEsInJlYWxtIjoicG9lMiJ9XQ/9a0c871b8b/RelicUnique1x3.png'), section: 'eco.uniques' },
  { id: 'UniqueTablets', label: 'eco.kind.UniqueTablets', slug: 'unique-tablets', icon: 'map', image: KIND_IMG('WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvUHJlY3Vyc29yVGFibGV0cy9QcmVjdXJzb3JUYWJsZXRBYnlzc1VuaXF1ZTEiLCJ3IjoxLCJoIjoxLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/a5c2d8a638/PrecursorTabletAbyssUnique1.png'), section: 'eco.uniques' },
];

export interface Row {
  kind: string;
  id: string;
  name: string;
  // Uniques only.
  base?: string;
  listings?: number | null;
  icon: string;
  div: number;
  ex: number | null;
  change: number | null;
  // Derived from the daily change.
  series: number[];
  detailsId: string;
  noPrice?: boolean;
}

export type SortKey = 'name' | 'div' | 'ex' | 'change';

export interface Fav {
  k: string;
  id: string;
  // Kept so a favorite with no price can still be listed.
  n?: string;
}

export const FAV_KEY = 'gde.econ.fav.v1';

@Injectable()
export class EconomyState {
  private cfg = inject(ConfigService);
  private game = inject(DataService);
  private i18n = inject(I18n);
  private icons = inject(IconsService);

  readonly league = signal('');
  readonly mode = signal<'currency' | 'converter'>('currency');
  readonly searching = computed(() => this.filter().trim().length > 0);
  readonly leagues = signal<{ id: string; text: string }[]>([]);

  readonly view = signal<string>(this.loadFavs().length ? 'fav' : 'Currency');

  readonly filter = signal('');
  // Counts the loads still running: a quick second click must not clear the first one's spinner.
  private readonly loads = signal(0);
  readonly busy = computed(() => this.loads() > 0);
  readonly error = signal('');
  readonly sortKey = signal<SortKey>('div');
  readonly sortDesc = signal(true);
  readonly selected = signal<{ kind: string; id: string } | null>(null);
  readonly favs = signal<Fav[]>(this.loadFavs());

  readonly data = signal<Record<string, Row[]>>({});

  private rates: Record<string, number> = {};

  readonly times = signal<Record<string, number>>({});
  readonly unpriced = signal<Record<string, Record<string, { name: string; image: string }>>>({});

  readonly currencyRows = computed(() => this.data()['Currency'] ?? []);

  readonly quotes = computed(() => {
    const cur = this.currencyRows();
    const find = (id: string) => cur.find((r) => r.id === id);
    const exRate = this.rates['exalted'] ?? 0;
    const out: { name: string; icon: string; text: string }[] = [];
    const div = find('divine');
    if (div && exRate) out.push({ name: this.game.gameName(div.name), icon: div.icon, text: `${this.fmt(exRate)} ex` });
    const chaos = find('chaos');
    if (chaos && exRate) out.push({ name: this.game.gameName(chaos.name), icon: chaos.icon, text: `${this.fmt(chaos.div * exRate)} ex` });
    const mirror = cur.find((r) => /^mirror/i.test(r.id));
    if (mirror) out.push({ name: this.game.gameName(mirror.name), icon: mirror.icon, text: `${this.fmt(mirror.div)} div` });
    return out;
  });

  readonly leagueOptions = computed<SelectOption[]>(() => this.leagues().map((l) => ({ value: l.id, label: l.text })));

  readonly detail = computed<Row | null>(() => {
    const s = this.selected();
    return s ? ((this.data()[s.kind] ?? []).find((r) => r.id === s.id) ?? null) : null;
  });

  readonly convFrom = signal('divine');
  readonly convTo = signal('exalted');
  readonly convAmount = signal(1);

  async start(): Promise<void> {
    this.loads.update((n) => n + 1);
    try {
      const l = await bridge.price.leagues();
      if (!l.ok) throw new Error(l.error);
      this.leagues.set(l.data.list);
      const wanted = this.cfg.config().price.league;
      this.league.set(wanted && l.data.list.some((x) => x.id === wanted) ? wanted : l.data.suggested);
      await this.loadView();
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.loads.update((n) => Math.max(0, n - 1));
    }
  }

  // Currency is always loaded (cards and converter).
  private async loadView(force = false): Promise<void> {
    this.loads.update((n) => n + 1);
    this.error.set('');
    try {
      const need = new Set<string>(['Currency']);
      if (this.view() === 'fav') this.favs().forEach((f) => need.add(f.k));
      else need.add(this.view());
      // The answer comes from memory unless the prices are old.
      await Promise.all([...need].map((k) => this.loadKind(k, force)));
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.loads.update((n) => Math.max(0, n - 1));
    }
  }

  async loadKind(kind: string, force = false): Promise<void> {
    await this.icons.load();
    const league = this.league();
    const r = await bridge.price.ninja(league, kind, force);
    if (!r.ok) throw new Error(r.error);
    if (!r.data || league !== this.league()) return;
    const at = r.data.at;
    const exRate = r.data.rates['exalted'];
    if (kind === 'Currency' || !Object.keys(this.rates).length) this.rates = r.data.rates;
    const rows: Row[] = Object.entries(r.data.lines).map(([id, l]) => ({
      kind,
      id,
      name: l.name,
      base: l.base,
      listings: l.listings,
      icon: l.base ? ninjaImage(l.image) : this.icons.get(l.name) || ninjaImage(l.image),
      div: l.value,
      ex: exRate ? l.value * exRate : null,
      change: l.change,
      series: this.series(l.value, l.change, l.spark ?? []),
      detailsId: l.detailsId,
    }));
    this.data.update((d) => ({ ...d, [kind]: rows }));
    this.unpriced.update((u) => ({ ...u, [kind]: r.data!.unpriced ?? {} }));
    this.times.update((t) => ({ ...t, [kind]: at }));
  }

  // The source gives the accumulated change of each day; converted back into the price in Divine.
  private series(now: number, total: number | null, spark: number[]): number[] {
    if (!spark.length || total === null || total <= -100) return [];
    const base = now / (1 + total / 100);
    return spark.map((p) => base * (1 + p / 100));
  }

  // If it fails, the old prices stay.
  async refresh(): Promise<void> {
    if (!this.leagues().length) return this.start();
    this.loads.update((n) => n + 1);
    try {
      const l = await bridge.price.leagues(true);
      if (l.ok) this.leagues.set(l.data.list);
      const need = new Set<string>(['Currency', ...(this.view() === 'fav' ? this.favs().map((f) => f.k) : [this.view()])]);
      this.data.update((d) => Object.fromEntries(Object.entries(d).filter(([k]) => need.has(k))));
      this.times.update((t) => Object.fromEntries(Object.entries(t).filter(([k]) => need.has(k))));
      await this.loadView(true);
      await this.loadAllForSearch();
    } finally {
      this.loads.update((n) => Math.max(0, n - 1));
    }
  }

  async setLeague(id: string): Promise<void> {
    this.league.set(id);
    this.data.set({});
    this.times.set({});
    this.selected.set(null);
    this.loadingAll = '';
    await this.loadView();
    await this.loadAllForSearch();
  }

  loadingAll = '';

  async loadAllForSearch(): Promise<void> {
    if (!this.filter().trim()) return;
    const league = this.league();
    const missing = KINDS.map((k) => k.id).filter((k) => !this.data()[k]);
    if (!missing.length || this.loadingAll === league) return;
    this.loadingAll = league;
    this.loads.update((n) => n + 1);
    try {
      await Promise.all(missing.map((k) => this.loadKind(k).catch(() => undefined)));
    } finally {
      if (this.loadingAll === league) this.loadingAll = '';
      this.loads.update((n) => Math.max(0, n - 1));
    }
  }

  async setView(v: string): Promise<void> {
    this.view.set(v);
    this.selected.set(null);
    await this.loadView();
  }

  isFav(r: Row): boolean {
    return this.favs().some((f) => f.k === r.kind && f.id === r.id);
  }

  toggleFav(r: Row, ev?: Event): void {
    ev?.stopPropagation();
    this.favs.update((l) => (this.isFav(r) ? l.filter((f) => !(f.k === r.kind && f.id === r.id)) : [...l, { k: r.kind, id: r.id, n: r.name }]));
  }

  // A favorite with no price (unlisted, or its category failed) still gets a row, or it would count in the menu but never show.
  favRows(): Row[] {
    const all = this.data();
    const out: Row[] = [];
    for (const f of this.favs()) {
      const list = all[f.k];
      if (!list && this.busy()) continue;
      const row = list?.find((r) => r.id === f.id);
      if (row) {
        out.push(row);
        continue;
      }
      const u = this.unpriced()[f.k]?.[f.id];
      const name = u?.name || f.n || f.id;
      const icon = this.icons.get(name) || ninjaImage(u?.image ?? '');
      out.push({ kind: f.k, id: f.id, name, icon, div: 0, ex: null, change: null, series: [], detailsId: '', noPrice: true });
    }
    return out;
  }

  orbIcon(name: string): string {
    return this.icons.get(name);
  }

  kindLabel(kind: string): string {
    return this.game.term('kind.' + kind);
  }

  nm(name: string): string {
    return this.game.gameName(name);
  }

  fmt(n: number): string {
    // Tiny prices keep two significant digits so they never show as 0.
    if (n > 0 && n < 0.01) return n.toLocaleString(this.i18n.locale(), { maximumSignificantDigits: 2 });
    const r = n >= 100 ? Math.round(n) : n >= 10 ? Math.round(n * 10) / 10 : Math.round(n * 100) / 100;
    return r.toLocaleString(this.i18n.locale());
  }

  private loadFavs(): Fav[] {
    try {
      // A damaged value must not stop the tab from opening.
      const raw: unknown = JSON.parse(localStorage.getItem(FAV_KEY) ?? '[]');
      return Array.isArray(raw) ? raw.filter((f): f is Fav => !!f && typeof f === 'object' && typeof f.k === 'string' && typeof f.id === 'string') : [];
    } catch {
      return [];
    }
  }
}
