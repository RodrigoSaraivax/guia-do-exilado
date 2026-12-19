import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, afterNextRender, effect, inject, viewChild } from '@angular/core';
import { MotionService } from './motion.service';

interface Ember {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  alpha: number;
  phase: number;
}

// One ember per ~14k px²: a light sprinkle whatever the panel size.
const AREA_PER_EMBER = 14000;
const MAX_EMBERS = 48;
// 30 fps is plenty for slow drifting embers and halves the work on 60/144 Hz screens.
const FRAME_MS = 1000 / 30;

/** Embers drifting up over the campaign art. Runs only while MotionService allows endless animations. */
@Component({
  selector: 'app-embers',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `<canvas #cv></canvas>`,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      pointer-events: none;
    }
    canvas {
      width: 100%;
      height: 100%;
      display: block;
    }
  `,
})
export class EmbersComponent {
  private readonly motion = inject(MotionService);
  private readonly zone = inject(NgZone);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('cv');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private embers: Ember[] = [];
  private raf = 0;
  private ready = false;

  constructor() {
    const resize = new ResizeObserver(() => this.fit());
    afterNextRender(() => {
      resize.observe(this.host);
      this.fit();
      this.ready = true;
      if (this.motion.loops()) this.run();
    });
    effect(() => {
      const on = this.motion.loops();
      if (!this.ready) return;
      if (on) this.run();
      else this.stop(true);
    });
    inject(DestroyRef).onDestroy(() => {
      resize.disconnect();
      this.stop(false);
    });
  }

  private fit(): void {
    const cv = this.canvas().nativeElement;
    const { width, height } = this.host.getBoundingClientRect();
    if (!width || !height) return;
    cv.width = Math.round(width);
    cv.height = Math.round(height);
    const count = Math.min(MAX_EMBERS, Math.round((width * height) / AREA_PER_EMBER));
    this.embers = Array.from({ length: count }, () => this.spawn(Math.random() * cv.height));
  }

  private spawn(y?: number): Ember {
    const cv = this.canvas().nativeElement;
    return {
      x: Math.random() * cv.width,
      y: y ?? cv.height + 10,
      r: Math.random() * 1.8 + 0.6,
      vy: Math.random() * 0.45 + 0.15,
      vx: (Math.random() - 0.5) * 0.25,
      alpha: Math.random() * 0.6 + 0.25,
      phase: Math.random() * Math.PI * 2,
    };
  }

  private run(): void {
    if (this.raf) return;
    // Outside Angular: a frame loop must not run change detection.
    this.zone.runOutsideAngular(() => {
      let last = 0;
      const tick = (now: number) => {
        if (now - last >= FRAME_MS) {
          last = now;
          this.draw();
        }
        this.raf = requestAnimationFrame(tick);
      };
      this.raf = requestAnimationFrame(tick);
    });
  }

  private stop(clear: boolean): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (!clear) return;
    const cv = this.canvas().nativeElement;
    cv.getContext('2d')?.clearRect(0, 0, cv.width, cv.height);
  }

  private draw(): void {
    const cv = this.canvas().nativeElement;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.shadowColor = '#ff9b4a';
    ctx.shadowBlur = 8;
    for (const e of this.embers) {
      e.y -= e.vy;
      e.phase += 0.02;
      e.x += e.vx + Math.sin(e.phase) * 0.2;
      if (e.y < -10) Object.assign(e, this.spawn());
      const fade = Math.min(1, (e.y / cv.height) * 1.6);
      ctx.beginPath();
      ctx.fillStyle = `rgba(255, ${140 + Math.floor(e.r * 30)}, 70, ${e.alpha * fade})`;
      ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
