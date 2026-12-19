import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { ConfigService } from '../../background/config.service';
import { TPipe } from '../../i18n/i18n';
import { keyLabel } from '../../ui/key-label';
import { ModalComponent } from '../../ui/modal.component';

// "Ctrl++" ends in the plus key itself.
function keyParts(accel: string | undefined): string[] {
  const s = String(accel ?? '').trim();
  if (!s) return ['—'];
  const plus = s.endsWith('++');
  const parts = (plus ? s.slice(0, -2) : s).split('+').filter(Boolean);
  return [...parts, ...(plus ? ['+'] : [])].map(keyLabel);
}

@Component({
  selector: 'app-follow-how-dialog',
  imports: [TPipe, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal [heading]="'follow.side.how' | t" (closed)="closed.emit()">
      <div class="steps">
        <div class="st">
          <div class="art" aria-hidden="true">
            <div class="lib"><span></span><span class="on"></span><span></span><span></span></div>
            <div class="paste">{{ 'follow.pop.s1.art' | t }}</div>
          </div>
          <span class="num">{{ 'follow.pop.step' | t: { n: 1 } }}</span>
          <h3>{{ 'follow.pop.s1' | t }}</h3>
          <p>{{ 'follow.pop.s1.d' | t }}</p>
        </div>
        <div class="st">
          <div class="art" aria-hidden="true">
            <div class="tl"><i></i><b></b><i></i><b></b><i class="cur"></i><b class="off"></b><i class="off"></i></div>
            <span class="stage-ping">{{ 'follow.pop.s2.art' | t }}</span>
          </div>
          <span class="num">{{ 'follow.pop.step' | t: { n: 2 } }}</span>
          <h3>{{ 'follow.pop.s2' | t }}</h3>
          <p>{{ 'follow.pop.s2.d' | t }}</p>
        </div>
        <div class="st">
          <div class="art" aria-hidden="true">
            <div class="card">
              @for (c of cells; track c) {
                <span></span>
              }
            </div>
          </div>
          <span class="num">{{ 'follow.pop.step' | t: { n: 3 } }}</span>
          <h3>{{ 'follow.pop.s3' | t }}</h3>
          <div class="keys">
            @for (k of buildKey(); track $index) {
              @if (!$first) {
                <small>+</small>
              }
              <kbd>{{ k }}</kbd>
            }
            <small>{{ 'follow.pop.k.build' | t }}</small>
          </div>
          <div class="keys">
            @for (k of treeKey(); track $index) {
              @if (!$first) {
                <small>+</small>
              }
              <kbd>{{ k }}</kbd>
            }
            <small>{{ 'follow.pop.k.tree' | t }}</small>
          </div>
          <div class="keys"><kbd>Q</kbd><kbd>E</kbd><small>{{ 'follow.pop.k.stages' | t }}</small></div>
        </div>
      </div>
      <p class="note">
        <span aria-hidden="true">⟳</span>
        <span><b>{{ 'follow.pop.fresh' | t }}</b> {{ 'follow.pop.fresh.d' | t }}</span>
      </p>
      <footer modal-foot>
        <button type="button" class="btn small" (click)="closed.emit()">{{ 'follow.close' | t }}</button>
        <button type="button" class="btn small primary" (click)="swap.emit()">{{ 'follow.head.change' | t }}</button>
      </footer>
    </app-modal>
  `,
  styles: `
    .steps {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: var(--space-md);
      @media (max-width: 760px) {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    .st {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      padding: var(--space-md);
      border: 1px solid var(--glass-line);
      border-radius: 12px;
      background: rgba(0, 0, 0, 0.2);
      h3 {
        margin: 0;
        font-family: var(--font-title);
        font-size: var(--fs-md);
        font-weight: 600;
        line-height: 1.2;
        color: var(--title);
      }
      p {
        margin: 0;
        color: var(--text-2);
        font-size: var(--fs-xs);
        line-height: 1.5;
      }
    }
    .num {
      color: var(--copper-2);
      font-size: var(--fs-xs);
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    .art {
      position: relative;
      display: grid;
      place-items: center;
      height: 6rem;
      overflow: hidden;
      border: 1px solid var(--glass-line);
      border-radius: 9px;
      background: radial-gradient(circle at 50% 40%, rgba(201, 138, 82, 0.1), transparent 70%), #151310;
    }
    .lib {
      display: flex;
      gap: 6px;
      margin-bottom: 1.4rem;
      span {
        width: 2.2rem;
        height: 3rem;
        border: 1px solid var(--line-2);
        border-radius: 5px;
        background: linear-gradient(#2c251f, #1a1612);
        &.on {
          border-color: var(--copper);
          box-shadow: 0 0 0 2px rgba(201, 138, 82, 0.25);
        }
      }
    }
    .paste {
      position: absolute;
      left: 12px;
      right: 12px;
      bottom: 10px;
      display: flex;
      align-items: center;
      height: 1.3rem;
      padding: 0 8px;
      overflow: hidden;
      white-space: nowrap;
      border: 1px dashed var(--copper-dim);
      border-radius: 5px;
      color: var(--muted);
      font-size: var(--fs-xs);
    }
    .tl {
      display: flex;
      align-items: center;
      width: 80%;
      /* Leaves room for the "new stage" note above it. */
      margin-top: 1.4rem;
      i {
        flex: none;
        width: 10px;
        height: 10px;
        border-radius: 50%;
        background: var(--copper-dim);
        &.cur {
          width: 14px;
          height: 14px;
          background: var(--copper);
          box-shadow: 0 0 0 4px rgba(201, 138, 82, 0.2);
        }
        &.off {
          background: var(--line-2);
        }
      }
      b {
        flex: 1;
        height: 2px;
        background: var(--copper-dim);
        &.off {
          background: var(--line-2);
        }
      }
    }
    .stage-ping {
      position: absolute;
      top: 8px;
      right: 8px;
      padding: 2px 7px;
      border: 1px solid var(--copper-dim);
      border-radius: 6px;
      background: rgba(20, 18, 16, 0.95);
      color: var(--title);
      font-size: var(--fs-xs);
      white-space: nowrap;
    }
    .card {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 4px;
      width: 70%;
      height: 4rem;
      padding: 6px;
      border: 1px solid #3a5a8a;
      border-radius: 7px;
      background: rgba(18, 26, 40, 0.8);
      span {
        border-radius: 3px;
        background: rgba(134, 174, 240, 0.25);
      }
    }
    .keys {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      small {
        color: var(--muted);
        font-size: var(--fs-xs);
      }
    }
    kbd {
      display: inline-grid;
      place-items: center;
      min-width: 1.75rem;
      height: 1.65rem;
      padding: 0 7px;
      border: 1px solid #5a4a38;
      border-bottom-width: 3px;
      border-radius: 6px;
      background: #2a231c;
      color: #fbe6cc;
      font-family: var(--font-body);
      font-size: var(--fs-xs);
      font-weight: 700;
    }
    .note {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      margin: var(--space-md) 0 0;
      padding-top: var(--space-md);
      border-top: 1px solid var(--line);
      color: var(--muted);
      font-size: var(--fs-xs);
      b {
        color: var(--text-2);
      }
    }
  `,
})
export class FollowHowDialogComponent {
  private readonly cfg = inject(ConfigService);
  readonly closed = output<void>();
  readonly swap = output<void>();

  protected readonly cells = [1, 2, 3, 4, 5, 6, 7, 8];
  protected readonly buildKey = computed(() => keyParts(this.cfg.config().hotkeys.followBuild));
  protected readonly treeKey = computed(() => keyParts(this.cfg.config().hotkeys.passiveTree));
}
