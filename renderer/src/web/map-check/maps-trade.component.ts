import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, inject, signal } from '@angular/core';
import { DataService } from '../background/data.service';
import { IconsService } from '../background/icons.service';
import { COPY_NOTE_MS, RegexCopyNote, copyTradeRegex } from '../background/trade-regex-copy';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { SelectComponent, SelectOption } from '../ui/select.component';
import { MapInfoService } from './map-info.service';
import { MapsState } from './maps.state';
import { FlagState, TIER_MAX, TIER_MIN, WaystoneRarity } from './waystone-trade';
import { WaystoneTradeFilters, WaystoneTradeService } from './waystone-trade.service';

type FlagKey = 'corrupted' | 'delirious' | 'sanctified';

const FLAGS: { key: FlagKey; icon: string }[] = [
  { key: 'corrupted', icon: 'Vaal Orb' },
  { key: 'delirious', icon: 'Simulacrum Splinter' },
  { key: 'sanctified', icon: 'Omen of Sanctification' },
];

const FLAG_ORDER: FlagState[] = ['any', 'yes', 'no'];

@Component({
  selector: 'app-maps-trade',
  host: { style: 'display: contents' },
  imports: [TPipe, IconComponent, SelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './maps-trade.component.html',
  styleUrls: ['./shared.scss', './maps-search-result.component.scss', './maps-trade.component.scss'],
})
export class MapsTradeComponent {
  protected readonly data = inject(DataService);
  protected readonly trade = inject(WaystoneTradeService);
  protected readonly state = inject(MapsState);
  private readonly maps = inject(MapInfoService);
  private readonly icons = inject(IconsService);
  private readonly i18n = inject(I18n);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly rarities: WaystoneRarity[] = ['any', 'normal', 'magic', 'rare'];
  protected readonly flags = FLAGS;
  protected readonly busy = signal(false);
  protected readonly copyNote = signal<RegexCopyNote>(null);
  private noteTimer: ReturnType<typeof setTimeout> | undefined;

  // The current league stays listed even before the list loads (or offline).
  protected readonly leagueOptions = computed<SelectOption[]>(() => {
    const cur = this.trade.league();
    const opts = this.trade.leagues().map((l) => ({ value: l.id, label: l.text }));
    return opts.some((o) => o.value === cur) ? opts : [{ value: cur, label: cur }, ...opts];
  });

  protected readonly currencyOptions = computed<SelectOption[]>(() => {
    const opts = this.trade.currencies().map((c) => ({ value: c.id, label: this.data.gameName(c.text), image: this.trade.currencyImage(c) }));
    // The saved currency stays listed even if the site list does not have it (yet).
    const cur = this.trade.filters().priceCurrency;
    return opts.some((o) => o.value === cur) ? opts : [{ value: cur, label: cur }, ...opts];
  });

  private readonly plan = computed(() => this.trade.options(this.state.sOpt(), this.trade.filters()));
  protected readonly skipped = computed(() => this.plan().skipped.map((id) => this.maps.label(id)));

  protected readonly filterLine = computed(() => {
    const f = this.trade.filters();
    const parts: string[] = [];
    if (f.tierMin > TIER_MIN || f.tierMax < TIER_MAX) parts.push(`${this.i18n.t('mp.t.tier')} ${f.tierMin}–${f.tierMax}`);
    if (f.rarity !== 'any') parts.push(this.data.term('rarity.' + f.rarity));
    for (const { key } of FLAGS) if (f[key] !== 'any') parts.push(this.flagText(key, f[key]));
    const cur = this.currencyOptions().find((c) => c.value === f.priceCurrency)?.label ?? f.priceCurrency;
    if (f.priceMin && f.priceMax) parts.push(this.i18n.t('mp.t.p.range', { min: f.priceMin, max: f.priceMax, cur }));
    else if (f.priceMax) parts.push(this.i18n.t('mp.t.p.max', { max: f.priceMax, cur }));
    else if (f.priceMin) parts.push(this.i18n.t('mp.t.p.min', { min: f.priceMin, cur }));
    return parts.join(' · ');
  });

  constructor() {
    // The main process caches them.
    void this.trade.load();
    void this.icons.load();
    inject(DestroyRef).onDestroy(() => clearTimeout(this.noteTimer));
  }

  protected icon(name: string): string {
    return this.icons.get(name);
  }

  protected flagText(key: FlagKey, v: FlagState): string {
    return this.i18n.t(`mp.t.f.${key}.${v}`);
  }

  protected cycle(key: FlagKey): void {
    const cur = this.trade.filters()[key];
    this.trade.patchFilters({ [key]: FLAG_ORDER[(FLAG_ORDER.indexOf(cur) + 1) % FLAG_ORDER.length] });
  }

  protected num(key: 'tierMin' | 'tierMax' | 'priceMin' | 'priceMax', ev: Event, fallback: number): void {
    const el = ev.target as HTMLInputElement;
    let v = el.value === '' ? fallback : Number(el.value);
    if (!Number.isFinite(v)) v = fallback;
    const f = this.trade.filters();
    const patch: Partial<WaystoneTradeFilters> = {};
    if (key === 'tierMin' || key === 'tierMax') {
      v = Math.min(TIER_MAX, Math.max(TIER_MIN, Math.round(v)));
      if (key === 'tierMin' && v > f.tierMax) patch.tierMax = v;
      if (key === 'tierMax' && v < f.tierMin) patch.tierMin = v;
    } else v = Math.max(0, v);
    this.trade.patchFilters({ ...patch, [key]: v });
    el.value = key.startsWith('price') && !v ? '' : String(v);
  }

  protected async open(): Promise<void> {
    this.busy.set(true);
    try {
      // The map builder already keeps the search within the game's limit.
      this.copyNote.set(await copyTradeRegex({ text: this.state.search().text, over: false, cut: this.state.search().cut }));
      clearTimeout(this.noteTimer);
      this.noteTimer = setTimeout(() => this.copyNote.set(null), COPY_NOTE_MS);
      // The button can sit at the very bottom of the window: the note right under it must not stay hidden.
      setTimeout(() => this.host.nativeElement.querySelector('.copy-note')?.scrollIntoView({ block: 'nearest' }));
      const r = await this.trade.open(this.state.sOpt());
      this.state.flash('error' in r ? this.i18n.t('mp.t.error', { msg: r.error }) : this.i18n.t('mp.t.opened', { league: r.league }));
    } finally {
      this.busy.set(false);
    }
  }
}
