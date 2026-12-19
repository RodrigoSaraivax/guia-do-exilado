import { DOCUMENT, Injectable, computed, effect, inject, signal } from '@angular/core';
import type { MotionLevel } from '../../../../ipc/models';
import { ConfigService } from '../background/config.service';

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

// Endless animations run only with "full", focused and visible: the app usually sits behind the game.
@Injectable({ providedIn: 'root' })
export class MotionService {
  private readonly doc = inject(DOCUMENT);
  private readonly cfg = inject(ConfigService);
  private readonly win = this.doc.defaultView;

  private readonly started = signal(false);
  private readonly focused = signal(this.doc.hasFocus());
  private readonly visible = signal(!this.doc.hidden);
  private readonly osReduced = signal(!!this.win?.matchMedia(REDUCED_QUERY).matches);

  /** The Windows "animation effects" switch turned off counts as "off". */
  readonly level = computed<MotionLevel>(() => (this.osReduced() ? 'off' : (this.cfg.config().ui.motion ?? 'full')));
  /** Endless animations may run now. */
  readonly loops = computed(() => this.started() && this.level() === 'full' && this.focused() && this.visible());

  constructor() {
    effect(() => {
      if (!this.started()) return;
      const root = this.doc.documentElement;
      const level = this.level();
      root.classList.toggle('motion-lite', level === 'lite');
      root.classList.toggle('motion-off', level === 'off');
      root.classList.toggle('motion-paused', !this.loops());
    });
  }

  /** Main window only: overlays above the game never call it. */
  start(): void {
    if (this.started() || !this.win) return;
    const win = this.win;
    win.addEventListener('focus', () => this.focused.set(true));
    win.addEventListener('blur', () => this.focused.set(false));
    this.doc.addEventListener('visibilitychange', () => this.visible.set(!this.doc.hidden));
    win.matchMedia(REDUCED_QUERY).addEventListener('change', (e) => this.osReduced.set(e.matches));
    this.doc.documentElement.classList.add('app-main');
    this.started.set(true);
  }
}
