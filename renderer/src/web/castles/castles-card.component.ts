import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, inject, linkedSignal, signal } from '@angular/core';
import { bridge, type CastlesCardState } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { TPipe } from '../i18n/i18n';
import { OverlayTopbarComponent } from '../ui/overlay-topbar.component';
import { CastlesEmblemComponent, CastlesMarkComponent } from './castles-art.component';
import { FACTIONS } from './castles-data';

// The castle war over the game. Browser test: #/castles-card?demo=1.
@Component({
  selector: 'app-castles-card',
  imports: [TPipe, OverlayTopbarComponent, CastlesEmblemComponent, CastlesMarkComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './castles-card.component.html',
  styleUrls: ['../tools/widgets.scss', './castles-card.component.scss'],
})
export class CastlesCardComponent implements AfterViewInit, OnDestroy {
  private host = inject(ElementRef<HTMLElement>);
  private cfg = inject(ConfigService);

  protected readonly pinned = linkedSignal(() => this.cfg.config().castles?.pinned === true);
  protected readonly state = signal<CastlesCardState | null>(null);

  protected readonly bars = computed(() => {
    const s = this.state();
    if (!s) return [];
    const total = FACTIONS.reduce((n, f) => n + (s.counts[f.id] ?? 0), 0) || 1;
    return FACTIONS.map((f) => ({ id: f.id, color: f.medal, count: s.counts[f.id] ?? 0, pct: ((s.counts[f.id] ?? 0) / total) * 100 }));
  });
  protected readonly danger = computed(() => this.state()?.mine.filter((m) => m.underAttack) ?? []);

  private readonly off: (() => void)[] = [];
  private ro: ResizeObserver | null = null;

  constructor() {
    document.body.classList.add('hud-mode');
    this.off.push(bridge.castles.onCard((s) => this.state.set(s)));
  }

  ngAfterViewInit(): void {
    this.ro = new ResizeObserver(() => this.reportSize());
    this.ro.observe(this.host.nativeElement);
  }

  ngOnDestroy(): void {
    this.off.forEach((f) => f());
    this.ro?.disconnect();
  }

  private reportSize(): void {
    const r = this.host.nativeElement.getBoundingClientRect();
    bridge.castles.size(Math.ceil(r.width) + 8, Math.ceil(r.height) + 8);
  }

  protected openTab(): void {
    bridge.castles.openTab();
  }

  protected setPinned(on: boolean): void {
    this.pinned.set(on);
    bridge.castles.pin(on);
  }

  protected close(): void {
    bridge.castles.close();
  }

  protected dragStart(): void {
    bridge.castles.dragStart();
  }

  protected dragEnd(): void {
    bridge.castles.dragEnd();
  }
}
