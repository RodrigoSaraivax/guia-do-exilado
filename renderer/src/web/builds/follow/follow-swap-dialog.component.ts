import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { TPipe } from '../../i18n/i18n';
import { IconComponent } from '../../ui/icon.component';
import { ModalComponent } from '../../ui/modal.component';
import { FollowImportComponent } from './follow-import.component';
import { FollowService } from './follow.service';

// Closed by the page when the build changes (an import went through).
@Component({
  selector: 'app-follow-swap-dialog',
  imports: [TPipe, IconComponent, ModalComponent, FollowImportComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal [heading]="'follow.head.change' | t" initialFocus="#follow-import-field" [returnFocus]="returnFocus()" (closed)="closed.emit()">
      <div class="cur">
        <span>{{ 'follow.pop.following' | t }}</span>
        <b>{{ buildName() || ('follow.head.noName' | t) }}</b>
        <span class="grow"></span>
        <button type="button" class="stop" [class.confirm]="confirmStop()" (click)="stop()" (blur)="confirmStop.set(false)">
          {{ (confirmStop() ? 'follow.head.stopSure' : 'follow.head.stop') | t }}
        </button>
      </div>
      <div class="opts">
        <section class="opt">
          <span class="ico" aria-hidden="true"><app-icon name="library" [size]="20" /></span>
          <h3>{{ 'follow.pop.lib' | t }}</h3>
          <p>{{ 'follow.pop.lib.d' | t }}</p>
          <span class="grow"></span>
          <button type="button" class="btn small primary" (click)="library.emit()">{{ 'follow.empty.library' | t }}</button>
        </section>
        <section class="opt">
          <span class="ico" aria-hidden="true"><app-icon name="download" [size]="20" /></span>
          <h3>{{ 'follow.pop.code' | t }}</h3>
          <p>{{ 'follow.pop.code.d' | t }}</p>
          <app-follow-import />
        </section>
      </div>
    </app-modal>
  `,
  styles: `
    .cur {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm);
      margin-bottom: var(--space-md);
      padding: var(--space-sm) var(--space-md);
      border: 1px solid var(--glass-line);
      border-radius: 10px;
      background: rgba(0, 0, 0, 0.18);
      color: var(--muted);
      font-size: var(--fs-xs);
      b {
        color: var(--title);
        font-family: var(--font-title);
        font-size: var(--fs-sm);
        overflow-wrap: anywhere;
      }
    }
    .grow {
      flex: 1;
    }
    .stop {
      border: 0;
      background: none;
      color: var(--muted);
      font-size: var(--fs-xs);
      text-decoration: underline;
      cursor: pointer;
      &:hover {
        color: var(--text);
      }
      &.confirm {
        color: #ffd2cb;
      }
    }
    .opts {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr);
      gap: var(--space-md);
      @media (max-width: 760px) {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    .opt {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      padding: var(--space-md) var(--space-lg);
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
      }
      > .btn {
        align-self: flex-start;
      }
    }
    .ico {
      display: grid;
      place-items: center;
      width: 2.75rem;
      height: 2.75rem;
      border: 1px solid var(--copper-dim);
      border-radius: 10px;
      background: rgba(201, 138, 82, 0.12);
      color: var(--copper-2);
    }
  `,
})
export class FollowSwapDialogComponent {
  private readonly follow = inject(FollowService);
  readonly buildName = input('');
  readonly returnFocus = input<HTMLElement | null>(null);
  readonly closed = output<void>();
  readonly library = output<void>();
  protected readonly confirmStop = signal(false);

  protected async stop(): Promise<void> {
    if (!this.confirmStop()) {
      this.confirmStop.set(true);
      return;
    }
    this.confirmStop.set(false);
    await this.follow.stop();
  }
}
