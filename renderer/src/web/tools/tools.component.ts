import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { CraftDataService } from '../craft/craft-data.service';
import { ToolsService } from './tools.service';
import { MacrosComponent } from '../macros/macros.component';
import { AlarmsComponent } from '../alarms/alarms.component';
import { CraftComponent } from '../craft/craft.component';
import { NotesComponent } from '../notes/notes.component';
// --- slot: anoints --- (import the Anoints tab component here and add it to `imports`)
import { AnointsComponent } from '../anoints/anoints.component';
// --- slot: live ---
import { LiveSearchComponent } from '../live-search/live-search.component';
import { PageHeadComponent, PageHeadTab } from '../ui/page-head.component';
import { TOOLS_PAGE_TABS } from '../shell/nav-groups';

// --- slot: anoints --- (add 'anoints' to Tab and TAB_IDS)
type Tab = 'alarm' | 'notes' | 'macros' | 'craft' | 'anoints' | 'live';
const TAB_IDS: Tab[] = ['macros', 'craft', 'anoints', 'live', 'alarm', 'notes'];

@Component({
  selector: 'app-tools',
  imports: [AlarmsComponent, CraftComponent, NotesComponent, MacrosComponent, AnointsComponent, LiveSearchComponent, PageHeadComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tools.component.html',
  styleUrl: './tools.component.scss',
})
export class ToolsComponent {
  // Injected here too so the alarms show on the tab card.
  protected tools = inject(ToolsService);

  protected readonly tab = signal<Tab>('macros');
  // Macros, Alarms and Notes share one menu entry, so they get tabs here.
  protected readonly pageTabs: readonly PageHeadTab[] = TOOLS_PAGE_TABS.map((id) => ({ id, label: 'tools.tab.' + id }));
  protected readonly showTabs = computed(() => TOOLS_PAGE_TABS.includes(this.tab()));
  private readonly router = inject(Router);

  protected selectTab(id: string): void {
    void this.router.navigate([], { queryParams: { tab: id }, queryParamsHandling: 'merge' });
  }

  constructor() {
    const router = this.router;
    // Craft icons and prices start loading here (Craft is usually the next tab).
    inject(CraftDataService).loadPrices();
    inject(ActivatedRoute)
      .queryParamMap.pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe((p) => {
        const t = p.get('tab');
        // Old ?tab=pob links go to the Upgrader tab, keeping ?sub=.
        if (t === 'pob') {
          const sub = p.get('sub');
          void router.navigate(['/upgrader'], { queryParams: sub ? { sub } : {}, replaceUrl: true });
          return;
        }
        // No ?tab= is Macros, the same screen the side menu marks.
        this.tab.set(t && TAB_IDS.includes(t as Tab) ? (t as Tab) : 'macros');
      });
  }
}
