import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal } from '@angular/core';
import { Router } from '@angular/router';
import { ConfigService } from '../background/config.service';
import { LogWatcherService } from '../background/log-watcher.service';
import { I18n, TPipe } from '../i18n/i18n';
import { GuideTextComponent, RewardLineComponent } from '../ui/guide-text.component';
import { IconComponent } from '../ui/icon.component';
import { EmbersComponent } from '../ui/embers.component';
import { SceneComponent } from '../ui/scene.component';
import { ENDGAME_ACT } from './campaign-acts';
import { CampaignState } from './campaign.state';
import { GuideEngine } from './guide-engine.service';
import { guideStyleOf, showsLeague, visibleOptionals } from './guide-style';
import { RewardsService } from './rewards.service';
import { TimerService } from './timer.service';
import { normalizeAreaId } from './zone-layouts';
import { ZoneLayoutsDialogComponent } from './zone-layouts-dialog.component';
import { ZoneLayoutsIndexService } from './zone-layouts-index.service';

@Component({
  selector: 'app-campaign-detail',
  host: { style: 'display: contents' },
  imports: [TPipe, IconComponent, GuideTextComponent, RewardLineComponent, SceneComponent, ZoneLayoutsDialogComponent, EmbersComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './campaign-detail.component.html',
  styleUrl: './campaign-detail.component.scss',
})
export class CampaignDetailComponent {
  protected guide = inject(GuideEngine);
  protected log = inject(LogWatcherService);
  protected cfg = inject(ConfigService);
  protected i18n = inject(I18n);
  protected rewards = inject(RewardsService);
  private router = inject(Router);
  private timer = inject(TimerService);
  private layouts = inject(ZoneLayoutsIndexService);
  protected readonly state = inject(CampaignState);

  protected readonly step = this.guide.current;

  private readonly guideStyle = computed(() => guideStyleOf(this.cfg.config().guide.style));
  protected readonly optionals = computed(() => visibleOptionals(this.step(), this.guideStyle()));
  protected readonly leagueLines = computed(() => {
    const s = this.step();
    return s && showsLeague(this.guideStyle()) ? this.rewards.leagueLinesOf(s, this.optionals()) : [];
  });

  protected readonly hasLayouts = computed(() => !!this.layouts.of(normalizeAreaId(this.step()?.area)));
  // Resets only when the step moves to another area: the step is rebuilt on every config save.
  protected readonly layoutsArea = linkedSignal<string | undefined, string | null>({
    source: () => this.step()?.area,
    computation: (area, prev) => (prev && prev.source === area ? prev.value : null),
  });

  constructor() {
    this.layouts.load();
  }

  protected artUrl(act?: number): string | null {
    if (!act) return null;
    const file = act >= ENDGAME_ACT ? 'art/endgame.webp' : `art/act-${act}.webp`;
    return this.state.artMissing().has(file) ? null : file;
  }

  protected artFailed(url: string): void {
    this.state.artMissing.update((s) => new Set(s).add(url));
  }

  protected readonly favCount = computed(() => this.cfg.config().regex.saved.filter((x) => x.fav && x.variants.length).length);

  protected openRegex(): void {
    void this.router.navigateByUrl('/regex?tab=saved');
  }

  private readonly timerStopped = computed(() => this.timer.status() === 'idle' || this.timer.status() === 'finished');
  protected readonly timerIcon = computed(() => (this.timerStopped() || this.timer.manualPause() ? 'play' : 'pause'));
  protected readonly timerTitle = computed(() => 'timer.' + (this.timerStopped() ? 'start' : this.timer.manualPause() ? 'resume' : 'pause'));

  protected toggleTimer(): void {
    if (this.timerStopped()) this.timer.start();
    else this.timer.togglePause();
  }

  protected resetGuide(): void {
    if (!confirm(this.i18n.t('campaign.resetConfirm'))) return;
    this.guide.reset();
    // Starting the guide over is a new run, so the timer goes back to zero too.
    this.timer.reset();
    this.state.showCurrentAct();
  }
}
