import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import type { CastleFaction } from '../../../../ipc/types';
import { I18n, TPipe } from '../i18n/i18n';
import { factionInfo, sameAccount } from './castles-data';
import { CastlesService } from './castles.service';

// "Warlords": most castles; a click finds that player's castles on the map.
@Component({
  selector: 'app-castles-ranking',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card">
      <h3 class="ct">{{ 'castles.lords' | t }} <small>{{ 'castles.lords.d' | t }}</small></h3>
      @for (l of svc.lords(); track l.account; let i = $index) {
        <button
          type="button"
          class="rk"
          [class.on]="isPicked(l.account)"
          [attr.aria-pressed]="isPicked(l.account)"
          [title]="'castles.lords.pickHint' | t"
          (click)="svc.toggleQuery(l.account)"
        >
          <span class="n">{{ i + 1 }}</span>
          <span class="acc">
            {{ l.account }}
            @if (l.mine) {
              <span class="pill soft">{{ 'castles.you' | t }}</span>
            }
            <small [style.color]="light(l.faction)">{{ l.faction }}</small>
          </span>
          <span class="c">
            {{ (l.castles === 1 ? 'castles.lords.one' : 'castles.lords.n') | t: { n: l.castles } }}<br />
            {{ 'castles.lords.cmd' | t: { c: num(l.commanders) } }}
          </span>
        </button>
      } @empty {
        <p class="empty">{{ 'castles.lords.empty' | t }}</p>
      }
    </section>
  `,
  styleUrl: './castles-side.scss',
  styles: `
    .rk {
      display: grid;
      grid-template-columns: 26px 1fr auto;
      gap: 8px;
      align-items: center;
      width: 100%;
      padding: 6px 4px;
      border: 0;
      border-bottom: 1px dashed #2f2924;
      background: none;
      color: var(--text);
      font-family: var(--font-body);
      font-size: var(--fs-sm);
      text-align: left;
      cursor: pointer;
      &:last-of-type {
        border-bottom: 0;
      }
      &:hover,
      &:focus-visible {
        background: rgba(255, 255, 255, 0.045);
        outline: none;
      }
      &.on {
        background: rgba(255, 241, 214, 0.08);
        box-shadow: inset 2px 0 0 #fff1d6;
      }
    }
    .n {
      color: var(--copper-2);
      font-family: var(--font-title);
      text-align: center;
    }
    .acc {
      min-width: 0;
      font-weight: 600;
      overflow-wrap: anywhere;
      small {
        display: block;
        font-size: var(--fs-xs);
        font-weight: 400;
      }
    }
    .c {
      color: var(--muted);
      font-size: var(--fs-xs);
      text-align: right;
      white-space: nowrap;
    }
  `,
})
export class CastlesRankingComponent {
  protected readonly svc = inject(CastlesService);
  private i18n = inject(I18n);

  protected isPicked(account: string): boolean {
    return sameAccount(this.svc.query(), account);
  }

  protected light(f: CastleFaction): string {
    return factionInfo(f).light;
  }

  protected num(n: number): string {
    return n.toLocaleString(this.i18n.locale());
  }
}
