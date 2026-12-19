import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, afterNextRender, input, output, viewChild } from '@angular/core';
import { TPipe } from '../i18n/i18n';

let nextId = 0;

// Native modal <dialog>: dims the page, makes it inert, closes on X, Esc or a click outside, and gives focus back on close.
@Component({
  selector: 'app-modal',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dlg
      [attr.aria-labelledby]="titleId"
      [style.width]="width()"
      (cancel)="$event.preventDefault(); done()"
      (close)="done()"
      (mousedown)="downOutside = $event.target === dlg"
      (click)="downOutside && $event.target === dlg && done()"
      (keydown.tab)="trap($event)"
      (keydown.shift.tab)="trap($event)"
    >
      <div class="box">
        <header>
          <h2 [id]="titleId">{{ heading() }}</h2>
          <button type="button" class="x" [attr.aria-label]="'widget.close' | t" (click)="done()">✕</button>
        </header>
        <div class="body"><ng-content /></div>
        <ng-content select="[modal-foot]" />
      </div>
    </dialog>
  `,
  styles: `
    dialog {
      max-width: calc(100vw - 2rem);
      max-height: calc(100dvh - 2rem);
      padding: 0;
      border: 1px solid var(--line-2);
      border-radius: 16px;
      background: linear-gradient(var(--panel), #1b1815);
      color: var(--text);
      box-shadow: 0 30px 90px rgba(0, 0, 0, 0.75);
      overflow: hidden;
      &::backdrop {
        background: rgba(8, 7, 6, 0.62);
        backdrop-filter: blur(2px);
      }
    }
    .box {
      display: flex;
      flex-direction: column;
      max-height: calc(100dvh - 2rem);
    }
    header {
      display: flex;
      align-items: center;
      gap: var(--space-md);
      padding: var(--space-md) var(--space-lg);
      border-bottom: 1px solid var(--line);
      h2 {
        margin: 0;
        font-family: var(--font-title);
        font-size: var(--fs-lg);
        font-weight: 700;
        line-height: 1.1;
        color: var(--title);
      }
    }
    .x {
      margin-left: auto;
      width: 2rem;
      height: 2rem;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: none;
      color: var(--muted);
      font-size: var(--fs-sm);
      cursor: pointer;
      &:hover {
        color: var(--text);
        border-color: var(--copper-dim);
      }
    }
    .body {
      flex: 1 1 auto;
      min-height: 0;
      overflow: auto;
      padding: var(--space-lg);
    }
    :host ::ng-deep [modal-foot] {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: var(--space-sm);
      padding: var(--space-md) var(--space-lg);
      border-top: 1px solid var(--line);
      background: rgba(0, 0, 0, 0.15);
    }
  `,
})
export class ModalComponent implements OnDestroy {
  readonly heading = input.required<string>();
  readonly width = input('54rem');
  // CSS selector of the element that gets focus on open; else the first focusable one.
  readonly initialFocus = input('');
  // Where focus goes on close; else the element focused when the modal was created.
  readonly returnFocus = input<HTMLElement | null>(null);
  readonly closed = output<void>();

  protected readonly titleId = `modal-title-${++nextId}`;
  protected downOutside = false;
  private destroyed = false;
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  private readonly opener = document.activeElement as HTMLElement | null;

  constructor() {
    afterNextRender(() => {
      const el = this.dlg().nativeElement;
      if (!el.open) el.showModal();
      const sel = this.initialFocus();
      if (sel) el.querySelector<HTMLElement>(sel)?.focus();
    });
  }

  protected done(): void {
    // Removing an open <dialog> can still fire "close" after the component is gone.
    if (!this.destroyed) this.closed.emit();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    const target = this.returnFocus() ?? this.opener;
    if (target?.isConnected) target.focus();
  }

  // The modal makes the page inert, but Tab can still leave for the window itself.
  protected trap(ev: Event): void {
    const items = Array.from(
      this.dlg().nativeElement.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'),
    );
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    const back = (ev as KeyboardEvent).shiftKey;
    if (back && document.activeElement === first) {
      ev.preventDefault();
      last.focus();
    } else if (!back && document.activeElement === last) {
      ev.preventDefault();
      first.focus();
    }
  }
}
