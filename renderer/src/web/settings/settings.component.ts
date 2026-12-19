import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, effect, inject, signal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { SlideIndicatorDirective } from '../ui/slide-indicator.directive';
import { CampaignSettingsComponent } from '../leveling/campaign-settings.component';
import { MapsSettingsComponent } from '../map-check/maps-settings.component';
import { RegexSettingsComponent } from '../stash-search/regex-settings.component';
import { COMMUNITY_SECTION, SECTIONS, SUPPORT_SECTION, SettingsState, sectionAlias } from './settings.state';
import { SettingsGameComponent } from './settings-game.component';
import { SettingsHotkeysComponent } from './settings-hotkeys.component';
import { SettingsOverlaysComponent } from './settings-overlays.component';
import { SettingsPriceComponent } from './settings-price.component';
import { SettingsObsComponent } from './settings-obs.component';
import { SettingsVersionComponent } from './settings-version.component';
import { SettingsAboutComponent } from './settings-about.component';
import { SettingsSupportComponent } from './settings-support.component';
import { SettingsCommunityComponent } from './settings-community.component';
import { applySettingsFilter } from './settings-search';

@Component({
  selector: 'app-settings',
  imports: [
    NgTemplateOutlet,
    TPipe,
    IconComponent,
    SlideIndicatorDirective,
    CampaignSettingsComponent,
    RegexSettingsComponent,
    MapsSettingsComponent,
    SettingsGameComponent,
    SettingsHotkeysComponent,
    SettingsOverlaysComponent,
    SettingsPriceComponent,
    SettingsObsComponent,
    SettingsVersionComponent,
    SettingsAboutComponent,
    SettingsSupportComponent,
    SettingsCommunityComponent,
  ],
  providers: [SettingsState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.scss',
  host: { '(document:keydown.control.f)': 'focusSearch($event)' },
})
export class SettingsComponent {
  protected readonly state = inject(SettingsState);
  protected readonly sections = SECTIONS;
  protected readonly support = SUPPORT_SECTION;
  protected readonly community = COMMUNITY_SECTION;
  // -1 while not searching.
  protected readonly found = signal(-1);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);
  private body = viewChild.required<ElementRef<HTMLElement>>('body');
  private searchInput = viewChild.required<ElementRef<HTMLInputElement>>('searchInput');
  private frame = 0;

  constructor() {
    // Also when the page changes under it (sections drawing, lists loading).
    effect(() => {
      this.state.query();
      this.scheduleFilter();
    });
    afterNextRender(() => {
      const watch = new MutationObserver(() => this.scheduleFilter());
      watch.observe(this.body().nativeElement, { childList: true, subtree: true, characterData: true });
      this.destroyRef.onDestroy(() => {
        watch.disconnect();
        cancelAnimationFrame(this.frame);
      });
    });

    // Links like ?s=hotkeys open their section even with Settings already open.
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed()).subscribe(() => {
      const s = sectionAlias(/[?&]s=([a-z]+)/.exec(location.hash)?.[1]);
      if (s && (s === COMMUNITY_SECTION.id || SECTIONS.some((x) => x.id === s))) this.state.section.set(s);
    });
  }

  protected focusSearch(ev: Event): void {
    ev.preventDefault();
    this.searchInput().nativeElement.focus();
    this.searchInput().nativeElement.select();
  }

  private scheduleFilter(): void {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      // Back to unknown, so an old "nothing found" never flashes on the next search.
      if (!this.state.searching()) this.found.set(-1);
      else this.found.set(applySettingsFilter(this.body().nativeElement, this.state.query()));
    });
  }
}
