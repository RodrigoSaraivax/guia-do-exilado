import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { CastleFaction } from '../../../../ipc/types';
import { I18n, TPipe } from '../i18n/i18n';
import { FACTIONS, enemyNeighbours, exposed, frontCount } from './castles-data';
import { CastlesRowComponent } from './castles-row.component';
import { CastlesService } from './castles.service';

const EXPOSED = 3;

// "Your faction": the faction picker and its own castles most at risk.
@Component({
  selector: 'app-castles-side-faction',
  imports: [TPipe, CastlesRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card">
      <h3 class="ct">{{ 'castles.side.faction' | t }} <small>{{ 'castles.side.front' | t: { n: front() } }}</small></h3>
      <div class="pick" role="group" [attr.aria-label]="'castles.side.faction' | t">
        @for (f of factions; track f.id) {
          <button
            type="button"
            [class.on]="f.id === svc.myFaction()"
            [attr.aria-pressed]="f.id === svc.myFaction()"
            [style.--fc]="f.paint"
            [style.--fl]="f.light"
            (click)="pick(f.id)"
          >
            {{ f.id }}
          </button>
        }
      </div>
      <div class="sub-t">{{ 'castles.side.exposed' | t }}</div>
      <div class="list">
        @for (r of risk(); track r.c.index) {
          <app-castles-row [castle]="r.c" [sub]="r.sub" />
        } @empty {
          <p class="empty">{{ 'castles.side.none' | t }}</p>
        }
      </div>
    </section>
  `,
  styleUrl: './castles-side.scss',
  styles: `
    .pick {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 6px;
      button {
        padding: 7px 4px;
        border: 1px solid var(--line-2);
        border-radius: 9px;
        background: #1a1714;
        color: var(--muted);
        font-family: var(--font-title);
        font-size: var(--fs-xs);
        font-weight: 700;
        letter-spacing: 0.05em;
        cursor: pointer;
        &:hover {
          color: var(--text);
        }
        &.on {
          border-color: var(--fl);
          background: color-mix(in srgb, var(--fc) 16%, #1a1714);
          color: var(--fl);
        }
      }
    }
  `,
})
export class CastlesSideFactionComponent {
  protected readonly svc = inject(CastlesService);
  private i18n = inject(I18n);
  protected readonly factions = FACTIONS;

  protected readonly front = computed(() => frontCount(this.svc.castles(), this.svc.myFaction()));
  protected readonly risk = computed(() =>
    exposed(this.svc.castles(), this.svc.myFaction(), EXPOSED).map((c) => {
      const n = enemyNeighbours(c, this.svc.byIndex()).length;
      return { c, sub: this.i18n.t(n === 1 ? 'castles.mine.enemiesOne' : 'castles.mine.enemies', { n }) };
    }),
  );

  protected pick(f: CastleFaction): void {
    this.svc.setFaction(f);
  }
}
