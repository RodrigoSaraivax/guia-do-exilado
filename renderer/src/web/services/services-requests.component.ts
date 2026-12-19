import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { ServiceRequest } from '../background/bridge';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { ServicesState } from './services.state';
import { STARS, VOUCH_WAIT_MS, span } from './services-view';

@Component({
  selector: 'app-services-requests',
  imports: [FormsModule, TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './services-requests.component.html',
  styleUrls: ['./services-shared.scss', './services-requests.component.scss'],
})
export class ServicesRequestsComponent {
  protected readonly state = inject(ServicesState);
  private i18n = inject(I18n);
  protected readonly stars = STARS;
  // Stars and text picked per request before sending.
  protected readonly picked = signal<Record<number, number>>({});
  protected readonly texts = signal<Record<number, string>>({});

  constructor() {
    // Fresh on every visit: "can rate" changes with time.
    if (this.state.loggedIn()) void this.state.loadRequests();
  }

  protected ago(r: ServiceRequest): string {
    return span(this.i18n, this.state.now() - r.createdAt);
  }

  // Minutes left before the request can be rated (the server has the last word).
  protected waitLeft(r: ServiceRequest): string {
    return span(this.i18n, r.createdAt + VOUCH_WAIT_MS - this.state.now());
  }

  protected tooSoon(r: ServiceRequest): boolean {
    return this.state.now() - r.createdAt < VOUCH_WAIT_MS;
  }

  protected pick(id: number, n: number): void {
    this.picked.update((p) => ({ ...p, [id]: n }));
  }

  protected setText(id: number, text: string): void {
    this.texts.update((t) => ({ ...t, [id]: text }));
  }

  protected async send(r: ServiceRequest): Promise<void> {
    const stars = this.picked()[r.id];
    if (!stars) return;
    await this.state.vouch(r.id, stars, (this.texts()[r.id] ?? '').trim());
  }
}
