import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { leagueShort } from './castles-data';
import { CastlesService } from './castles.service';
import { clockHM, parseTime, span } from './castles-time';

// Compact header: league, last update and the two buttons.
@Component({
  selector: 'app-castles-hero',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './castles-hero.component.html',
  styleUrl: './castles-hero.component.scss',
})
export class CastlesHeroComponent {
  protected readonly svc = inject(CastlesService);
  private i18n = inject(I18n);
  readonly guide = output<void>();

  protected readonly leagues = computed(() => {
    const s = this.svc.state();
    const list = s?.leagues.length ? s.leagues : s?.league ? [s.league] : [];
    return list.map((name) => {
      const short = leagueShort(name);
      return { name, label: short === 'trade' ? this.i18n.t('castles.league.trade') : short, on: name === s?.league };
    });
  });

  protected readonly updated = computed(() => {
    const s = this.svc.state();
    if (!s) return '';
    const at = parseTime(s.updatedAt) || s.fetchedAt;
    return at ? span(this.i18n, this.svc.now() - at) : '';
  });

  protected readonly next = computed(() => {
    const at = this.svc.state()?.nextAt ?? 0;
    return at > this.svc.now() ? span(this.i18n, at - this.svc.now()) : '';
  });

  protected readonly staleAt = computed(() => {
    const s = this.svc.state();
    return s?.status === 'error' && s.castles.length && s.fetchedAt ? clockHM(this.i18n, s.fetchedAt) : '';
  });

  protected pick(name: string): void {
    if (name !== this.svc.state()?.league) void this.svc.setLeague(name);
  }
}
