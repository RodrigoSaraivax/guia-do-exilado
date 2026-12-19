import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { PobService } from '../background/pob.service';
import { HudSyncService } from '../leveling/hud-sync.service';
import { FollowService } from '../builds/follow/follow.service';
import { I18n, TPipe } from '../i18n/i18n';
import { LevelService } from '../leveling/level.service';
import { LogWatcherService } from '../background/log-watcher.service';
import { TimerService } from '../leveling/timer.service';
import { MapTrackerService } from '../map-check/map-tracker.service';
import { LootfilterNoticeService } from '../lootfilter/lootfilter-notice.service';
import { ToolsService } from '../tools/tools.service';
import { UpdateService } from '../background/update.service';
import { WidgetSyncService } from '../tools/widget-sync.service';
import { IconComponent } from '../ui/icon.component';
import { EmblemComponent } from '../ui/emblem.component';
import { ChannelBadgeComponent } from '../ui/channel-badge.component';
import { PartnerBadgeComponent } from '../ui/partner-badge.component';
import { IntroComponent } from '../ui/intro.component';
import { CraftDataService } from '../craft/craft-data.service';
import { CastlesService } from '../castles/castles.service';
import { MotionService } from '../ui/motion.service';
import { SlideIndicatorDirective } from '../ui/slide-indicator.directive';
import { CASTLES, NAV_GROUPS, NavLink, findNav, linkKey } from './nav-groups';

// Same limits as appZoom() in main/src/windowing/zoom.cjs.
const MIN_SCALE = 0.8;
const MAX_SCALE = 1.6;
const CAPTION_BUTTONS_PX = 138;
// Screens outside the menu still name themselves in the bar on top.
const LONE_PAGES: Readonly<Record<string, string>> = { '/configuracoes': 'nav.settings' };

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TPipe, IconComponent, EmblemComponent, ChannelBadgeComponent, PartnerBadgeComponent, IntroComponent, SlideIndicatorDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.scss',
  host: { '[style.--caption-w.px]': 'captionWidth()' },
})
export class ShellComponent {
  protected log = inject(LogWatcherService);
  protected timer = inject(TimerService);
  protected level = inject(LevelService);
  protected updates = inject(UpdateService);
  protected i18n = inject(I18n);
  private router = inject(Router);

  protected readonly problem = computed(() => {
    const e = this.log.env();
    if (e.gameElevated) return 'alert.admin';
    if (e.hotkeyConflicts?.length) return 'alert.hotkeys';
    if (e.gameMissing) return 'alert.nogame';
    return '';
  });

  protected openProblem(): void {
    void this.router.navigateByUrl('/ajuda?tab=inicio');
  }
  // Injected here so alarms keep counting and ringing without opening the tab.
  private readonly tools = inject(ToolsService);
  private readonly widgetSync = inject(WidgetSyncService);
  // Records map runs even without opening the tab.
  private readonly mapTracker = inject(MapTrackerService);
  protected readonly lootfilterNotice = inject(LootfilterNoticeService);
  // The Castles entry shows only while the league has a castle war.
  protected readonly castles = inject(CastlesService);

  // The three window buttons are 138 window pixels; the page zoom (interface scale) shrinks that in CSS pixels.
  private readonly cfgSvc = inject(ConfigService);
  protected readonly captionWidth = computed(() => CAPTION_BUTTONS_PX / Math.max(MIN_SCALE, Math.min(MAX_SCALE, Number(this.cfgSvc.config().ui.appScale) || 1)));

  protected readonly castlesAttacked = computed(() => this.castles.mine().filter((c) => c.underAttack).length);

  protected readonly groups = NAV_GROUPS;
  protected readonly CASTLES = CASTLES;
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );
  private readonly path = computed(() => {
    const tree = this.router.parseUrl(this.url());
    const segments = tree.root.children['primary']?.segments ?? [];
    return { path: '/' + segments.map((s) => s.path).join('/'), tab: tree.queryParamMap.get('tab') };
  });
  protected readonly current = computed(() => findNav(this.path().path, this.path().tab));
  protected readonly crumb = computed(() => {
    const cur = this.current();
    if (cur) return { group: cur.group.label, page: cur.link.label };
    const lone = LONE_PAGES[this.path().path];
    return lone ? { group: 'nav.group.app', page: lone } : null;
  });
  protected readonly linkKey = linkKey;
  // The menu is icons only and opens over the screen on hover, unless the player pins it open.
  protected readonly mini = computed(() => false);
  private readonly pinned = computed(() => !!this.cfgSvc.config().ui.sidePinned);
  protected readonly autoMini = computed(() => !this.pinned());
  protected readonly footLabel = computed(() => (this.autoMini() ? 'nav.pin' : 'nav.collapse'));

  constructor() {
    // First run: the Help start page opens with the welcome.
    const cfg = inject(ConfigService);
    const welcome = effect(() => {
      if (!cfg.loaded()) return;
      if (!cfg.config().ui.welcomed) void this.router.navigateByUrl('/ajuda?tab=inicio');
      welcome.destroy();
    });
    inject(MotionService).start();
    inject(HudSyncService).init();
    inject(FollowService).init();
    this.lootfilterNotice.init();
    this.castles.init();
    const pob = inject(PobService);
    const unsub = bridge.pobTrader.onOpenFromItem((payload) => {
      if (!payload?.raw) return;
      pob.requestTradeUpgradeFromItem(payload.raw, payload.at);
      void this.router.navigateByUrl('/upgrader?sub=upgrade');
    });
    const craft = inject(CraftDataService);
    const unsubCraft = bridge.item.onOpenInSimulator((payload) => {
      if (!payload?.raw) return;
      craft.pendingImport.set(payload.raw);
      void this.router.navigateByUrl('/ferramentas?tab=craft');
    });
    inject(DestroyRef).onDestroy(() => {
      unsub();
      unsubCraft();
    });
  }

  protected toggleSide(): void {
    this.cfgSvc.patch('ui', { sidePinned: this.autoMini(), sideMini: false });
  }

  protected isActive(link: NavLink): boolean {
    const cur = this.current()?.link;
    return !!cur && linkKey(cur) === linkKey(link);
  }

  protected openRelease(url?: string): void {
    if (url) void bridge.files.openExternal(url);
  }

  protected timerReason(): string {
    const r = this.timer.pauseReason();
    return r ? this.i18n.t('timer.reason.' + r) : '';
  }
}
