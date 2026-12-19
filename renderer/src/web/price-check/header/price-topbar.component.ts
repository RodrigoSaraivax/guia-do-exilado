import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { bridge } from '../../background/bridge';
import { I18n, TPipe } from '../../i18n/i18n';
import { PriceCheckState } from '../price-check.state';
import { PriceService } from '../trade/price.service';
import { divRateLines, pickDivRate } from './div-rate';

@Component({
  selector: 'app-price-topbar',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './price-topbar.component.html',
  styleUrl: './price-topbar.component.scss',
})
export class PriceTopbarComponent {
  protected state = inject(PriceCheckState);
  protected svc = inject(PriceService);
  private i18n = inject(I18n);

  protected readonly leagueMenu = signal(false);
  protected readonly rateOpen = signal(false);

  protected readonly rate = computed(() => {
    const r = this.svc.divRates();
    return r && r.league === this.svc.league() ? pickDivRate(r.rates, this.svc.core()) : null;
  });
  protected readonly rateInt = computed(() => Math.round(this.rate()?.value ?? 0));
  protected readonly rateLines = computed(() => divRateLines(this.rate()?.value ?? 0));

  constructor() {
    effect(() => {
      this.state.item();
      this.rateOpen.set(false);
    });
    const onDown = (e: MouseEvent) => {
      if (this.rateOpen() && !(e.target as HTMLElement | null)?.closest('.rate, .rate-pop')) this.rateOpen.set(false);
    };
    // Capture so Esc closes only the popover, not the whole window.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !this.rateOpen()) return;
      e.stopImmediatePropagation();
      this.rateOpen.set(false);
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    });
  }

  protected toggleRate(): void {
    this.rateOpen.update((v) => !v);
    this.leagueMenu.set(false);
  }

  protected rateAbbr(): string {
    return this.rate()?.currency === 'chaos' ? 'price.rate.c' : 'price.rate.ex';
  }

  protected fmtDiv(n: number): string {
    return n.toLocaleString(this.i18n.locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }

  // The window does not steal focus: own list, no <select>.
  protected toggleLeagueMenu(): void {
    const open = !this.leagueMenu();
    this.leagueMenu.set(open);
    this.rateOpen.set(false);
    if (open) void this.svc.loadLeagues();
  }

  protected chooseLeague(id: string): void {
    this.leagueMenu.set(false);
    this.state.changeLeague(id);
  }

  protected togglePin(): void {
    this.state.pinned.update((v) => !v);
    bridge.price.pin(this.state.pinned());
  }

  protected close(): void {
    bridge.price.close();
  }

  // A click without moving is still a click.
  protected barDown(e: MouseEvent): void {
    const t = e.target as HTMLElement | null;
    if (e.button !== 0 || t?.closest('.pin, .x, .lg-menu, .rate, .rate-pop')) return;
    const sx = e.screenX;
    const sy = e.screenY;
    let moved = false;
    // A release the window did not see (Alt+Tab, outside the window) also ends the drag.
    const onMove = (m: MouseEvent) => {
      if ((m.buttons & 1) === 0) return onUp();
      if (!moved && Math.hypot(m.screenX - sx, m.screenY - sy) > 4) moved = true;
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('mouseup', onUp, true);
      window.removeEventListener('blur', onUp);
      bridge.price.dragEnd();
      if (!moved) return;
      // Releasing after a drag must not count as a click on the league button.
      const eat = (c: Event) => {
        c.stopPropagation();
        c.preventDefault();
      };
      window.addEventListener('click', eat, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', eat, true), 0);
    };
    window.addEventListener('mousemove', onMove, true);
    window.addEventListener('mouseup', onUp, true);
    window.addEventListener('blur', onUp);
    bridge.price.dragStart();
  }
}
