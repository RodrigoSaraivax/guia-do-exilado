import { ChangeDetectionStrategy, Component, computed, effect, inject, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { ConfigService } from '../background/config.service';
import { TPipe } from '../i18n/i18n';
import { MapsComponent } from '../map-check/maps.component';
import { IconComponent } from '../ui/icon.component';
import { SlideIndicatorDirective } from '../ui/slide-indicator.directive';
import { ModRegexComponent } from './mod-regex.component';
import { ModRegexStore, RegexCategory } from './mod-regex.store';
import { RegexLibraryComponent } from './regex-library.component';
import { RegexVendorCreateComponent } from './regex-vendor-create.component';
import { RegexState, RegexView } from './regex.state';

interface CategoryTab {
  id: RegexCategory;
  icon: string;
  label: string;
}

const CATEGORIES: readonly CategoryTab[] = [
  { id: 'vendor', icon: 'swords', label: 'regex.cat.vendor' },
  { id: 'maps', icon: 'map', label: 'regex.cat.maps' },
  { id: 'tablet', icon: 'layers', label: 'regex.cat.tablet' },
  { id: 'relic', icon: 'gem', label: 'regex.cat.relic' },
  { id: 'base', icon: 'shield', label: 'regex.cat.base' },
];

// Only copies to the clipboard: the player pastes in game, no key is sent to the game.
@Component({
  selector: 'app-regex',
  imports: [TPipe, IconComponent, SlideIndicatorDirective, MapsComponent, ModRegexComponent, RegexVendorCreateComponent, RegexLibraryComponent],
  providers: [RegexState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './regex.component.html',
  styleUrls: ['./regex-common.scss', './regex.component.scss'],
})
export class RegexComponent {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly cfg = inject(ConfigService);
  protected readonly category = inject(ModRegexStore).category;
  protected readonly state = inject(RegexState);

  protected readonly categoryList = CATEGORIES;
  protected readonly savedCount = computed(() => this.cfg.config().regex.saved.length);
  // Maps has no Create/saved-searches switch, so the library only shows on the other categories.
  protected readonly showLib = computed(() => this.state.view() === 'lib' && this.category() !== 'maps');

  // In the saved-searches view a category tab opens Create of that category.
  protected openCategory(id: RegexCategory): void {
    this.category.set(id);
    this.state.view.set('create');
  }

  protected setView(v: RegexView): void {
    this.state.view.set(v);
  }

  constructor() {
    // #/regex?type=vendor|maps|tablet|relic|base&view=create|lib; the old ?tab=saved|library|vendor still works.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((q) => {
      const type = CATEGORIES.find((c) => c.id === q.get('type'))?.id;
      const view = q.get('view');
      const tab = q.get('tab');
      if (type) this.category.set(type);
      if (view === 'lib' || view === 'create') this.state.view.set(view);
      else if (tab === 'saved' || tab === 'library') this.state.view.set('lib');
      else if (tab === 'vendor') this.state.view.set('create');
      if (tab && !type) this.category.set('vendor');
      if (tab === 'library') this.state.libFilter.set('vendor');
    });

    // Keeps the address in step, so going back to Regex reopens the same place.
    effect(() => {
      const queryParams = { type: this.category(), view: this.state.view() };
      untracked(() => {
        const cur = this.route.snapshot.queryParamMap;
        if (cur.get('type') === queryParams.type && cur.get('view') === queryParams.view && !cur.has('tab')) return;
        if (!this.router.url.startsWith('/regex')) return;
        void this.router.navigate([], { relativeTo: this.route, queryParams, replaceUrl: true });
      });
    });
  }
}
