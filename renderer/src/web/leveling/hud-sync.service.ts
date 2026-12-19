import { Injectable, Injector, effect, inject } from '@angular/core';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { GuideEngine } from './guide-engine.service';
import { I18n } from '../i18n/i18n';
import { LevelService } from './level.service';
import { LogWatcherService } from '../background/log-watcher.service';
import { TimerService } from './timer.service';
import { ToolsService } from '../tools/tools.service';
import { RewardsService } from './rewards.service';
import { guideStyleOf, showsLeague, visibleOptionals } from './guide-style';
import type { HudSnapshot } from '../background/models';

// The main window owns the state; this publishes a snapshot to the HUD and runs its commands.
@Injectable({ providedIn: 'root' })
export class HudSyncService {
  private guide = inject(GuideEngine);
  private timer = inject(TimerService);
  private tools = inject(ToolsService);
  private level = inject(LevelService);
  private data = inject(DataService);
  private cfg = inject(ConfigService);
  private i18n = inject(I18n);
  private rewards = inject(RewardsService);
  private log = inject(LogWatcherService);
  private injector = inject(Injector);

  init(): void {
    effect(() => bridge.hud.sendState(this.snapshot()), { injector: this.injector });
    bridge.hud.onRequestState(() => bridge.hud.sendState(this.snapshot()));
    bridge.hud.onCommand((cmd) => {
      if (cmd.type === 'next') this.guide.next();
      else if (cmd.type === 'prev') this.guide.prev();
      else if (cmd.type === 'pause') this.timer.togglePause();
      else if (cmd.type === 'close') this.cfg.patch('hud', { enabled: false });
    });
  }

  snapshot(): HudSnapshot {
    const step = this.guide.current();
    const reason = this.timer.pauseReason();
    const cfg = this.cfg.config();
    // Entered the area of an optional of the step (e.g. Mud Burrow): it becomes the objective until leaving it.
    const here = this.log.areaId();
    const style = guideStyleOf(cfg.guide.style);
    const shown = visibleOptionals(step, style);
    const focus = here ? shown.find((o) => typeof o !== 'string' && o.area === here) : undefined;
    const focusInfo = focus ? this.rewards.optional(focus) : null;
    const bonuses = step ? this.rewards.bonusesOf(step).filter((b) => !focus || b.area === here) : [];
    const focusItems = focusInfo ? this.rewards.withoutBonuses({ items: focusInfo.reward }, bonuses).items : [];
    // Extra line on top of the usual optionals: the step's area, or the optional side area being played (not a stale log area).
    const leagueInfo = showsLeague(style) ? this.rewards.leagueOf(focus ? here : step?.area) : undefined;
    const league = leagueInfo && { ...leagueInfo, league: true };
    const town = !!step && (step.kind === 'town' || /town/i.test(step.area ?? '')) && !focus;
    const favs = cfg.regex.saved.filter((x) => x.fav && x.variants.length).length;
    return {
      actLabel: step ? this.i18n.actLabel(step.act) : '',
      areaName: focus && here ? this.data.areaName(here) : step ? this.data.areaName(step.area) : this.i18n.t('hud.waiting'),
      stepTitle: focusInfo ? focusInfo.text : step ? this.data.localize(step.title) : '',
      stepKind: focus ? 'optional' : (step?.kind ?? 'quest'),
      stepNotes: focus ? [] : (step?.notes ?? []),
      optionals: [...(league ? [league] : []), ...(focus ? [] : shown.map((o) => this.rewards.optionalOf(step!, o)))],
      rewards: focusInfo ? (focusItems.length ? [{ items: focusItems }] : []) : step ? this.rewards.forStep(step) : [],
      bonuses: bonuses.map((b) => ({ title: b.title, where: this.rewards.bonusPlace(b, this.data.areaName(focus && here ? here : step?.area)), items: this.rewards.questItems(b) })),
      destination: !focus && step?.target ? this.data.areaName(step.target) : '',
      optionalFocus: !!focus,
      vendorTip: town && favs ? { count: favs, key: cfg.hotkeys.regexMenu || '' } : undefined,
      progress: this.i18n.t('campaign.step', { n: this.guide.index() + 1, total: this.guide.steps().length }),
      hasPrev: this.guide.hasPrev(),
      // On the last step the arrow finishes the campaign, so it stays on until then.
      hasNext: !!step && (this.guide.hasNext() || !this.guide.finished()),
      timer: {
        enabled: cfg.timer.enabled && cfg.hud.showTimers,
        total: this.timer.totalLabel(),
        act: this.timer.actLabel(),
        state: this.timer.status(),
        reason: reason ? this.i18n.t('timer.reason.' + reason) : '',
      },
      level: {
        char: this.level.charLevel(),
        area: this.level.areaLevel(),
        diff: this.level.diffLabel(),
        state: this.level.state(),
        recommended: this.level.recommended(),
      },
      alarms: this.tools.hudAlarms(),
      opacity: cfg.hud.opacity,
      layout: cfg.hud.layout === 'bar' ? 'bar' : 'panel',
    };
  }
}
