import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { ServiceCurrency, ServiceItem, ServiceRep, ServiceSchedule } from '../background/bridge';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { ServicesState } from './services.state';
import { CURRENCY_IMAGES, CURRENCY_NAMES, STARS, WEEK, dayOn, fmtAmount, hoursText, inHours, toViewer } from './services-view';

// Number with the game picture of the currency next to it.
@Component({
  selector: 'app-svc-price',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="price" [class]="size()"
    >{{ text() }} <img [src]="img()" [alt]="name()" [title]="name()" width="26" height="26" loading="lazy"
  /></span>`,
  styleUrl: './services-bits.scss',
})
export class SvcPriceComponent {
  private i18n = inject(I18n);
  readonly amount = input.required<number>();
  readonly currency = input.required<ServiceCurrency>();
  readonly size = input<'sm' | 'md' | 'lg'>('md');
  protected readonly text = computed(() => fmtAmount(this.amount(), this.i18n.lang()));
  protected readonly img = computed(() => CURRENCY_IMAGES[this.currency()]);
  protected readonly name = computed(() => CURRENCY_NAMES[this.currency()]);
}

@Component({
  selector: 'app-svc-rep',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="rate" [title]="'svc.rep.d' | t">
    <span class="stars" aria-hidden="true">
      @for (n of stars; track n) {
        <span [class.on]="rep().average !== null && n <= rep().average! + 0.25">★</span>
      }
    </span>
    @if (rep().average !== null) {
      <b>{{ avg() }}</b>
    }
    <small>{{ 'svc.rep.count' | t: { n: rep().count } }}</small>
  </span>`,
  styleUrl: './services-bits.scss',
})
export class SvcRepComponent {
  private i18n = inject(I18n);
  readonly rep = input.required<ServiceRep>();
  protected readonly stars = STARS;
  protected readonly avg = computed(() => fmtAmount(this.rep().average ?? 0, this.i18n.lang()));
}

// Character, reputation tier and Discord name.
@Component({
  selector: 'app-svc-who',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="who">
    <span class="char" [title]="('svc.discord' | t) + ': ' + s().owner.name">{{ s().character }}</span>
    @if (s().rep.tier !== 'none') {
      <span class="tier" [attr.data-tier]="s().rep.tier">{{ 'svc.tier.' + s().rep.tier | t }}</span>
    }
  </div>`,
  styleUrl: './services-bits.scss',
})
export class SvcWhoComponent {
  readonly s = input.required<ServiceItem>();
}

// "In hours now" / "Outside hours", worked out in the viewer's clock; never "online".
@Component({
  selector: 'app-svc-hours',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="avail" [class.on]="open()"
      ><i></i>{{ (schedule() ? (open() ? 'svc.hours.in' : 'svc.hours.out') : 'svc.hours.none') | t }}</span
    >
    @if (withText() && text()) {
      <span class="hours">{{ text() }}</span>
    }`,
  styleUrl: './services-bits.scss',
})
export class SvcHoursComponent {
  private state = inject(ServicesState);
  private i18n = inject(I18n);
  readonly schedule = input.required<ServiceSchedule | null>();
  readonly withText = input(true);
  protected readonly open = computed(() => inHours(this.schedule(), this.state.now()));
  protected readonly text = computed(() => {
    const s = this.schedule();
    return s ? hoursText(this.i18n, toViewer(s, this.state.now())) : '';
  });
}

// Seven day boxes, lit on the days the hours start (viewer's clock).
@Component({
  selector: 'app-svc-week',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="week">
    @for (d of week; track d) {
      <span [class.on]="on(d)" [title]="'svc.day.' + d | t">{{ 'svc.dayShort.' + d | t }}</span>
    }
  </div>`,
  styleUrl: './services-bits.scss',
})
export class SvcWeekComponent {
  private state = inject(ServicesState);
  readonly schedule = input.required<ServiceSchedule>();
  protected readonly week = WEEK;
  private readonly days = computed(() => toViewer(this.schedule(), this.state.now()).days);
  protected on(d: number): boolean {
    return dayOn(this.days(), d);
  }
}
