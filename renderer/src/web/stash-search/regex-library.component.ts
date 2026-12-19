import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { ConfigService } from '../background/config.service';
import type { SavedString } from '../background/models';
import { COPY_NOTE_MS } from '../background/trade-regex-copy';
import { I18n, TPipe } from '../i18n/i18n';
import { ClickOutsideDirective } from '../ui/click-outside.directive';
import { IconComponent } from '../ui/icon.component';
import type { ModLang } from './mod-regex';
import { ModRegexStore, selectionFromSaved } from './mod-regex.store';
import { ModTradeService } from './mod-trade.service';
import { CLASS_ICON } from './regex';
import { type LibCard, libCard, shortLine } from './regex-library-cards';
import { LibFilter, RegexState } from './regex.state';
import { isModSel } from './saved-sel';

const F6_SLOTS = 9;
const MENU_GAP = 6;
const EDGE = 8;
// Four rows of the card menu, used before it is measured.
const MENU_H_GUESS = 160;
const FILTERS: readonly LibFilter[] = ['all', 'vendor', 'tablet', 'relic', 'base'];

interface MenuPos {
  top: number | null;
  bottom: number | null;
  left: number;
  // Room left on the chosen side, so a short window scrolls the menu instead of cutting it.
  maxH: number;
}

interface TradeNote {
  id: string;
  ok: boolean;
  lines: string[];
}

@Component({
  selector: 'app-regex-library',
  imports: [TPipe, IconComponent, ClickOutsideDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './regex-library.component.html',
  styleUrls: ['./regex-common.scss', './regex-library.component.scss'],
})
export class RegexLibraryComponent {
  private readonly cfg = inject(ConfigService);
  private readonly i18n = inject(I18n);
  private readonly store = inject(ModRegexStore);
  private readonly tradeSvc = inject(ModTradeService);
  protected readonly state = inject(RegexState);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly dialog = viewChild<ElementRef<HTMLElement>>('dialog');
  private readonly renameInput = viewChild<ElementRef<HTMLInputElement>>('renameInput');
  // Where focus goes back when the dialog closes.
  private opener: HTMLElement | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      if (this.noteTimer) clearTimeout(this.noteTimer);
    });
  }

  protected readonly filters = FILTERS;
  protected readonly query = signal('');
  protected readonly menuFor = signal<string | null>(null);
  protected readonly menuPos = signal<MenuPos>({ top: 0, bottom: null, left: 0, maxH: 0 });
  protected readonly renaming = signal<string | null>(null);
  protected readonly editing = signal<SavedString | null>(null);
  protected readonly editVariants = signal('');
  protected readonly importing = signal<string | null>(null);
  protected readonly dragId = signal<string | null>(null);
  protected readonly tradeBusy = signal<string | null>(null);
  protected readonly tradeNote = signal<TradeNote | null>(null);
  private noteTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly f6Key = computed(() => this.cfg.config().hotkeys.regexMenu || 'F6');
  // Same list and order the F6 menu reads (main/src/windowing/regex-menu.cjs).
  private readonly favs = computed(() => {
    const r = this.cfg.config().regex;
    const list = r.saved.filter((s) => s.variants.some(Boolean));
    const favs = list.filter((s) => s.fav);
    return r.quick.onlyFavorites !== false && favs.length ? favs : list;
  });
  protected readonly f6Slots = computed(() => this.favs().slice(0, F6_SLOTS));
  protected readonly f6Extra = computed(() => Math.max(0, this.favs().length - F6_SLOTS));

  private readonly lang = computed<ModLang>(() => (this.cfg.config().ui?.gameNames === 'pt' ? 'pt' : 'en'));
  private readonly q = computed(() => this.query().trim().toLowerCase());

  protected readonly cards = computed<LibCard[]>(() => {
    const f = this.state.libFilter();
    const q = this.q();
    const deps = { lang: this.lang(), t: (k: string, p?: Record<string, string | number>) => this.i18n.t(k, p), data: (id: string) => this.store.data(id), selOf: (s: SavedString) => this.state.selOf(s) };
    return this.cfg
      .config()
      .regex.saved.filter((s) => f === 'all' || (f === 'vendor' ? !s.kind : s.kind === f))
      .filter((s) => !q || s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q) || s.variants.some((v) => v.toLowerCase().includes(q)))
      .map((s) => libCard(s, deps));
  });

  // Ready-made vendor searches, shown under the player's own ones.
  protected readonly ready = computed(() => {
    const f = this.state.libFilter();
    if (f !== 'all' && f !== 'vendor') return [];
    const q = this.q();
    const saved = this.cfg.config().regex.saved;
    return this.state
      .libAll()
      .filter((e) => !q || e.name.toLowerCase().includes(q) || e.desc.toLowerCase().includes(q) || e.text.toLowerCase().includes(q))
      .map((e) => ({
        ...e,
        icon: (e.section === 'class' && CLASS_ICON[e.sel.classes?.[0] ?? '']) || e.icon,
        saved: saved.some((s) => s.variants.includes(e.text) || s.variants.includes(e.other)),
      }));
  });

  protected readonly hasAny = computed(() => this.cfg.config().regex.saved.length > 0);

  protected filterLabel(f: LibFilter): string {
    return f === 'all' ? 'rxl.f.all' : 'regex.cat.' + f;
  }

  protected copy(c: LibCard): void {
    void this.state.copy(c.rx);
  }

  protected edit(c: LibCard): void {
    this.state.customizeSaved(c.s);
  }

  protected async trade(c: LibCard): Promise<void> {
    const sel = c.s.sel;
    if (!c.tradeable || !c.s.kind || !sel || !isModSel(sel) || this.tradeBusy()) return;
    this.tradeBusy.set(c.s.id);
    let note: TradeNote;
    try {
      const r = await this.tradeSvc.open(c.s.kind, selectionFromSaved(sel));
      const lines = [r.ok ? this.i18n.t('mp.t.opened', { league: r.league ?? '' }) : this.tradeSvc.errorText(r.error)];
      if (r.copy) lines.push(this.i18n.t(r.copy.key));
      if (r.skipped.length) lines.push(this.i18n.t('tt.skipped', { names: r.skipped.map(shortLine).join(', ') }));
      note = { id: c.s.id, ok: r.ok, lines };
    } catch {
      note = { id: c.s.id, ok: false, lines: [this.tradeSvc.errorText(undefined)] };
    } finally {
      this.tradeBusy.set(null);
    }
    this.showNote(note);
  }

  private showNote(note: TradeNote): void {
    this.tradeNote.set(note);
    if (this.noteTimer) clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => this.tradeNote.set(null), COPY_NOTE_MS);
  }

  // Fixed to the window like app-select: inside the scrolling column it was cut off by the edge and the fade mask.
  protected toggleMenu(id: string, ev: MouseEvent): void {
    if (this.menuFor() === id) return this.menuFor.set(null);
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const above = r.top - MENU_GAP - EDGE;
    const below = window.innerHeight - r.bottom - MENU_GAP - EDGE;
    const up = above >= MENU_H_GUESS || above > below;
    const minW = 12 * parseFloat(getComputedStyle(document.documentElement).fontSize || '16');
    this.menuPos.set({ top: up ? null : r.bottom + MENU_GAP, bottom: up ? window.innerHeight - r.top + MENU_GAP : null, left: this.clampLeft(r.right - minW, minW), maxH: Math.max(0, up ? above : below) });
    this.menuFor.set(id);
    // The real width is known only after it shows: keep it inside the window.
    afterNextRender(
      () => {
        const menu = this.host.nativeElement.querySelector<HTMLElement>('.menu');
        if (menu) this.menuPos.update((p) => ({ ...p, left: this.clampLeft(r.right - menu.offsetWidth, menu.offsetWidth) }));
      },
      { injector: this.injector },
    );
  }

  // Esc closes the menu and gives the focus back to its button.
  protected closeMenuByKey(wrap: HTMLElement): void {
    if (!this.menuFor()) return;
    this.menuFor.set(null);
    wrap.querySelector<HTMLElement>('.btn.more')?.focus();
  }

  private clampLeft(left: number, width: number): number {
    return Math.max(EDGE, Math.min(left, window.innerWidth - width - EDGE));
  }

  @HostListener('window:resize')
  protected closeMenu(): void {
    if (this.menuFor()) this.menuFor.set(null);
  }

  protected startRename(id: string): void {
    this.menuFor.set(null);
    this.renaming.set(id);
    afterNextRender(
      () => {
        const el = this.renameInput()?.nativeElement;
        el?.focus();
        el?.select();
      },
      { injector: this.injector },
    );
  }

  protected rename(id: string, name: string): void {
    // Esc (or Enter) already closed the field: the blur that follows must not save it again.
    if (this.renaming() !== id) return;
    this.state.rename(id, name);
    this.renaming.set(null);
  }

  protected duplicate(id: string): void {
    this.menuFor.set(null);
    this.state.duplicate(id);
  }

  protected remove(id: string): void {
    this.menuFor.set(null);
    this.state.deleteSaved(id);
  }

  protected editText(s: SavedString | null): void {
    this.rememberOpener();
    this.menuFor.set(null);
    this.importing.set(null);
    this.editing.set(s ? { ...s } : { id: '', name: '', category: '', variants: [] });
    this.editVariants.set(s ? s.variants.join('\n') : '');
    this.focusDialog();
  }

  protected patchEditing(field: 'name' | 'category', value: string): void {
    this.editing.update((e) => (e ? { ...e, [field]: value } : e));
  }

  protected readonly editedVariants = computed(() =>
    this.editVariants()
      .split(/\r?\n/)
      .map((v) => v.trim())
      .filter(Boolean),
  );

  // None over the game limit (the game would cut the rest).
  protected readonly canSave = computed(() => {
    const v = this.editedVariants();
    return !!this.editing()?.name.trim() && v.length > 0 && v.every((x) => x.length <= this.state.limit);
  });

  protected saveEditing(): void {
    const e = this.editing();
    if (!e || !this.canSave()) return;
    this.state.saveText(e, this.editedVariants());
    this.closePanel();
  }

  protected openImport(): void {
    this.rememberOpener();
    this.editing.set(null);
    this.importing.set('');
    this.focusDialog();
  }

  protected doImport(): void {
    if (this.state.importCollection(this.importing() ?? '')) this.closePanel();
  }

  protected closePanel(): void {
    this.editing.set(null);
    this.importing.set(null);
    const back = this.opener;
    this.opener = null;
    if (back?.isConnected) back.focus();
  }

  // A stray click outside must not throw away pasted text.
  protected backdropClose(): void {
    if (!this.importing()?.trim()) this.closePanel();
  }

  // An item of the card menu goes away with the menu, so its "more" button gets the focus back.
  private rememberOpener(): void {
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.opener = active?.closest('.more-wrap')?.querySelector<HTMLElement>('button.more') ?? active;
  }

  private focusDialog(): void {
    afterNextRender(() => this.dialog()?.nativeElement.querySelector<HTMLElement>('input, textarea')?.focus(), { injector: this.injector });
  }

  // Keyboard and the small arrows: the slot swaps with its neighbour in the F6 order.
  protected moveSlot(id: string, dir: -1 | 1, ev?: Event): void {
    const list = this.f6Slots();
    const target = list[list.findIndex((s) => s.id === id) + dir];
    if (!target) return;
    ev?.preventDefault();
    this.state.moveFav(id, target.id);
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(`[data-slot="${CSS.escape(id)}"]`)?.focus(), { injector: this.injector });
  }

  protected dropOn(targetId: string): void {
    const from = this.dragId();
    this.dragId.set(null);
    if (from) this.state.moveFav(from, targetId);
  }
}
