import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withHashLocation, withViewTransitions } from '@angular/router';
import { routes } from './app.routes';
import { ConfigService } from './background/config.service';
import { DataService } from './background/data.service';
import { GuideEngine } from './leveling/guide-engine.service';
import { LogWatcherService } from './background/log-watcher.service';
import { ObsAppViewService } from './background/obs-app-view.service';
import { PersistedStateService } from './leveling/persisted-state.service';
import { TimerService } from './leveling/timer.service';
import { UpdateService } from './background/update.service';
import { MotionService } from './ui/motion.service';

// Overlay windows only display data and must skip the full start: it would run twice, and in OBS it breaks the page.
const isHudWindow = () => /^#\/(hud|item|compare|macros|price|widget|regex-quick|layouts|gems|tree|stash-prices|runes|follow|notice|live-card|castles-card)\b/.test(location.hash);

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withHashLocation(),
      withViewTransitions({
        skipInitialTransition: true,
        // Main window only, and never with animations off.
        onViewTransitionCreated: ({ transition }) => {
          const off = inject(MotionService).level() === 'off';
          if (!off && document.documentElement.classList.contains('app-main')) return;
          // Skipping rejects these promises; nothing waits on them.
          transition.ready.catch(() => undefined);
          transition.finished.catch(() => undefined);
          transition.skipTransition();
        },
      }),
    ),
    provideAppInitializer(async () => {
      const data = inject(DataService);
      const config = inject(ConfigService);
      const state = inject(PersistedStateService);
      const guide = inject(GuideEngine);
      const timer = inject(TimerService);
      const log = inject(LogWatcherService);
      const updates = inject(UpdateService);
      const obsView = inject(ObsAppViewService);
      await Promise.all([data.load(), config.load()]);
      // Only the app has sensitive fields (Settings), so only it hides what is typed in OBS.
      obsView.start(!isHudWindow());
      if (isHudWindow()) return;
      await state.load();
      guide.init();
      timer.init();
      log.start();
      updates.start();
    }),
  ],
};
