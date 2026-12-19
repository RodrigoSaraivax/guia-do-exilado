import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import type { FollowStage } from '../../../../../ipc/models';
import { I18n, TPipe } from '../../i18n/i18n';
import { diffStages, previousStage } from './follow-stage';

const MAX_LEVEL = 100;

interface StageView {
  id: string;
  title: string;
  start: number | null;
  user: number | null;
  range: string;
  summary: string;
  done: boolean;
  skipped: boolean;
}

// Vertical timeline of the stages; skip and level tools show on the picked or hovered stage.
@Component({
  selector: 'app-follow-stages',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol class="tl" [attr.aria-label]="'follow.stages' | t">
      @for (s of views(); track s.id; let i = $index) {
        <li class="es" [class.done]="s.done" [class.skipped]="s.skipped" [class.cur]="i === current() && level() != null" [class.sel]="i === selected()">
          <span class="dot" aria-hidden="true"></span>
          <div class="bd">
            <button type="button" class="pick" [attr.aria-pressed]="i === selected()" (click)="pick.emit(i)">
              <span class="t" [title]="s.title">{{ s.title || ('follow.stage.n' | t: { n: i + 1 }) }}</span>
              @if (i === current() && level() != null) {
                <span class="you">{{ 'follow.stage.you' | t }}</span>
              }
            </button>
            @if (s.range) {
              <small>{{ s.range }}</small>
            }
            <small class="c">{{ s.skipped ? ('follow.stage.skippedNote' | t) : s.summary }}</small>
            @if (s.start == null || s.user != null) {
              <label class="ask" [class.need]="s.start == null">
                <span>{{ 'follow.stage.from' | t }}</span>
                <input
                  type="number"
                  inputmode="numeric"
                  min="1"
                  [max]="maxLevel"
                  [value]="s.user ?? ''"
                  [placeholder]="'follow.stage.levelPh' | t"
                  (change)="commit(s.id, s.user, $any($event.target))"
                />
              </label>
            }
            <button
              type="button"
              class="skip"
              [disabled]="!s.skipped && lastKept()"
              [attr.aria-pressed]="s.skipped"
              [title]="(s.skipped ? 'follow.stage.unskipTip' : 'follow.stage.skipTip') | t"
              (click)="setSkip.emit({ id: s.id, skipped: !s.skipped })"
            >
              {{ (s.skipped ? 'follow.stage.unskip' : 'follow.stage.skip') | t }}
            </button>
          </div>
        </li>
      }
    </ol>
  `,
  styleUrl: './follow-stages.component.scss',
})
export class FollowStagesComponent {
  private readonly i18n = inject(I18n);
  readonly stages = input.required<readonly FollowStage[]>();
  readonly starts = input.required<readonly (number | null)[]>();
  readonly current = input(-1);
  readonly selected = input(0);
  readonly level = input<number | null>(null);
  readonly pick = output<number>();
  readonly setLevel = output<{ id: string; level: number | null }>();
  readonly setSkip = output<{ id: string; skipped: boolean }>();
  protected readonly maxLevel = MAX_LEVEL;
  // The only stage left cannot be skipped.
  protected readonly lastKept = computed(() => this.stages().filter((s) => !s.skipped).length <= 1);

  protected readonly views = computed<StageView[]>(() => {
    const list = this.stages();
    const starts = this.starts();
    const lv = this.level();
    return list.map((s, i) => {
      const start = starts[i] ?? null;
      return {
        id: s.id,
        title: s.title.trim(),
        start,
        user: s.userLevel,
        range: this.range(start, this.nextStart(list, starts, i)),
        summary: this.summary(previousStage(list, i), s),
        done: !s.skipped && lv != null && start != null && start <= lv && i !== this.current(),
        skipped: !!s.skipped,
      };
    });
  });

  // The field always ends showing what was kept: a bad number goes back to the old level.
  protected commit(id: string, old: number | null, el: HTMLInputElement): void {
    const raw = el.value.trim();
    const n = Math.floor(Number(raw));
    // Text the number field refuses ("e", "-") reads as empty: it must not clear the level.
    const level = el.validity.badInput ? old : !raw ? null : n >= 1 ? Math.min(MAX_LEVEL, n) : old;
    el.value = level == null ? '' : String(level);
    if (level !== old) this.setLevel.emit({ id, level });
  }

  // Start of the next kept stage that begins later (where this one ends).
  private nextStart(list: readonly FollowStage[], starts: readonly (number | null)[], i: number): number | null {
    const own = starts[i];
    if (own == null) return null;
    for (let j = i + 1; j < list.length; j++) {
      const s = starts[j];
      if (!list[j].skipped && s != null && s > own) return s;
    }
    return null;
  }

  private range(start: number | null, next: number | null): string {
    if (start == null) return '';
    return next != null ? this.i18n.t('follow.stage.range', { a: start, b: next }) : this.i18n.t('follow.stage.level', { n: start });
  }

  // "2 skills · 3 supports" for the first stage, then what changed from the stage before.
  private summary(prev: FollowStage | null, cur: FollowStage): string {
    const gems = cur.groups.flatMap((g) => g.gems);
    const t = (key: string, n: number) => this.i18n.t(n === 1 ? key + '.one' : key, { n });
    if (!prev) {
      const skills = gems.filter((g) => !g.support).length;
      return [t('follow.sum.skills', skills), t('follow.sum.supports', gems.length - skills)].join(' · ');
    }
    const d = diffStages(prev, cur);
    const added = gems.filter((g) => d.addedGems.includes(g.name));
    const skills = added.filter((g) => !g.support).length;
    const parts: string[] = [];
    if (skills) parts.push(t('follow.sum.newSkills', skills));
    if (added.length - skills) parts.push(t('follow.sum.newSupports', added.length - skills));
    if (d.removedGems.length) parts.push(t('follow.sum.out', d.removedGems.length));
    return parts.join(' · ') || this.i18n.t('follow.sum.same');
  }
}
