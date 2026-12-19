import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { Castle } from '../../../../ipc/types';
import { I18n, TPipe } from '../i18n/i18n';
import { castleTier, factionInfo } from './castles-data';
import { CastlesShieldComponent } from './castles-shield';
import { CastlesRowComponent } from './castles-row.component';
import { CastlesService } from './castles.service';
import { parseTime, span } from './castles-time';

// The castle picked on the map, with its neighbours.
@Component({
  selector: 'app-castles-detail',
  imports: [TPipe, CastlesShieldComponent, CastlesRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (svc.selectedCastle(); as c) {
      <section class="card">
        <h3 class="ct">
          {{ name(c) }}
          <small><button type="button" class="link-btn" (click)="svc.select(null)">{{ 'castles.detail.close' | t }} ✕</button></small>
        </h3>
        <div class="head">
          <svg class="big" [cwShield]="c.faction" [tier]="tier(c)"></svg>
          <div>
            <div class="owner">{{ c.account || '—' }}</div>
            <div class="line" [style.color]="light(c)">{{ c.faction }} · {{ taken(c) }}</div>
            <div class="line">{{ 'castles.detail.cmd' | t: { n: num(c.commanders) } }} · {{ 'castles.strength' | t: { n: pct(c) } }}</div>
          </div>
        </div>
        <div class="sub-t">{{ 'castles.tip.neighbours' | t }}</div>
        <div class="list">
          @for (n of neighbours(); track n.index) {
            <app-castles-row [castle]="n" [sub]="n.account || '—'" />
          } @empty {
            <p class="empty">{{ 'castles.side.none' | t }}</p>
          }
        </div>
      </section>
    }
  `,
  styleUrl: './castles-side.scss',
  styles: `
    .head {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 6px;
    }
    .big {
      flex: none;
      width: 58px;
      height: 58px;
    }
    .owner {
      color: var(--title);
      font-weight: 700;
    }
    .line {
      color: var(--muted);
      font-size: var(--fs-xs);
    }
  `,
})
export class CastlesDetailComponent {
  protected readonly svc = inject(CastlesService);
  private i18n = inject(I18n);

  // Official indexes: the API skips numbers, so never the list position.
  protected readonly neighbours = computed(() => {
    const c = this.svc.selectedCastle();
    const by = this.svc.byIndex();
    return c ? c.adjacent.map((i) => by.get(i)).filter((n): n is Castle => !!n) : [];
  });

  protected tier(c: Castle) {
    return castleTier(c.commanders);
  }

  protected name(c: Castle): string {
    return this.i18n.t('castles.named', { t: this.i18n.t('castles.tier.' + castleTier(c.commanders)), n: c.index });
  }

  protected light(c: Castle): string {
    return factionInfo(c.faction).light;
  }

  protected pct(c: Castle): number {
    return Math.round(c.strength * 100);
  }

  protected num(n: number): string {
    return n.toLocaleString(this.i18n.locale());
  }

  protected taken(c: Castle): string {
    const at = parseTime(c.captured);
    return at ? this.i18n.t('castles.detail.taken', { t: span(this.i18n, this.svc.now() - at) }) : '';
  }
}
