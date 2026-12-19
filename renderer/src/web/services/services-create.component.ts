import { ChangeDetectionStrategy, Component, HostListener, computed, effect, inject, output, signal } from '@angular/core';
import type { ServiceCurrency, ServiceDraft, ServiceEta, ServiceKind } from '../background/bridge';
import { I18n, TPipe } from '../i18n/i18n';
import { SelectComponent, type SelectOption } from '../ui/select.component';
import { IconComponent } from '../ui/icon.component';
import { SvcPriceComponent } from './services-bits.component';
import { ServicesState } from './services.state';
import { CURRENCIES, CURRENCY_IMAGES, CURRENCY_NAMES, ETAS, MAX_ACTIVE, WEEK, dayOn, typeKey, typesOf } from './services-view';

const KINDS: readonly ServiceKind[] = ['service', 'sell'];
const MAX_AMOUNT = 1e6;
const MAX_QTY = 100000;
const WEEKDAYS = 62;
const TITLE = [3, 60] as const;
const NEEDS_MAX = 80;
const DETAILS_MAX = 300;

const toMin = (hhmm: string): number => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
};
const twoDecimals = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

// The "new listing" window: service or bulk sale, always from a verified character.
@Component({
  selector: 'app-services-create',
  imports: [TPipe, IconComponent, SelectComponent, SvcPriceComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './services-create.component.html',
  styleUrls: ['./services-shared.scss', './services-create.component.scss'],
})
export class ServicesCreateComponent {
  protected readonly state = inject(ServicesState);
  private i18n = inject(I18n);
  readonly closed = output<boolean>();

  protected readonly kinds = KINDS;
  protected readonly currencies = CURRENCIES;
  protected readonly currencyImages = CURRENCY_IMAGES;
  protected readonly currencyNames = CURRENCY_NAMES;
  protected readonly etas = ETAS;
  protected readonly week = WEEK;
  protected readonly limits = { title: TITLE[1], needs: NEEDS_MAX, details: DETAILS_MAX };
  protected readonly maxActive = MAX_ACTIVE;

  protected readonly kind = signal<ServiceKind>(this.state.view() === 'market' ? 'sell' : 'service');
  protected readonly type = signal<string>('');
  protected readonly linkId = signal(0);
  protected readonly title = signal('');
  protected readonly qty = signal(100);
  protected readonly minQty = signal(10);
  protected readonly amount = signal(1);
  protected readonly currency = signal<ServiceCurrency>('divine');
  protected readonly eta = signal<ServiceEta>('30m');
  protected readonly needs = signal('');
  protected readonly days = signal(WEEKDAYS);
  protected readonly from = signal('19:00');
  protected readonly to = signal('23:00');
  protected readonly details = signal('');

  protected readonly bulk = computed(() => this.kind() !== 'service');
  protected readonly full = computed(() => this.state.fullKinds()[this.kind()]);
  protected readonly links = computed(() => this.state.verifiedLinks());
  protected readonly typeOptions = computed<SelectOption[]>(() => typesOf(this.kind()).map((t) => ({ value: t, label: this.i18n.t(typeKey(this.kind(), t)) })));
  protected readonly linkOptions = computed<SelectOption[]>(() => this.links().map((l) => ({ value: l.id, label: `${l.character} · ${l.league}` })));
  protected readonly etaOptions = computed<SelectOption[]>(() => ETAS.map((e) => ({ value: e, label: this.i18n.t('svc.eta.' + e) })));

  protected readonly problem = computed(() => {
    const title = this.title().trim();
    if (title.length < TITLE[0]) return 'svc.new.err.title';
    const a = this.amount();
    if (!Number.isFinite(a) || a <= 0 || a > MAX_AMOUNT || !twoDecimals(a)) return 'svc.new.err.price';
    if (this.bulk()) {
      const q = this.qty();
      const m = this.minQty();
      if (!Number.isInteger(q) || q < 1 || q > MAX_QTY || !Number.isInteger(m) || m < 1 || m > q) return 'svc.new.err.qty';
    }
    if (!this.days()) return 'svc.new.err.days';
    if (toMin(this.from()) < 0 || toMin(this.to()) < 0) return 'svc.new.err.hours';
    return '';
  });

  constructor() {
    effect(() => {
      const types = typesOf(this.kind());
      if (!types.includes(this.type())) this.type.set(types[0]);
    });
    effect(() => {
      const links = this.links();
      if (!links.some((l) => l.id === this.linkId())) this.linkId.set(links[0]?.id ?? 0);
    });
  }

  // Closing mid-publish would hide the result of a request already sent.
  @HostListener('document:keydown.escape')
  protected escape(): void {
    if (!this.state.busy()) this.close();
  }

  protected close(): void {
    this.closed.emit(false);
  }

  protected dayOn(d: number): boolean {
    return dayOn(this.days(), d);
  }

  protected toggleDay(d: number): void {
    this.days.update((m) => m ^ (1 << d));
  }

  protected num(v: string): number {
    return v.trim() === '' ? NaN : Number(v.replace(',', '.'));
  }

  protected async publish(): Promise<void> {
    if (this.full() || this.problem() || !this.linkId()) return;
    const draft: ServiceDraft = {
      linkId: this.linkId(),
      kind: this.kind(),
      type: this.type() as ServiceDraft['type'],
      title: this.title().trim(),
      amount: Math.round(this.amount() * 100) / 100,
      currency: this.currency(),
      days: this.days(),
      fromMin: toMin(this.from()),
      toMin: toMin(this.to()),
      // Minutes east of UTC, the same sign the server uses.
      tz: -new Date().getTimezoneOffset(),
      details: this.details().trim(),
      ...(this.bulk() ? { qty: this.qty(), minQty: this.minQty() } : { eta: this.eta(), needs: this.needs().trim() }),
    };
    if (await this.state.create(draft)) this.closed.emit(true);
  }
}
