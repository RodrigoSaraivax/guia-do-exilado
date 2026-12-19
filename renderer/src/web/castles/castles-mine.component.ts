import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import type { Castle } from '../../../../ipc/types';
import { I18n, TPipe } from '../i18n/i18n';
import { ACCOUNT_RE, castleTier, enemyNeighbours, inDanger } from './castles-data';
import { CastlesShieldComponent } from './castles-shield';
import { CastlesService } from './castles.service';

// "Your castles": the player's castles with their state, or the invite to type the account.
@Component({
  selector: 'app-castles-mine',
  imports: [TPipe, CastlesShieldComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './castles-mine.component.html',
  styleUrls: ['./castles-side.scss', './castles-mine.component.scss'],
})
export class CastlesMineComponent {
  protected readonly svc = inject(CastlesService);
  private i18n = inject(I18n);

  protected readonly editing = signal(false);
  protected readonly draft = signal('');
  protected readonly bad = computed(() => !!this.draft().trim() && !ACCOUNT_RE.test(this.draft().trim()));
  protected readonly danger = computed(() => this.svc.mine().some(inDanger));

  protected readonly rows = computed(() =>
    this.svc.mine().map((c) => {
      const enemies = enemyNeighbours(c, this.svc.byIndex()).length;
      const near = enemies === 0 ? this.i18n.t('castles.mine.noEnemies') : this.i18n.t(enemies === 1 ? 'castles.mine.enemiesOne' : 'castles.mine.enemies', { n: enemies });
      return { c, tier: castleTier(c.commanders), danger: inDanger(c), sub: `${near} · ${this.i18n.t('castles.strength', { n: Math.round(c.strength * 100) })}` };
    }),
  );

  protected name(c: Castle): string {
    return this.i18n.t('castles.named', { t: this.i18n.t('castles.tier.' + castleTier(c.commanders)), n: c.index });
  }

  protected edit(): void {
    this.draft.set(this.svc.account());
    this.editing.set(true);
  }

  protected save(): void {
    const v = this.draft().trim();
    if (v && !ACCOUNT_RE.test(v)) return;
    this.svc.setAccount(v);
    this.editing.set(false);
  }
}
