import { ChangeDetectionStrategy, Component, DestroyRef, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { CastlesConquestsComponent } from './castles-conquests.component';
import { CastlesDetailComponent } from './castles-detail.component';
import { CastlesFactionsComponent } from './castles-factions.component';
import { CastlesFriendsComponent } from './castles-friends.component';
import { CastlesGuideComponent } from './castles-guide.component';
import { CastlesHeroComponent } from './castles-hero.component';
import { CastlesMapComponent } from './castles-map.component';
import { CastlesMineComponent } from './castles-mine.component';
import { CastlesRankingComponent } from './castles-ranking.component';
import { CastlesSideFactionComponent } from './castles-side-faction.component';
import { CastlesTargetComponent } from './castles-target.component';
import { CastlesService } from './castles.service';

// Castles tab (Conquerors of Wraeclast). Browser test: #/castelos?demo=1.
@Component({
  selector: 'app-castles',
  imports: [
    TPipe,
    IconComponent,
    CastlesHeroComponent,
    CastlesFactionsComponent,
    CastlesMapComponent,
    CastlesMineComponent,
    CastlesDetailComponent,
    CastlesSideFactionComponent,
    CastlesTargetComponent,
    CastlesConquestsComponent,
    CastlesRankingComponent,
    CastlesFriendsComponent,
    CastlesGuideComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './castles.component.html',
  styleUrl: './castles.component.scss',
})
export class CastlesComponent {
  protected readonly svc = inject(CastlesService);
  private injector = inject(Injector);
  private readonly guide = viewChild(CastlesGuideComponent);
  protected readonly guideOpen = signal(false);

  protected readonly view = computed(() => {
    const s = this.svc.state();
    if (!s) return 'loading';
    if (s.status === 'no-war') return 'no-war';
    if (s.castles.length) return 'data';
    return s.status === 'error' ? 'error' : 'loading';
  });

  constructor() {
    this.svc.init();
    this.svc.watch(true);
    inject(DestroyRef).onDestroy(() => {
      this.svc.watch(false);
      // A pick or search from the last visit should not move the map when the tab opens again.
      this.svc.selected.set(null);
      this.svc.query.set('');
      this.svc.focusOn.set(null);
    });
  }

  protected openGuide(): void {
    this.guideOpen.set(true);
    afterNextRender(() => this.guide()?.open(), { injector: this.injector });
  }

  protected toggleGuide(): void {
    if (this.guideOpen()) this.guideOpen.set(false);
    else this.openGuide();
  }
}
