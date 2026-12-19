import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import type { ServiceItem } from '../background/bridge';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { SelectComponent, type SelectOption } from '../ui/select.component';
import { SvcHoursComponent, SvcPriceComponent, SvcRepComponent, SvcWeekComponent, SvcWhoComponent } from './services-bits.component';
import { ServicesState } from './services.state';
import { SERVICE_TYPES, TYPE_ICONS, hoursText, inHours, matches, priceCompare, repCompare, toViewer } from './services-view';

type Sort = 'rep' | 'price' | 'new';

// Serviços tab: carry and help offers in a table; a click on a row opens its details below it.
@Component({
  selector: 'app-services-list',
  imports: [TPipe, IconComponent, SelectComponent, SvcHoursComponent, SvcPriceComponent, SvcRepComponent, SvcWeekComponent, SvcWhoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './services-list.component.html',
  styleUrls: ['./services-shared.scss', './services-list.component.scss'],
})
export class ServicesListComponent {
  protected readonly state = inject(ServicesState);
  private i18n = inject(I18n);
  protected readonly types = SERVICE_TYPES;
  protected readonly icons = TYPE_ICONS;

  protected readonly type = signal('');
  protected readonly query = signal('');
  protected readonly nowOnly = signal(false);
  protected readonly sort = signal<Sort>('rep');
  protected readonly open = signal(0);

  protected readonly all = computed(() => this.state.lists().service ?? []);
  protected readonly counts = computed(() => {
    const c: Record<string, number> = {};
    for (const s of this.all()) c[s.type] = (c[s.type] ?? 0) + 1;
    return c;
  });
  protected readonly sortOptions = computed<SelectOption[]>(() => [
    { value: 'rep', label: this.i18n.t('svc.sort.rep') },
    { value: 'price', label: this.i18n.t('svc.sort.price') },
    { value: 'new', label: this.i18n.t('svc.sort.new') },
  ]);
  protected readonly shown = computed(() => {
    const t = this.type();
    const q = this.query().trim().toLowerCase();
    const now = this.state.now();
    const list = this.all().filter((s) => (!t || s.type === t) && matches(s, q) && (!this.nowOnly() || inHours(s.schedule, now)));
    const by = this.sort();
    const cmp = by === 'price' ? priceCompare(this.state.rates(), list) : by === 'new' ? (a: ServiceItem, b: ServiceItem) => b.createdAt - a.createdAt : repCompare;
    return [...list].sort(cmp);
  });

  protected pick(t: string): void {
    this.type.set(this.type() === t ? '' : t);
  }

  protected toggle(id: number): void {
    this.open.set(this.open() === id ? 0 : id);
  }

  protected mine(s: ServiceItem): boolean {
    return this.state.myIds().has(s.id);
  }

  protected hours(s: ServiceItem): string {
    return s.schedule ? hoursText(this.i18n, toViewer(s.schedule, this.state.now())) : this.i18n.t('svc.hours.none');
  }

  protected request(e: Event, s: ServiceItem, mode: 'whisper' | 'copy'): void {
    e.stopPropagation();
    void this.state.request(s, mode);
  }
}
