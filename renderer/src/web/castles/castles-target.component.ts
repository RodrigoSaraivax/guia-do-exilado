import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { Castle } from '../../../../ipc/types';
import { I18n, TPipe } from '../i18n/i18n';
import { type BestTarget, castleTier, factionInfo } from './castles-data';
import { CastlesShieldComponent } from './castles-shield';
import { CastlesService } from './castles.service';
import { parseTime, span } from './castles-time';

// Chips turn orange below these: an easy castle to take.
const WEAK_STRENGTH = 0.35;
const FEW_COMMANDERS = 10;

interface Chip {
  text: string;
  tone: '' | 'hot' | 'good';
}

// "Best target": the enemy castle worth attacking for the chosen faction, why, and three other options.
@Component({
  selector: 'app-castles-target',
  imports: [TPipe, CastlesShieldComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card target">
      <h3 class="ct">
        {{ 'castles.target' | t }} <small>{{ 'castles.target.for' | t: { f: svc.myFaction() } }}</small>
      </h3>
      @if (best(); as b) {
        <div class="tgt">
          <svg class="big" [cwShield]="b.castle.faction" [tier]="tier(b.castle)"></svg>
          <div class="who">
            <b>{{ name(b.castle) }}</b>
            <span class="fac" [style.color]="light(b.castle)">{{ b.castle.faction }}</span>
            <div class="sub">{{ ownerLine(b.castle) }}</div>
          </div>
          <button type="button" class="btn small" (click)="svc.show(b.castle.index)">{{ 'castles.target.show' | t }}</button>
        </div>
        <div class="why">
          @for (c of chips(); track $index) {
            <span [class]="c.tone">{{ c.text }}</span>
          }
        </div>
        @if (others().length) {
          <div class="sub-t">{{ 'castles.target.others' | t }}</div>
          <div class="list">
            @for (o of others(); track o.castle.index) {
              <button type="button" class="li" (click)="svc.show(o.castle.index)">
                <svg class="ico" [cwShield]="o.castle.faction" [tier]="tier(o.castle)"></svg>
                <span class="mid">
                  <span class="nm">{{ name(o.castle) }}</span>
                  <span class="fac-tag" [style.color]="light(o.castle)">{{ o.castle.faction }}</span>
                  <span class="sub">{{ otherSub(o) }}</span>
                </span>
                <span class="score" [attr.aria-hidden]="true"><i [style.width.%]="o.score * 100"></i></span>
              </button>
            }
          </div>
        }
      } @else {
        <p class="empty">{{ 'castles.side.none' | t }}</p>
      }
    </section>
  `,
  styleUrl: './castles-side.scss',
  styles: `
    .target {
      border-color: rgba(255, 155, 74, 0.38);
      background: linear-gradient(180deg, rgba(255, 140, 60, 0.07), transparent 60%), var(--panel);
    }
    .tgt {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 10px;
    }
    .big {
      flex: none;
      width: 44px;
      height: 56px;
    }
    .who {
      flex: 1;
      min-width: 0;
      b {
        color: var(--title);
        font-family: var(--font-title);
        font-size: var(--fs-md);
      }
    }
    .fac {
      margin-left: 6px;
      font-size: var(--fs-xs);
      font-weight: 600;
    }
    .sub {
      overflow: hidden;
      color: var(--muted);
      font-size: var(--fs-xs);
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .why {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      span {
        display: inline-block;
        padding: 3px 9px;
        border: 1px solid #3a2e22;
        border-radius: 99px;
        background: #2a221b;
        color: var(--text-2);
        font-size: var(--fs-xs);
        &::first-letter {
          text-transform: uppercase;
        }
      }
      .hot {
        border-color: rgba(255, 120, 60, 0.4);
        background: rgba(255, 120, 60, 0.14);
        color: #ffc7a8;
      }
      .good {
        border-color: rgba(127, 209, 139, 0.35);
        background: rgba(127, 209, 139, 0.1);
        color: #bfe8c6;
      }
    }
    .mid {
      min-width: 0;
      .sub {
        display: block;
      }
    }
    .score {
      display: block;
      width: 64px;
      height: 5px;
      border-radius: 9px;
      background: #3a322a;
      overflow: hidden;
      i {
        display: block;
        height: 100%;
        background: #ff9b4a;
      }
    }
  `,
})
export class CastlesTargetComponent {
  protected readonly svc = inject(CastlesService);
  private i18n = inject(I18n);

  protected readonly best = computed<BestTarget | null>(() => this.svc.targets()[0] ?? null);
  protected readonly others = computed(() => this.svc.targets().slice(1));

  protected readonly chips = computed<Chip[]>(() => {
    const b = this.best();
    if (!b) return [];
    const t = b.castle;
    const out: Chip[] = [
      { text: this.i18n.t('castles.strength', { n: Math.round(t.strength * 100) }), tone: t.strength < WEAK_STRENGTH ? 'hot' : '' },
      { text: this.i18n.t('castles.detail.cmd', { n: this.num(t.commanders) }), tone: t.commanders < FEW_COMMANDERS ? 'hot' : '' },
      { text: this.routes(b.from.length), tone: '' },
    ];
    if (b.join) out.push({ text: this.i18n.t('castles.target.join', { list: this.list(b.join) }), tone: 'good' });
    if (b.split) out.push({ text: this.i18n.t('castles.target.split', { f: t.faction, n: b.split.length }), tone: 'good' });
    return out;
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

  protected ownerLine(c: Castle): string {
    const at = parseTime(c.captured);
    const taken = at ? this.i18n.t('castles.detail.taken', { t: span(this.i18n, this.svc.now() - at) }) : '';
    return [c.account || '—', taken].filter(Boolean).join(' · ');
  }

  protected otherSub(o: BestTarget): string {
    return `${this.i18n.t('castles.strength', { n: Math.round(o.castle.strength * 100) })} · ${this.routes(o.from.length)}`;
  }

  private routes(n: number): string {
    return this.i18n.t(n === 1 ? 'castles.target.routesOne' : 'castles.target.routes', { n });
  }

  private list(sizes: number[]): string {
    return new Intl.ListFormat(this.i18n.locale(), { type: 'conjunction' }).format(sizes.map(String));
  }

  private num(n: number): string {
    return n.toLocaleString(this.i18n.locale());
  }
}
