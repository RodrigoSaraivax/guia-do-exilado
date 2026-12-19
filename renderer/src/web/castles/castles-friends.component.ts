import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { I18n, TPipe } from '../i18n/i18n';
import { ACCOUNT_RE, type FollowError, castleTier, sameAccount, takenWithin } from './castles-data';
import { CastlesShieldComponent } from './castles-shield';
import { CastlesService } from './castles.service';

// "Recently" in the friends list.
const RECENT_MS = 6 * 60 * 60 * 1000;

// "Friends and guild": followed accounts, their castles and a notice when one loses a castle.
@Component({
  selector: 'app-castles-friends',
  imports: [TPipe, CastlesShieldComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card">
      <h3 class="ct">{{ 'castles.friends' | t }} <small>{{ 'castles.friends.n' | t: { n: svc.followed().length } }}</small></h3>
      <form class="add" (submit)="$event.preventDefault(); add()">
        <input
          type="text"
          [value]="draft()"
          (input)="draft.set($any($event.target).value); error.set('')"
          placeholder="Exile#1234"
          spellcheck="false"
          autocomplete="off"
          [attr.aria-label]="'castles.friends' | t"
          [attr.aria-invalid]="bad()"
        />
        <button class="btn small primary" type="submit" [disabled]="bad() || !draft().trim()">{{ 'castles.friends.follow' | t }}</button>
      </form>
      @if (bad()) {
        <p class="err">{{ 'castles.account.bad' | t }}</p>
      } @else if (error()) {
        <p class="err">{{ 'castles.friends.' + error() | t }}</p>
      }
      <div class="list">
        @for (f of rows(); track f.account) {
          <div class="friend">
            <button type="button" class="li" (click)="see(f.account, f.first)">
              @if (f.first !== null) {
                <svg class="ico" [cwShield]="f.faction" [tier]="f.tier"></svg>
              } @else {
                <span class="ico none" aria-hidden="true"></span>
              }
              <span>
                <span class="nm">{{ f.account }}</span>
                <span class="sub">{{ f.sub }}</span>
              </span>
              <span class="pill soft">{{ 'castles.friends.see' | t }}</span>
            </button>
            <button type="button" class="rm" (click)="svc.unfollow(f.account)" [title]="'castles.friends.remove' | t" [attr.aria-label]="'castles.friends.remove' | t">✕</button>
          </div>
        } @empty {
          <p class="empty">{{ 'castles.friends.empty' | t }}</p>
        }
      </div>
      @if (rows().length) {
        <p class="note">{{ 'castles.friends.note' | t }}</p>
      }
    </section>
  `,
  styleUrl: './castles-side.scss',
  styles: `
    .add {
      display: flex;
      gap: 8px;
      margin-bottom: 8px;
      input {
        flex: 1;
        min-width: 0;
      }
    }
    .err {
      margin: 0 0 8px;
      color: var(--danger);
      font-size: var(--fs-xs);
    }
    .friend {
      display: flex;
      align-items: center;
      gap: 4px;
      .li {
        flex: 1;
        min-width: 0;
      }
    }
    .li > span:nth-child(2) {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .nm {
      overflow-wrap: anywhere;
    }
    .none {
      display: block;
      border: 1px dashed var(--line-2);
      border-radius: 50%;
    }
    .rm {
      padding: 4px 6px;
      border: 0;
      border-radius: 6px;
      background: none;
      color: var(--muted);
      font-size: var(--fs-xs);
      cursor: pointer;
      &:hover,
      &:focus-visible {
        color: var(--danger);
        background: rgba(255, 255, 255, 0.05);
      }
    }
    .note {
      margin: 8px 4px 0;
      color: var(--muted);
      font-size: var(--fs-xs);
    }
  `,
})
export class CastlesFriendsComponent {
  protected readonly svc = inject(CastlesService);
  private i18n = inject(I18n);

  protected readonly draft = signal('');
  protected readonly error = signal<FollowError>('');
  protected readonly bad = computed(() => !!this.draft().trim() && !ACCOUNT_RE.test(this.draft().trim()));

  protected readonly rows = computed(() => {
    const now = this.svc.now();
    return this.svc.followed().map((account) => {
      const list = this.svc.castles().filter((c) => sameAccount(c.account, account));
      const first = list[0] ?? null;
      const count = list.length ? this.i18n.t(list.length === 1 ? 'castles.lords.one' : 'castles.lords.n', { n: list.length }) : this.i18n.t('castles.friends.none');
      const recent = list.some((c) => takenWithin(c, now, RECENT_MS)) ? ` · ${this.i18n.t('castles.friends.recent')}` : '';
      return { account, first: first?.index ?? null, faction: first?.faction ?? 'Ezomyte', tier: castleTier(first?.commanders ?? 0), sub: count + recent };
    });
  });

  protected add(): void {
    const err = this.svc.follow(this.draft());
    this.error.set(err);
    if (!err) this.draft.set('');
  }

  protected see(account: string, first: number | null): void {
    this.svc.query.set(account);
    if (first !== null) this.svc.selected.set(first);
  }
}
