import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { bridge, type AuthorFilter, type AuthorFiltersState, type LootfilterReply } from '../background/bridge';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { LootfilterState } from './lootfilter.state';

const isState = (r: LootfilterReply<AuthorFiltersState> | undefined): r is AuthorFiltersState => !!r && typeof r === 'object' && 'filters' in r;

// The author's own filters, read from his profile page; following happens on the site, by the player's click.
@Component({
  selector: 'app-lootfilter-author',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './lootfilter-author.component.html',
  styleUrl: './lootfilter-author.component.scss',
})
export class LootfilterAuthorComponent implements OnInit {
  private i18n = inject(I18n);
  protected readonly lf = inject(LootfilterState);
  private api = bridge.lootfilter;

  protected readonly data = signal<AuthorFiltersState | null>(null);
  protected readonly reading = signal(false);
  protected readonly following = signal('');
  protected readonly justClosed = signal('');
  protected readonly failed = signal(false);

  protected readonly filters = computed(() => this.data()?.filters ?? []);

  protected readonly readAt = computed(() => {
    const at = this.data()?.fetchedAt;
    if (!at) return '';
    const date = new Date(at).toLocaleString(this.i18n.locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    return this.i18n.t('lf.zh.readAt', { date });
  });

  ngOnInit(): void {
    void this.load('cache').then(() => this.load('auto'));
  }

  protected day(f: AuthorFilter): string {
    if (!f.updatedAt) return '';
    const [y, m, d] = f.updatedAt.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(this.i18n.locale(), { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  protected async refresh(): Promise<void> {
    await this.load('force');
  }

  protected async check(): Promise<void> {
    await this.run(() => this.api.authorCheck());
  }

  protected async login(): Promise<void> {
    this.reading.set(true);
    try {
      await bridge.price.login();
    } finally {
      this.reading.set(false);
    }
    await this.load('force');
  }

  // Resolves when the player closes the site window.
  protected async follow(f: AuthorFilter): Promise<void> {
    if (this.following()) return;
    this.following.set(f.id);
    this.justClosed.set('');
    try {
      const r = await this.api.authorOpen(f.id);
      if (isState(r)) this.data.set(r);
      if (!this.filters().find((x) => x.id === f.id)?.file) this.justClosed.set(f.name);
      await this.lf.refresh();
    } catch {
      this.failed.set(true);
    } finally {
      this.following.set('');
    }
  }

  protected adjust(f: AuthorFilter): void {
    if (f.file) void this.lf.select(f.file);
  }

  private load(mode: 'cache' | 'auto' | 'force'): Promise<void> {
    return this.run(() => this.api.authorList(mode));
  }

  private async run(call: () => Promise<LootfilterReply<AuthorFiltersState>>): Promise<void> {
    this.reading.set(true);
    try {
      const r = await call();
      this.failed.set(!isState(r));
      if (isState(r)) this.data.set(r);
    } catch {
      this.failed.set(true);
    } finally {
      this.reading.set(false);
    }
  }
}
