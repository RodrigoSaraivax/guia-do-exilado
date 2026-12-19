import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { Castle } from '../../../../ipc/types';
import { I18n } from '../i18n/i18n';
import { castleTier, factionInfo } from './castles-data';
import { CastlesShieldComponent } from './castles-shield';
import { CastlesService } from './castles.service';

// One castle in a side list: drawing, name, a short line and its strength. A click shows it on the map.
@Component({
  selector: 'app-castles-row',
  imports: [CastlesShieldComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" class="li" (click)="svc.show(castle().index)">
      <svg class="ico" [cwShield]="castle().faction" [tier]="tier()"></svg>
      <span>
        <span class="nm">{{ name() }}</span>
        @if (showFaction()) {
          <span class="fac-tag" [style.color]="info().light">{{ castle().faction }}</span>
        }
        <span class="sub">{{ sub() }}</span>
      </span>
      <span class="pw">
        {{ pct() }}%
        <span class="sbar"><span [style.width.%]="pct()" [style.background]="info().paint"></span></span>
      </span>
    </button>
  `,
  styleUrl: './castles-side.scss',
  styles: `
    .li > span:nth-child(2) {
      min-width: 0;
    }
    .sub {
      display: block;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .pw {
      min-width: 64px;
      color: var(--muted);
      font-size: var(--fs-xs);
      text-align: right;
    }
    .sbar {
      display: block;
      width: 64px;
      height: 5px;
      margin: 3px 0 0 auto;
      border-radius: 9px;
      background: #3a322a;
      overflow: hidden;
      span {
        display: block;
        height: 100%;
      }
    }
  `,
})
export class CastlesRowComponent {
  protected readonly svc = inject(CastlesService);
  private i18n = inject(I18n);
  readonly castle = input.required<Castle>();
  readonly sub = input('');
  readonly showFaction = input(true);

  protected readonly tier = computed(() => castleTier(this.castle().commanders));
  protected readonly info = computed(() => factionInfo(this.castle().faction));
  protected readonly pct = computed(() => Math.round(this.castle().strength * 100));
  protected readonly name = computed(() => this.i18n.t('castles.named', { t: this.i18n.t('castles.tier.' + this.tier()), n: this.castle().index }));
}
