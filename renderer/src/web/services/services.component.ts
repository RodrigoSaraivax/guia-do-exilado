import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { SelectComponent } from '../ui/select.component';
import { PageHeadComponent, PageHeadTab } from '../ui/page-head.component';
import { ServicesCreateComponent } from './services-create.component';
import { ServicesListComponent } from './services-list.component';
import { ServicesMarketComponent } from './services-market.component';
import { ServicesMineComponent } from './services-mine.component';
import { ServicesRequestsComponent } from './services-requests.component';
import { ServicesState } from './services.state';
import { VIEWS, type ServicesView } from './services-view';

// One menu entry; ?tab=services|market|mine|history picks the screen through the tabs on top. Browser test: #/servicos?demo=1.
@Component({
  selector: 'app-services',
  imports: [TPipe, IconComponent, SelectComponent, PageHeadComponent, ServicesCreateComponent, ServicesListComponent, ServicesMarketComponent, ServicesMineComponent, ServicesRequestsComponent],
  providers: [ServicesState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './services.component.html',
  styleUrls: ['./services-shared.scss', './services.component.scss'],
})
export class ServicesComponent {
  protected readonly state = inject(ServicesState);
  private router = inject(Router);
  protected readonly tabs: readonly PageHeadTab[] = VIEWS.map((id) => ({ id, label: 'svc.tab.' + id }));

  protected selectTab(id: string): void {
    void this.router.navigate(['/servicos'], { queryParams: { tab: id } });
  }

  constructor() {
    inject(ActivatedRoute)
      .queryParamMap.pipe(takeUntilDestroyed())
      .subscribe((p) => {
        const t = p.get('tab') as ServicesView | null;
        this.state.setView(t && VIEWS.includes(t) ? t : 'services');
      });
    void this.state.start();
    inject(DestroyRef).onDestroy(() => this.state.stop());
  }

  // After publishing (or to sign in first) the player lands on "My listings".
  protected closeCreate(toMine: boolean): void {
    this.state.creating.set(false);
    if (toMine) void this.router.navigate(['/servicos'], { queryParams: { tab: 'mine' } });
  }
}
