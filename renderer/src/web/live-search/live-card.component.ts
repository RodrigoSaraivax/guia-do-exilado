import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, inject, linkedSignal, signal } from '@angular/core';
import { bridge, type LiveCardState, type LiveListing } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { keyLabel } from '../ui/key-label';
import { OverlayTopbarComponent } from '../ui/overlay-topbar.component';
import { GameTextService } from '../price-check/game-text.service';
import { clock, playDing, statusKey } from './live-view';
import { liveTip } from './live-tip';

const NOTE_MS = 2500;

// The card over the game. It never takes focus and nothing is read from the screen. Browser test: #/live-card?demo=1 (&panel=1).
@Component({
  selector: 'app-live-card',
  imports: [TPipe, IconComponent, OverlayTopbarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './live-card.component.html',
  styleUrls: ['../tools/widgets.scss', './live-card.component.scss'],
})
export class LiveCardComponent implements AfterViewInit, OnDestroy {
  private host = inject(ElementRef<HTMLElement>);
  private cfg = inject(ConfigService);
  private game = inject(GameTextService);

  protected readonly pinned = linkedSignal(() => this.cfg.config().live?.pinned === true);
  protected readonly state = signal<LiveCardState | null>(null);
  protected readonly now = signal(Date.now());
  protected readonly busy = signal('');
  protected readonly note = signal<{ key: string; text: string } | null>(null);
  protected readonly key = computed(() => keyLabel(this.cfg.config().hotkeys.liveSearch));
  protected readonly clock = clock;
  protected readonly statusKey = statusKey;

  private readonly off: (() => void)[] = [];
  private readonly timer = setInterval(() => this.now.set(Date.now()), 1000);
  private noteTimer: ReturnType<typeof setTimeout> | null = null;
  private ro: ResizeObserver | null = null;
  private hovered = '';

  constructor() {
    document.body.classList.add('hud-mode');
    this.off.push(
      bridge.live.onCard((s) => {
        // A row that expires under the cursor gets no mouseleave: close its box here.
        if (this.hovered && !s.rows.some((r) => r.key === this.hovered)) this.hover(null);
        this.state.set(s);
        if (s.ding && s.sound) playDing(s.volume);
      }),
    );
  }

  ngAfterViewInit(): void {
    this.ro = new ResizeObserver(() => this.reportSize());
    this.ro.observe(this.host.nativeElement);
  }

  ngOnDestroy(): void {
    bridge.live.tip(null, 0);
    this.off.forEach((f) => f());
    clearInterval(this.timer);
    if (this.noteTimer) clearTimeout(this.noteTimer);
    this.ro?.disconnect();
  }

  private reportSize(): void {
    const r = this.host.nativeElement.getBoundingClientRect();
    bridge.live.size(Math.ceil(r.width) + 8, Math.ceil(r.height) + 8);
  }

  protected left(at: number): number {
    return Math.max(0, at - this.now());
  }

  private flash(key: string, text: string): void {
    this.note.set({ key, text });
    if (this.noteTimer) clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => this.note.set(null), NOTE_MS);
  }

  private async run(key: string, fn: () => Promise<{ ok: boolean; error?: string }>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(key);
    try {
      const r = await fn();
      if (!r.ok) this.flash(key, r.error ?? '');
    } finally {
      this.busy.set('');
    }
  }

  protected travel(row: LiveListing): void {
    void this.run(row.key, () => bridge.live.travel(row.key));
  }

  protected whisper(row: LiveListing): void {
    void this.run(row.key, () => bridge.live.whisper(row.key));
  }

  protected renew(id: string): void {
    void this.run(id, () => bridge.live.renew(id));
  }

  protected remove(id: string): void {
    void this.run(id, () => bridge.live.remove(id));
  }

  protected dismiss(key: string): void {
    bridge.live.tip(null, 0);
    bridge.live.dismiss(key);
  }

  // The item box opens in its own window beside the card, so the card keeps its size.
  protected hover(row: LiveListing | null, ev?: Event): void {
    const tip = row ? liveTip(row, this.game) : null;
    this.hovered = tip && row ? row.key : '';
    const el = ev?.currentTarget as HTMLElement | undefined;
    bridge.live.tip(tip, tip ? (el?.getBoundingClientRect().top ?? 0) : 0);
  }

  protected openTab(): void {
    bridge.live.openTab();
  }

  protected setPinned(on: boolean): void {
    this.pinned.set(on);
    bridge.live.pin(on);
  }

  protected close(): void {
    bridge.live.close();
  }

  protected dragStart(): void {
    bridge.live.dragStart();
  }

  protected dragEnd(): void {
    bridge.live.dragEnd();
  }
}
