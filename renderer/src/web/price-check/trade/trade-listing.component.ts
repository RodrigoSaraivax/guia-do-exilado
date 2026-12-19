import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { bridge } from '../../background/bridge';
import { ConfigService } from '../../background/config.service';
import { I18n, TPipe } from '../../i18n/i18n';
import { GamePipe, GameTextService } from '../game-text.service';
import type { PricePlan } from '../filters/interfaces';
import { PriceService, type ListingRow } from './price.service';

const COLUMN = {
  preview: '22px',
  // The price keeps room for amount and icon; seller and listed shrink first.
  price: 'minmax(6rem,1fr)',
  stock: '52px',
  gemLevel: '34px',
  quality: '34px',
  dps: '46px',
  itemLevel: '36px',
  seller: 'minmax(0,112px)',
  listed: 'minmax(0,84px)',
  action: '22px',
  actions: '50px',
};

const MAX_ROWS = 20;
const SKELETON_ROWS = 10;

export interface Extraction {
  total: number;
  orb: number;
  profit: number;
  names: string;
}

@Component({
  selector: 'app-trade-listing',
  imports: [TPipe, GamePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './trade-listing.component.html',
  styleUrl: './trade-listing.component.scss',
})
export class TradeListingComponent {
  private cfg = inject(ConfigService);
  private i18n = inject(I18n);
  protected svc = inject(PriceService);
  private game = inject(GameTextService);

  readonly plan = input.required<PricePlan>();
  readonly extraction = input<Extraction | null>(null);
  readonly currency = output<string>();
  readonly openSite = output<void>();

  protected readonly rows = computed(() => this.svc.listings().slice(0, MAX_ROWS));
  // Placeholder rows while searching: the window opens at once at about its final height.
  protected readonly skelRows = Array.from({ length: SKELETON_ROWS }, (_, i) => i);
  protected readonly moreOnSite = computed(() => this.svc.total() > this.rows().length);
  // Stackable items: the seller's stock instead of a repeat count.
  protected readonly hasStock = computed(() => this.rows().some((r) => r.stack != null));
  protected readonly hasGemCols = computed(() => !!this.plan().gem);
  /** Support gems have no level: the column only shows when some listing has one. */
  protected readonly hasGemLevel = computed(() => this.hasGemCols() && this.rows().some((r) => r.level != null));
  protected readonly hasQuality = computed(() => this.hasGemCols() && this.rows().some((r) => r.quality != null));
  /** Gems always come with item level 0 and waystones use their tier, so neither shows it. */
  protected readonly hasItemLevel = computed(() => !this.plan().isWaystone && !this.hasGemCols());
  protected readonly hasDps = computed(() => this.rows().some((r) => r.dps));
  protected readonly showSeller = computed(() => this.cfg.config().price.showSeller);

  // Same order as the HTML columns.
  protected readonly cols = computed(() =>
    [
      COLUMN.preview,
      COLUMN.price,
      ...(this.hasStock() ? [COLUMN.stock] : []),
      ...(this.hasGemLevel() ? [COLUMN.gemLevel] : []),
      ...(this.hasQuality() ? [COLUMN.quality] : []),
      ...(this.hasDps() ? [COLUMN.dps] : []),
      ...(this.hasItemLevel() ? [COLUMN.itemLevel] : []),
      ...(this.showSeller() ? [COLUMN.seller] : []),
      COLUMN.listed,
      this.rows().some((r) => r.hideoutToken) ? COLUMN.actions : COLUMN.action,
    ].join(' '),
  );

  protected readonly tipId = signal('');

  protected hover(row: ListingRow | null, ev?: Event): void {
    if (!row?.tip) {
      this.tipId.set('');
      bridge.price.tip(null, 0);
      return;
    }
    const rowEl = (ev?.currentTarget as HTMLElement | undefined)?.closest('.tr');
    this.tipId.set(row.id);
    bridge.price.tip(this.game.tip(row.tip ?? null), rowEl?.getBoundingClientRect().top ?? 0);
  }

  protected statusTitle(status: 'online' | 'afk' | 'offline'): string {
    return this.i18n.t('price.status.' + status);
  }

  protected rate(n: number): string {
    return this.svc.num(n);
  }
}
