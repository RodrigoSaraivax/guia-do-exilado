import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject } from '@angular/core';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { PageHeadComponent, PageHeadTab } from '../ui/page-head.component';
import { SelectComponent } from '../ui/select.component';
import { SideNavComponent, SideNavItem } from '../ui/side-nav.component';
import { EconomyConverterComponent } from './economy-converter.component';
import { EconomyDetailComponent } from './economy-detail.component';
import { EconomyQuotesComponent } from './economy-quotes.component';
import { EconomySearchComponent } from './economy-search.component';
import { EconomyTableComponent } from './economy-table.component';
import { EconomyState, FAV_KEY, KINDS } from './economy.state';

// Prices come through the main process; nothing is read from the game screen.
@Component({
  selector: 'app-economy',
  imports: [TPipe, IconComponent, SelectComponent, SideNavComponent, PageHeadComponent, EconomyQuotesComponent, EconomySearchComponent, EconomyTableComponent, EconomyDetailComponent, EconomyConverterComponent],
  providers: [EconomyState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './economy.component.html',
  styleUrls: ['./shared.scss', './economy.component.scss'],
})
export class EconomyComponent implements OnInit {
  private i18n = inject(I18n);
  protected readonly state = inject(EconomyState);

  private readonly updated = computed<Date | null>(() => {
    const times = this.state.times();
    const view = this.state.view() === 'fav' ? this.state.favs().map((f) => f.k) : [this.state.view()];
    const shown = this.state.filter().trim() ? Object.keys(times) : view.length ? view : ['Currency'];
    const at = shown.map((k) => times[k]).filter((t): t is number => t !== undefined);
    return at.length ? new Date(Math.min(...at)) : null;
  });

  constructor() {
    effect(() => {
      try {
        localStorage.setItem(FAV_KEY, JSON.stringify(this.state.favs()));
      } catch {
        /* no space left */
      }
    });
  }

  protected readonly convOptions = computed(() => this.state.currencyRows());

  protected readonly modeTabs: readonly PageHeadTab[] = [
    { id: 'currency', label: 'eco.tab.prices' },
    { id: 'converter', label: 'eco.tab.converter' },
  ];

  protected readonly navItems = computed<SideNavItem[]>(() => [
    { id: 'fav', icon: 'star', label: 'eco.favorites', count: this.state.favs().length },
    ...KINDS.map((k) => ({ id: k.id, icon: k.icon, label: k.label, section: k.section, image: k.image })),
  ]);

  protected readonly title = computed(() => (this.state.mode() === 'currency' && this.state.searching() ? this.i18n.t('eco.results') : ''));

  protected openView(id: string): void {
    this.state.mode.set('currency');
    this.state.filter.set('');
    void this.state.setView(id);
  }

  ngOnInit(): void {
    void this.state.start();
  }

  protected time(): string {
    const d = this.updated();
    return d ? d.toLocaleTimeString(this.i18n.locale(), { hour: '2-digit', minute: '2-digit' }) : '';
  }
}
