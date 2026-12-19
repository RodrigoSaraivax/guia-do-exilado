import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, inject, linkedSignal, signal } from '@angular/core';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { IconsService } from '../background/icons.service';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { OverlayTopbarComponent } from '../ui/overlay-topbar.component';
import { RUNES_DEMO_LINES, RUNES_DEMO_RATES } from './runes-demo';
import {
  addPick,
  bestPick,
  buildRows,
  formatAmount,
  parseQuick,
  pickTotals,
  quickMatch,
  removePick,
  setPickQty,
  toCore,
  visibleRows,
  type Pick,
  type PriceLine,
  type RewardDef,
  type RewardRow,
} from './runes-logic';
import { ninjaImage } from '../ui/ninja-image';

const CORE_NAMES: Record<string, string> = { exalted: 'Exalted Orb', chaos: 'Chaos Orb', divine: 'Divine Orb' };
const MAX_ROWS = 80;
const EXTRA_TYPES = ['Ritual', 'Verisium'];

interface PriceView {
  text: string;
  icon: string;
  cur: string;
}

// Nothing is read from the screen. Browser test: #/runes?demo=1.
@Component({
  selector: 'app-runes-overlay',
  imports: [TPipe, IconComponent, OverlayTopbarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './runes-overlay.component.html',
  styleUrls: ['../tools/widgets.scss', './runes-overlay.component.scss'],
})
export class RunesOverlayComponent implements AfterViewInit, OnDestroy {
  private host = inject(ElementRef<HTMLElement>);
  private cfg = inject(ConfigService);
  private data = inject(DataService);
  private icons = inject(IconsService);
  private i18n = inject(I18n);

  // Changes right away on click, then follows the saved value.
  protected readonly pinned = linkedSignal(() => this.cfg.config().runes?.pinned === true);
  private readonly demo = /[?&]demo=1\b/.test(location.hash);
  private readonly defs = signal<RewardDef[]>([]);
  private readonly lines = signal<PriceLine[]>([]);
  private readonly rates = signal<Record<string, number>>({});

  protected readonly query = signal('');
  protected readonly picks = signal<Pick[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly league = signal('');
  private loadSeq = 0;
  protected readonly typing = signal(false);

  private readonly rows = computed(() => buildRows(this.defs(), this.lines()));
  private readonly gameName = (en: string): string => this.data.gameName(en);
  private readonly allVisible = computed(() => {
    this.data.loaded(); // names in Portuguese arrive with the data
    return visibleRows(this.rows(), this.query(), this.gameName);
  });
  protected readonly visible = computed(() => this.allVisible().slice(0, MAX_ROWS));
  protected readonly hidden = computed(() => Math.max(0, this.allVisible().length - MAX_ROWS));
  protected readonly quickQty = computed(() => parseQuick(this.query()).qty);
  protected readonly totals = computed(() => pickTotals(this.picks(), this.rows()));
  protected readonly best = computed(() => (this.totals().length > 1 ? bestPick(this.totals()) : null));
  protected readonly topRow = computed(() => this.visible().find((r) => r.div !== null)?.name ?? null);

  // A second click waits for the pending focus answer.
  private focusing = false;
  private subs: (() => void)[] = [];
  private ro: ResizeObserver | null = null;

  constructor() {
    document.body.classList.add('hud-mode');
    this.data.load().catch(() => undefined);
    this.icons.load().catch(() => undefined);
    fetch('data/runeshape-rewards.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { rewards?: RewardDef[] } | null) => this.defs.set(Array.isArray(j?.rewards) ? j.rewards : []))
      .catch(() => this.defs.set([]));
    this.subs.push(bridge.runes.onShow(() => this.onShow()));
  }

  ngAfterViewInit(): void {
    const el = this.host.nativeElement as HTMLElement;
    this.ro = new ResizeObserver(() => {
      const card = el.querySelector('.rn') as HTMLElement | null;
      if (!card) return;
      const r = card.getBoundingClientRect();
      bridge.runes.size(Math.ceil(r.width) + 8, Math.ceil(r.height) + 8);
    });
    this.ro.observe(el);
  }

  ngOnDestroy(): void {
    this.subs.forEach((u) => u());
    this.ro?.disconnect();
  }

  // A new runeshape window, so the comparison starts empty.
  private onShow(): void {
    this.picks.set([]);
    this.query.set('');
    void this.loadPrices();
  }

  private async loadPrices(): Promise<void> {
    if (this.demo) {
      this.league.set('Demo');
      this.rates.set(RUNES_DEMO_RATES);
      this.lines.set(RUNES_DEMO_LINES);
      return;
    }
    // Two quick openings: only the newest load may write the prices.
    const my = ++this.loadSeq;
    this.busy.set(true);
    this.error.set('');
    try {
      const l = await bridge.price.leagues();
      if (!l.ok) throw new Error(l.error);
      const wanted = this.cfg.config().price.league;
      const league = wanted && l.data.list.some((x) => x.id === wanted) ? wanted : l.data.suggested;
      this.league.set(l.data.list.find((x) => x.id === league)?.text ?? league);
      await this.waitDefs();
      // Ritual and Verisium: poe.ninja lists the Sagas and Alloys there.
      const cats = [...new Set(['Currency', ...this.defs().map((d) => d.cat), ...EXTRA_TYPES])];
      const answers = await Promise.all(cats.map((cat) => bridge.price.ninja(league, cat).then((r) => ({ cat, r }))));
      if (my !== this.loadSeq) return;
      const lines: PriceLine[] = [];
      let failed = '';
      for (const { cat, r } of answers) {
        if (!r.ok) {
          failed ||= r.error;
          continue;
        }
        if (!r.data) continue;
        if (cat === 'Currency' || !Object.keys(this.rates()).length) this.rates.set(r.data.rates);
        for (const l of Object.values(r.data.lines)) lines.push({ name: l.name, cat, div: l.value, image: ninjaImage(l.image ?? '') });
      }
      this.lines.set(lines);
      if (!lines.length && failed) this.error.set(failed);
    } catch (e) {
      if (my === this.loadSeq) this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      if (my === this.loadSeq) this.busy.set(false);
    }
  }

  // Up to 3 s for the reward list (a local file); without it only Currency would get prices.
  private async waitDefs(): Promise<void> {
    for (let i = 0; i < 60 && !this.defs().length; i++) await new Promise((r) => setTimeout(r, 50));
  }

  protected name(row: RewardRow | null, en: string): string {
    return this.data.gameName(row?.name ?? en);
  }

  protected icon(row: RewardRow | null): string {
    if (!row) return '';
    return this.icons.get(row.name) || row.image;
  }

  protected price(div: number | null): PriceView | null {
    if (div === null) return null;
    const core = this.cfg.config().price.coreCurrency || 'exalted';
    const inCore = toCore(div, this.rates(), core);
    const cur = inCore === null ? 'divine' : core;
    const value = inCore ?? div;
    // Big amounts read better in Divine (the game's own habit).
    const divRate = this.rates()[core];
    const showDiv = cur !== 'divine' && Number.isFinite(divRate) && divRate > 0 && value >= divRate;
    const curName = CORE_NAMES[showDiv ? 'divine' : cur] ?? CORE_NAMES['divine'];
    return { text: formatAmount(showDiv ? div : value, this.i18n.locale()), icon: this.icons.get(curName), cur: this.data.gameName(curName) };
  }

  protected add(row: RewardRow): void {
    this.picks.update((p) => addPick(p, row.name, this.quickQty()));
    this.query.set('');
  }

  protected step(p: Pick, delta: number): void {
    this.picks.update((list) => setPickQty(list, p.name, p.qty + delta));
  }

  protected remove(p: Pick): void {
    this.picks.update((list) => removePick(list, p.name));
  }

  protected clear(): void {
    this.picks.set([]);
  }

  protected close(): void {
    this.typing.set(false);
    bridge.runes.close();
  }

  protected setPinned(on: boolean): void {
    this.pinned.set(on);
    bridge.runes.pin(on);
  }

  protected dragStart(): void {
    bridge.runes.dragStart();
  }

  protected dragEnd(): void {
    bridge.runes.dragEnd();
  }

  // Typing opens only once the main process confirms the window has the keyboard; when Windows refuses, keys keep going to the game.
  protected async startTyping(ev: Event): Promise<void> {
    const el = ev.target as HTMLInputElement;
    if (!el.readOnly || this.focusing) return;
    this.focusing = true;
    try {
      const got = await bridge.runes.focus().catch(() => false);
      if (!got) return;
      el.readOnly = false;
      this.typing.set(true);
      el.focus();
    } finally {
      this.focusing = false;
    }
  }

  protected onInput(ev: Event): void {
    this.query.set((ev.target as HTMLInputElement).value);
  }

  // Several matches: nothing is added, the player clicks the right row (the quantity still applies).
  protected enter(ev: Event): void {
    const row = quickMatch(this.rows(), this.query(), this.gameName);
    if (!row) return;
    this.add(row);
    (ev.target as HTMLInputElement).value = '';
  }

  // The game's own Esc never reaches us while the panel has the keyboard; pinned, it only gives the keyboard back.
  protected escape(ev: Event): void {
    ev.preventDefault();
    if (this.query()) {
      (ev.target as HTMLInputElement).value = '';
      return this.query.set('');
    }
    this.stopTyping(ev.target as HTMLInputElement);
    if (!this.pinned()) this.close();
  }

  protected leave(ev: Event): void {
    (ev.target as HTMLInputElement).readOnly = true;
    this.typing.set(false);
  }

  private stopTyping(el: HTMLInputElement): void {
    el.readOnly = true;
    el.blur();
    this.typing.set(false);
    bridge.runes.blur();
  }
}
