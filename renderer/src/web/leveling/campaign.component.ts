import { ChangeDetectionStrategy, Component, effect, inject } from '@angular/core';
import { LogWatcherService } from '../background/log-watcher.service';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { SlideIndicatorDirective } from '../ui/slide-indicator.directive';
import { CampaignDetailComponent } from './campaign-detail.component';
import { CampaignPerfComponent } from './campaign-perf.component';
import { CampaignRewardsComponent } from './campaign-rewards.component';
import { CampaignRouteComponent } from './campaign-route.component';
import { CampaignStripComponent } from './campaign-strip.component';
import { CampaignState, View } from './campaign.state';
import { GuideEngine } from './guide-engine.service';
import { LevelService } from './level.service';

@Component({
  selector: 'app-campaign',
  imports: [TPipe, IconComponent, CampaignRewardsComponent, CampaignRouteComponent, CampaignDetailComponent, CampaignStripComponent, CampaignPerfComponent, SlideIndicatorDirective],
  providers: [CampaignState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './campaign.component.html',
  styleUrls: ['./campaign-shared.scss', './campaign.component.scss'],
})
export class CampaignComponent {
  protected guide = inject(GuideEngine);
  protected level = inject(LevelService);
  protected log = inject(LogWatcherService);
  protected readonly state = inject(CampaignState);

  protected readonly views: View[] = ['progress', 'rewards', 'perf'];
  protected readonly viewIcon: Record<string, string> = { progress: 'route', rewards: 'gift', perf: 'timer' };

  constructor() {
    effect(() => this.state.viewAct.set(this.guide.currentAct()));
  }

  protected goToStep(id: string): void {
    this.guide.goTo(id);
    this.state.showCurrentAct();
    this.state.view.set('progress');
  }
}
