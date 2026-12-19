import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { bridge, type ServiceItem, type ServiceKind } from '../background/bridge';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { SvcHoursComponent, SvcPriceComponent } from './services-bits.component';
import { ServicesState } from './services.state';
import { MAX_ACTIVE, span, typeKey } from './services-view';

const MAX_LINKS = 3;

// Meus anúncios: sign-in, characters and their verification on top, then the player's listings and requests.
@Component({
  selector: 'app-services-mine',
  imports: [FormsModule, TPipe, IconComponent, SvcHoursComponent, SvcPriceComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './services-mine.component.html',
  styleUrls: ['./services-shared.scss', './services-mine.component.scss'],
})
export class ServicesMineComponent {
  protected readonly state = inject(ServicesState);
  private i18n = inject(I18n);
  protected readonly kinds: readonly ServiceKind[] = ['service', 'sell'];
  protected readonly typeKey = typeKey;

  protected readonly character = signal('');
  protected readonly account = signal('');
  protected readonly linkLeague = signal('');

  protected readonly me = computed(() => this.state.me());
  protected readonly links = computed(() => this.me()?.links ?? []);
  protected readonly unverified = computed(() => this.links().filter((l) => !l.verified));
  protected readonly full = computed(() => this.links().length >= MAX_LINKS);
  protected readonly listings = computed(() => this.me()?.services ?? []);
  protected readonly allFull = computed(() => this.state.fullKinds().service && this.state.fullKinds().sell);
  protected readonly meters = computed(() =>
    this.kinds.map((kind) => {
      const n = this.state.activeCount()[kind];
      const max = MAX_ACTIVE[kind];
      return { kind, n, max, full: n >= max, left: Math.max(0, max - n), pips: Array.from({ length: max }, (_, i) => i < n) };
    }),
  );
  protected readonly leagueOptions = computed(() => this.state.leagues().map((o) => ({ value: String(o.value), label: o.label })));

  constructor() {
    effect(() => {
      if (!this.linkLeague()) this.linkLeague.set(this.state.league());
    });
  }

  protected expires(s: ServiceItem): string {
    return span(this.i18n, s.expiresAt - this.state.now());
  }

  protected openVerify(): void {
    const url = this.me()?.verifyUrl;
    if (url) void bridge.files.openExternal(url);
  }

  protected async addLink(): Promise<void> {
    const ok = await this.state.addLink(this.character().trim(), this.account().trim(), this.linkLeague() || this.state.league());
    if (ok) this.character.set('');
  }

  protected async removeLink(id: number, character: string): Promise<void> {
    if (!confirm(this.i18n.t('svc.link.removeAsk', { name: character }))) return;
    await this.state.removeLink(id);
  }

  protected async remove(id: number): Promise<void> {
    if (!confirm(this.i18n.t('svc.mine.removeAsk'))) return;
    await this.state.remove(id);
  }
}
