import { ChangeDetectionStrategy, Component, ElementRef, HostListener, OnInit, effect, inject, signal, viewChild } from '@angular/core';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { CraftDataService } from './craft-data.service';
import { firstUnrevealed } from './craft-engine';
import { CraftHistoryComponent } from './craft-history.component';
import { CraftItemComponent } from './craft-item.component';
import { CraftMaterialsComponent } from './craft-materials.component';
import { CraftPoolComponent } from './craft-pool.component';
import { CraftSetupComponent } from './craft-setup.component';
import { CraftSpendingComponent } from './craft-spending.component';
import type { Material, Omen } from './craft-types';
import { CraftState, DEFAULT_SLUG } from './craft.state';

@Component({
  selector: 'app-craft',
  imports: [TPipe, IconComponent, CraftMaterialsComponent, CraftSetupComponent, CraftItemComponent, CraftPoolComponent, CraftSpendingComponent, CraftHistoryComponent],
  providers: [CraftState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './craft.component.html',
  styleUrls: ['./shared.scss', './craft.component.scss'],
})
export class CraftComponent implements OnInit {
  protected readonly cd = inject(CraftDataService);
  protected readonly i18n = inject(I18n);
  protected readonly state = inject(CraftState);

  protected readonly cursorEl = viewChild<ElementRef<HTMLElement>>('cursor');
  protected readonly tipEl = viewChild<ElementRef<HTMLElement>>('tip');

  private readonly ready = signal(false);

  constructor() {
    effect(() => {
      const raw = this.cd.pendingImport();
      if (!raw || !this.ready()) return;
      this.cd.pendingImport.set(null);
      // A failed import must not leave the screen without a class.
      void this.state.importText(raw).then((ok) => (ok || this.state.data() ? undefined : this.state.pickClass(DEFAULT_SLUG)));
    });
    effect(() => {
      const item = this.state.item();
      const session = {
        slug: this.state.slug(),
        baseName: this.state.baseName(),
        ilvl: this.state.ilvl(),
        item,
        history: this.state.history(),
        used: this.state.used(),
        omens: this.state.omens(),
        keepOmens: this.state.keepOmens(),
        repeat: this.state.repeat(),
      };
      if (this.state.restored && item) this.cd.session = session;
    });
    effect(() => {
      this.state.sel();
      queueMicrotask(() => this.moveCursor());
    });
  }

  async ngOnInit(): Promise<void> {
    this.cd.loadPrices();
    await this.cd.loadIndex();
    const s = this.cd.session;
    if (s?.item) {
      this.state.loading.set(true);
      try {
        const d = await this.cd.loadClass(s.slug);
        this.state.slug.set(s.slug);
        this.state.data.set(d);
        this.state.baseName.set(s.baseName);
        this.state.ilvl.set(s.ilvl);
        this.state.item.set(s.item);
        this.state.history.set(s.history);
        this.state.used.set(s.used);
        this.state.omens.set(s.omens);
        this.state.keepOmens.set(s.keepOmens);
        this.state.repeat.set(s.repeat);
      } catch {
        // A saved class that no longer exists (renamed in a patch) opens the default one.
        await this.state.pickClass(DEFAULT_SLUG);
      } finally {
        this.state.loading.set(false);
        this.state.restored = true;
        this.ready.set(true);
      }
      return;
    }
    this.state.restored = true;
    if (!this.cd.pendingImport()) await this.state.pickClass(DEFAULT_SLUG);
    this.ready.set(true);
  }

  protected desc(m: Material): string {
    return this.state.matDesc(m);
  }

  protected omenDesc(o: Omen): string {
    return this.state.omenDesc(o);
  }

  protected priceOf(name: string): string {
    return this.state.priceOf(name);
  }

  protected firstUnrevealedUi(): boolean {
    const it = this.state.item();
    return !!it && !!firstUnrevealed(it);
  }

  protected onMove(ev: MouseEvent): void {
    this.state.mx = ev.clientX;
    this.state.my = ev.clientY;
    this.moveCursor();
  }

  private moveCursor(): void {
    const el = this.cursorEl()?.nativeElement;
    if (el) el.style.transform = `translate3d(${this.state.mx + 6}px, ${this.state.my + 6}px, 0)`;
    this.moveTip();
  }

  private moveTip(): void {
    const el = this.tipEl()?.nativeElement;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const x = this.state.mx + 18 + w > window.innerWidth ? this.state.mx - w - 10 : this.state.mx + 18;
    const y = this.state.my + 18 + h > window.innerHeight ? Math.max(4, this.state.my - h - 10) : this.state.my + 18;
    el.style.transform = `translate3d(${Math.max(4, x)}px, ${y}px, 0)`;
  }

  protected onContext(ev: MouseEvent): void {
    if (this.state.sel()) {
      ev.preventDefault();
      this.state.cancel();
    }
  }

  // Stops the browser from extending a text selection on Shift+click (repeat).
  protected onMouseDown(ev: MouseEvent): void {
    if (!ev.shiftKey) return;
    const tag = (ev.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    ev.preventDefault();
    window.getSelection()?.removeAllRanges();
  }

  @HostListener('window:keydown', ['$event'])
  protected onKey(ev: KeyboardEvent): void {
    if (ev.key === 'Escape' && this.state.openReveal()) {
      ev.preventDefault();
      this.state.closeReveal();
    } else if (ev.key === 'Escape' && this.state.sel()) {
      ev.preventDefault();
      this.state.cancel();
    } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z' && !(ev.target instanceof HTMLInputElement)) {
      ev.preventDefault();
      this.state.undo();
    }
  }
}
