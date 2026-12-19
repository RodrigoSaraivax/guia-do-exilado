import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { TPipe } from '../../i18n/i18n';
import { IconComponent } from '../../ui/icon.component';
import { FollowImportStore } from './follow-import.store';

@Component({
  selector: 'app-follow-import',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="imp" [class.big]="big()" (submit)="$event.preventDefault(); submit()">
      <label class="lbl" [class.sr]="!big()" for="follow-import-field">{{ 'follow.import.label' | t }}</label>
      <div class="row">
        <input
          id="follow-import-field"
          type="text"
          autocomplete="off"
          spellcheck="false"
          [value]="text()"
          [disabled]="store.busy()"
          [placeholder]="'follow.import.placeholder' | t"
          (input)="onInput($any($event.target).value)"
        />
        <button class="btn primary" [class.small]="!big()" type="submit" [disabled]="store.busy() || !text().trim()">
          @if (store.busy()) {
            <app-icon name="hourglass" [size]="16" /> {{ 'follow.import.busy' | t }}
          } @else {
            <app-icon name="download" [size]="16" /> {{ 'follow.import.go' | t }}
          }
        </button>
      </div>
      @if (showStatus()) {
        @if (store.busy()) {
          <p class="msg" role="status">{{ 'follow.import.wait' | t }}</p>
        } @else if (store.error(); as code) {
          <p class="msg err" role="alert"><app-icon name="info" [size]="15" /> {{ 'follow.err.' + code | t }}</p>
        }
      }
      <div class="sites" [attr.aria-label]="'follow.import.sites' | t">
        <span class="sl">{{ 'follow.import.sites' | t }}</span>
        @for (s of sites; track s) {
          <span class="pill">{{ s }}</span>
        }
      </div>
    </form>
  `,
  styles: `
    :host {
      display: block;
    }
    .imp {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .lbl {
      color: var(--muted);
      font-size: var(--fs-sm);
    }
    .sr {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    .big .lbl {
      color: var(--text-2);
      font-size: var(--fs-md);
    }
    .row {
      display: flex;
      gap: var(--space-sm);
      flex-wrap: wrap;
      input {
        flex: 1 1 12rem;
        min-width: 0;
        font-size: var(--fs-sm);
      }
      .btn {
        flex: none;
      }
    }
    .msg {
      margin: 0;
      display: flex;
      align-items: center;
      gap: 6px;
      color: var(--muted);
      font-size: var(--fs-sm);
      &.err {
        color: var(--warn);
      }
    }
    .sites {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      .sl {
        color: var(--muted);
        font-size: var(--fs-xs);
        margin-right: 2px;
      }
    }
    .pill {
      border: 1px solid var(--line-2);
      border-radius: 6px;
      padding: 1px 8px;
      font-size: var(--fs-xs);
      color: var(--text-2);
      background: var(--bg-2);
    }
  `,
})
export class FollowImportComponent {
  protected readonly store = inject(FollowImportStore);
  readonly big = input(false);
  // Off where the page already shows the import state above.
  readonly showStatus = input(true);
  protected readonly text = signal('');
  protected readonly sites = ['Path of Building', 'pobb.in', 'poe.ninja', 'Maxroll', 'Mobalytics', 'PoE Vault', 'poe2db', 'pastebin', 'rentry'];

  protected onInput(v: string): void {
    this.text.set(v);
    if (this.store.error()) this.store.clearError();
  }

  protected async submit(): Promise<void> {
    if (await this.store.run(this.text())) this.text.set('');
  }
}
