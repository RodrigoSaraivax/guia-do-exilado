import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DataService } from '../background/data.service';
import { LogWatcherService } from '../background/log-watcher.service';
import type { FlatStep } from '../background/models';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { SlideIndicatorDirective } from '../ui/slide-indicator.directive';
import { CampaignState } from './campaign.state';
import { GuideEngine } from './guide-engine.service';
import { RewardsService } from './rewards.service';

@Component({
  selector: 'app-campaign-route',
  host: { style: 'display: contents' },
  imports: [TPipe, IconComponent, SlideIndicatorDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './campaign-route.component.html',
  styleUrl: './campaign-route.component.scss',
})
export class CampaignRouteComponent {
  protected guide = inject(GuideEngine);
  protected data = inject(DataService);
  protected log = inject(LogWatcherService);
  protected i18n = inject(I18n);
  protected rewards = inject(RewardsService);
  protected readonly state = inject(CampaignState);

  protected readonly viewSteps = computed(() => this.guide.stepsOfAct(this.state.viewAct()));
  protected readonly acts = this.guide.acts;

  protected localize(text: string): string {
    return this.data.localize(text);
  }

  protected routeIcon(s: FlatStep): string {
    switch (s.kind) {
      case 'boss':
        return 'sword';
      case 'optional':
        return 'skull';
      case 'town':
        return 'bag';
      case 'travel':
        return 'compass';
      default:
        return this.state.isTown(s) ? 'bag' : 'chat';
    }
  }

  protected stepState(s: FlatStep): 'done' | 'current' | 'todo' {
    const idx = this.guide.steps().findIndex((x) => x.id === s.id);
    return idx < this.state.stepsDone() ? 'done' : idx === this.guide.index() ? 'current' : 'todo';
  }

  protected inArea(s: FlatStep): boolean {
    return this.log.areaId() === s.area;
  }

  protected stepAct(delta: number): void {
    const list = this.acts();
    const i = list.indexOf(this.state.viewAct());
    const next = list[i + delta];
    if (next) this.state.viewAct.set(next);
  }
}
