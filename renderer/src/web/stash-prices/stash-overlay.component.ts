import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, effect, inject, signal, untracked } from '@angular/core';
import { bridge, type StashShow } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { I18n, TPipe } from '../i18n/i18n';
import { bestIds, formatPrice, layoutTab, passesMin, tabIds, validTab, type CoreCurrency, type StashTabsData } from './stash-layout';

// Overlay zoom of a 1080p screen at 100% (BASE_SCALE in main/src/windowing/zoom.cjs).
const DEMO_ZOOM = 0.69696;

type Status = 'idle' | 'loading' | 'ready' | 'offline';

interface Tag {
  key: string;
  left: number;
  top: number;
  width: number;
  n: string;
  unit: string;
  best: boolean;
}

const DEMO_RATES = { exalted: 400, chaos: 30 };

function demoPrice(id: string): number {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return Math.round(Math.pow((h % 1000) / 1000, 4) * 3000) / 1000 + 0.001;
}

// Prices are cached by the main process; nothing is downloaded here and nothing is read from the screen.
@Component({
  selector: 'app-stash-overlay',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './stash-overlay.component.html',
  styleUrl: './stash-overlay.component.scss',
})
export class StashOverlayComponent implements OnDestroy {
  private host = inject(ElementRef<HTMLElement>);
  private cfg = inject(ConfigService);
  private i18n = inject(I18n);

  protected readonly demo = /[?&]demo=1/.test(location.hash);
  protected readonly frame = signal<StashShow | null>(null);
  private readonly data = signal<StashTabsData | null>(null);
  protected readonly status = signal<Status>('idle');
  private readonly prices = signal<Map<string, number>>(new Map());
  private readonly rates = signal<Record<string, number>>({});
  // CSS px per game pixel: 1 / devicePixelRatio (the sample uses 1).
  protected readonly scale = signal(1);
  protected readonly fit = signal(1);

  private readonly stash = computed(() => this.cfg.config().stash);
  protected readonly tab = computed(() => validTab(this.data(), this.stash().tab));
  protected readonly tabs = computed(() => tabIds(this.data()).map((id) => ({ id, label: 'stashov.tab.' + id })));
  private readonly core = computed<CoreCurrency>(() => (this.cfg.config().price.coreCurrency === 'chaos' ? 'chaos' : 'exalted'));

  private readonly placed = computed(() => {
    const d = this.data();
    const f = this.frame();
    const tab = d?.tabs[this.tab()];
    if (!tab || !f) return null;
    const s = this.stash();
    return layoutTab(tab, f.clientH, { inFolder: !!s.folders?.[this.tab()], offsetX: s.offsetX, offsetY: s.offsetY });
  });

  protected readonly box = computed(() => {
    const f = this.frame();
    const k = this.scale();
    return f ? { w: f.clientW * k, h: f.clientH * k } : { w: 0, h: 0 };
  });

  protected readonly tags = computed<Tag[]>(() => {
    const p = this.placed();
    if (!p || this.status() !== 'ready') return [];
    const prices = this.prices();
    const rates = this.rates();
    const core = this.core();
    const min = Number(this.stash().min) || 0;
    const locale = this.i18n.lang() === 'en' ? 'en-US' : 'pt-BR';
    const k = this.scale();
    const shown = p.slots.filter((s) => passesMin(prices.get(s.ninjaId) ?? 0, rates, core, min));
    const best = bestIds(shown.map((s) => ({ id: s.ninjaId, div: prices.get(s.ninjaId) ?? 0 })));
    return shown.map((s) => {
      const text = formatPrice(prices.get(s.ninjaId) ?? 0, rates, core, locale);
      // Anchored at the box's bottom right: a longer price grows to the left.
      return { key: s.name, left: (s.x + s.size) * k, top: (s.y + s.size) * k, width: s.size * k, n: text.n, unit: text.unit, best: best.has(s.ninjaId) };
    });
  });

  protected readonly outlines = computed(() => {
    const p = this.placed();
    const k = this.scale();
    return this.demo && p ? p.slots.map((s) => ({ key: s.name, left: s.x * k, top: s.y * k, size: s.size * k })) : [];
  });

  protected readonly message = computed(() => {
    const st = this.status();
    if (st === 'loading') return 'stashov.loading';
    if (st === 'offline') return 'stashov.offline';
    if (st === 'ready' && this.placed() && !this.tags().length) return 'stashov.empty';
    return '';
  });

  private subs: (() => void)[] = [];
  private league = '';
  private loadToken = 0;
  private readonly onResize = () => this.fitScale();

  constructor() {
    document.body.classList.add('hud-mode');
    fetch('data/stash-tabs.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: StashTabsData | null) => this.data.set(j && j.tabs ? j : null))
      .catch(() => this.data.set(null));
    this.subs.push(
      bridge.stash.onShow((s) => {
        this.frame.set(s);
        this.fitScale();
      }),
    );
    window.addEventListener('resize', this.onResize);
    // Prices come from memory; the main process only downloads when they are old.
    // data() is tracked too: an F7 that beats stash-tabs.json would otherwise stay 'offline'.
    effect(() => {
      this.data();
      this.tab();
      if (this.frame()) untracked(() => void this.loadPrices());
    });
    effect(() => {
      this.tab();
      this.box();
      this.message();
      setTimeout(() => this.sendRects(), 0);
    });
  }

  ngOnDestroy(): void {
    this.subs.forEach((u) => u());
    window.removeEventListener('resize', this.onResize);
  }

  protected pick(tab: string): void {
    if (bridge.isElectron) bridge.stash.setTab(tab);
    else this.cfg.patch('stash', { tab });
  }

  private fitScale(): void {
    const f = this.frame();
    if (!f) return;
    // One game pixel is 1/devicePixelRatio CSS px (the overlay zoom is part of it).
    if (!this.demo) return this.scale.set(1 / (window.devicePixelRatio || 1));
    const k = 1 / DEMO_ZOOM;
    this.scale.set(k);
    this.fit.set(Math.min(1, window.innerWidth / (f.clientW * k), window.innerHeight / (f.clientH * k)));
  }

  private async loadPrices(): Promise<void> {
    const types = this.data()?.tabs[this.tab()]?.types ?? [];
    const my = ++this.loadToken;
    if (this.demo) {
      const all = Object.values(this.data()?.tabs ?? {}).flatMap((t) => t.slots);
      this.prices.set(new Map(all.map((s) => [s.ninjaId, demoPrice(s.ninjaId)])));
      this.rates.set(DEMO_RATES);
      this.status.set('ready');
      return;
    }
    if (!types.length) return this.status.set('offline');
    // Prices already shown stay while the new ones arrive.
    if (!this.prices().size) this.status.set('loading');
    try {
      const league = await this.currentLeague();
      const replies = await Promise.all(types.map((t) => bridge.price.ninja(league, t)));
      if (my !== this.loadToken) return;
      const map = new Map<string, number>();
      let rates: Record<string, number> = {};
      for (const r of replies) {
        if (!r.ok || !r.data) continue;
        if (!Object.keys(rates).length) rates = r.data.rates;
        for (const [id, l] of Object.entries(r.data.lines)) if (!map.has(id)) map.set(id, l.value);
      }
      if (!map.size) return this.status.set('offline');
      this.prices.set(map);
      this.rates.set(rates);
      this.status.set('ready');
    } catch {
      if (my === this.loadToken) this.status.set('offline');
    }
  }

  private async currentLeague(): Promise<string> {
    const wanted = this.cfg.config().price.league;
    if (wanted) return wanted;
    if (this.league) return this.league;
    const l = await bridge.price.leagues();
    if (!l.ok) throw new Error(l.error);
    this.league = l.data.suggested;
    return this.league;
  }

  private sendRects(): void {
    if (!bridge.isElectron) return;
    const el = this.host.nativeElement as HTMLElement;
    const strip = el.querySelector('.strip') as HTMLElement | null;
    const rect = (r: DOMRect) => ({ x: r.left, y: r.top, w: r.width, h: r.height });
    const k = this.scale();
    const follow = (this.placed()?.buttons ?? []).map((b) => ({ x: b.x * k, y: b.y * k, w: b.size * k, h: b.size * k, tab: b.tab }));
    bridge.stash.rects({ strip: strip ? [rect(strip.getBoundingClientRect())] : [], follow });
  }
}
