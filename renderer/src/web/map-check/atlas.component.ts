import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { I18n, TPipe } from '../i18n/i18n';
import { SelectComponent, SelectOption } from '../ui/select.component';
import { AtlasMap, MapTrackerService, bossLabel } from './map-tracker.service';
import { IconComponent } from '../ui/icon.component';
import { SlideIndicatorDirective } from '../ui/slide-indicator.directive';

function fmt(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

// Layout images are optional: renderer/public/atlas/<id>.webp.
@Component({
  selector: 'app-atlas',
  imports: [TPipe, IconComponent, SelectComponent, SlideIndicatorDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './atlas.component.html',
  styleUrl: './atlas.component.scss',
})
export class AtlasComponent {
  protected tracker = inject(MapTrackerService);

  protected readonly filter = signal('');
  protected readonly picked = signal<string | null>(null);
  protected readonly follow = signal(true);
  protected readonly minLevel = signal(0);
  protected readonly levels = [0, 65, 70, 75, 80];
  private i18n = inject(I18n);
  protected readonly levelOptions = computed<SelectOption[]>(() => this.levels.map((l) => ({ value: l, label: l ? l + '+' : this.i18n.t('atlas.all') })));
  private readonly missing = signal<ReadonlySet<string>>(new Set());

  protected readonly list = computed(() => {
    const q = this.filter().trim().toLowerCase();
    return this.tracker
      .maps()
      .filter((m) => !q || m.name.toLowerCase().includes(q) || (m.boss ?? '').toLowerCase().includes(q));
  });

  protected readonly selected = computed<AtlasMap | null>(() => {
    const cur = this.tracker.current();
    if (this.follow() && cur) return cur;
    const id = this.picked();
    return this.tracker.maps().find((m) => m.id === id) ?? cur ?? this.tracker.maps()[0] ?? null;
  });

  protected readonly stats = computed(() => {
    const m = this.selected();
    return m ? this.tracker.statsOf(m.id, this.minLevel()) : null;
  });

  protected readonly recent = computed(() => {
    const m = this.selected();
    return m
      ? this.tracker
          .runs()
          .filter((r) => r.mapId === m.id && r.secs > 0)
          .slice(-8)
          .reverse()
      : [];
  });

  protected fmt = fmt;
  protected bossLabel = bossLabel;

  protected pick(id: string): void {
    this.picked.set(id);
    this.follow.set(false);
  }

  protected mapImg(m: AtlasMap): string | null {
    const f = `atlas/${m.id}.webp`;
    return this.missing().has(f) ? null : f;
  }

  protected bossImg(m: AtlasMap): string | null {
    if (!m.boss) return null;
    const f = `atlas/boss-${bossLabel(m.boss).toLowerCase().replace(/[^a-z0-9]+/g, '-')}.webp`;
    return this.missing().has(f) ? null : f;
  }

  protected imgFailed(f: string): void {
    this.missing.update((s) => new Set(s).add(f));
  }

  protected deathRate(): string {
    const s = this.stats();
    return s && s.runs ? `${Math.round((s.deathRuns / s.runs) * 100)}%` : '0%';
  }

  protected date(ts: number): string {
    return new Date(ts).toLocaleDateString(this.i18n.locale(), { day: '2-digit', month: '2-digit' });
  }

  protected clear(): void {
    if (confirm(this.i18n.t('atlas.clearConfirm'))) this.tracker.clear();
  }
}
