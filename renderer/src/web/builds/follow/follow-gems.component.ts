import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { FollowGem, FollowStage } from '../../../../../ipc/models';
import { I18n, TPipe } from '../../i18n/i18n';
import { FollowGemData } from './card/follow-gem-data';
import type { GemColor } from './card/follow-card-view';
import { diffStages } from './follow-stage';

interface GemView {
  key: string;
  name: string;
  level: number | null;
  color: GemColor;
  icon: string;
  isNew: boolean;
}

interface SkillRow {
  key: string;
  // Lead skill; null for a group with supports only (shown by its label).
  head: GemView | null;
  label: string;
  enabled: boolean;
  supports: GemView[];
}

// One line per skill: art, name in the game language, level, NEW, and its supports as small icons with their names below.
@Component({
  selector: 'app-follow-gems',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bx-h">
      <h3>{{ 'follow.gems.title' | t }}</h3>
      <span>
        {{ count() }}
        @if (removed()) {
          · {{ 'follow.gems.left' | t: { list: removed() } }}
        }
      </span>
    </div>
    <div class="gems">
      @for (r of rows(); track r.key) {
        <div class="gr" [class.off]="!r.enabled" [title]="r.enabled ? null : ('follow.gems.off' | t)">
          <span class="pic" [class]="'pic c-' + (r.head?.color ?? 'white')" aria-hidden="true">
            @if (r.head?.icon) {
              <img [src]="r.head!.icon" alt="" loading="lazy" />
            }
          </span>
          <span class="nm" [class]="'nm c-' + (r.head?.color ?? 'white')">
            {{ r.head?.name || r.label }}
            @if (r.head?.isNew) {
              <span class="new">{{ 'follow.gems.new' | t }}</span>
            }
          </span>
          <span class="lv">
            @if (!r.enabled) {
              {{ 'follow.gems.offShort' | t }}
            } @else if (r.head?.level) {
              {{ 'follow.gems.level' | t: { n: r.head!.level } }}
            }
          </span>
          @if (r.supports.length) {
            <span class="sp">
              @for (s of r.supports; track s.key) {
                <span
                  [class]="'sup c-' + s.color"
                  [class.nw]="s.isNew"
                  [title]="s.isNew ? s.name + ' · ' + ('follow.gems.newHint' | t) : s.name"
                  [attr.aria-label]="s.name"
                  role="img"
                >
                  @if (s.icon) {
                    <img [src]="s.icon" alt="" loading="lazy" />
                  }
                </span>
              }
            </span>
            <span class="sn">
              @for (s of r.supports; track s.key; let last = $last) {
                <span [class]="'snm c-' + s.color" [class.nw]="s.isNew">{{ s.name }}</span>{{ last ? '' : ', ' }}
              }
            </span>
          }
        </div>
      }
    </div>
  `,
  styleUrls: ['./follow-box.scss', './follow-gems.component.scss'],
})
export class FollowGemsComponent {
  private readonly gems = inject(FollowGemData);
  private readonly i18n = inject(I18n);
  readonly stage = input.required<FollowStage>();
  readonly prev = input<FollowStage | null>(null);

  private readonly diff = computed(() => diffStages(this.prev(), this.stage()));
  protected readonly removed = computed(() => this.diff().removedGems.map((n) => this.gems.name(n)).join(', '));

  protected readonly rows = computed<SkillRow[]>(() => {
    const added = new Set(this.diff().addedGems);
    const view = (g: FollowGem, i: number): GemView => ({
      key: `${i}:${g.name}`,
      name: this.gems.name(g.name),
      level: g.level,
      color: this.gems.color(g.name),
      icon: g.icon || this.gems.icon(g.name),
      isNew: added.has(g.name),
    });
    return this.stage()
      .groups.filter((g) => g.gems.length)
      .map((g, gi) => {
        const lead = g.gems.findIndex((x) => !x.support);
        const gems = g.gems.map(view);
        return {
          key: `${gi}:${g.label}`,
          head: lead >= 0 ? gems[lead] : null,
          label: g.label,
          enabled: g.enabled,
          supports: gems.filter((_, i) => i !== lead),
        };
      });
  });

  protected readonly count = computed(() => {
    const gems = this.stage().groups.flatMap((g) => g.gems);
    const skills = gems.filter((g) => !g.support).length;
    const t = (key: string, n: number) => this.i18n.t(n === 1 ? key + '.one' : key, { n });
    return [t('follow.sum.skills', skills), t('follow.sum.supports', gems.length - skills)].join(' · ');
  });

  constructor() {
    this.gems.load();
  }
}
