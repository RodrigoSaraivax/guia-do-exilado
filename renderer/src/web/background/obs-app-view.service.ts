import { Injectable, signal } from '@angular/core';
import { bridge } from './bridge';

/** Only counts while the window changes: an idle window sends nothing. */
const FULL_FRAME_EVERY_MS = 10 * 60 * 1000;

// Streams this window's DOM to OBS via rrweb (no images); only on demand.
@Injectable({ providedIn: 'root' })
export class ObsAppViewService {
  /** True while OBS replays this window (a canvas page mirrors its drawing into the DOM only then). */
  readonly recording = signal(false);
  private stop: (() => void) | undefined;
  // Counts even if it arrives while rrweb is loading.
  private wanted = false;
  private rr: typeof import('rrweb') | null = null;
  private maskInputs = true;

  // `maskInputs`: typed text shows as dots in OBS.
  start(maskInputs: boolean): void {
    this.maskInputs = maskInputs;
    bridge.obs.onAppView((on) => {
      this.wanted = on;
      // A failed start used to vanish (async, nobody awaits it): main writes it to debug.log.
      void (on ? this.begin() : Promise.resolve().then(() => this.end())).catch((err: unknown) =>
        bridge.obs.appEvent({ base: '', event: null, error: String((err as Error)?.message ?? err).slice(0, 160) }),
      );
    });
    // Only while recording: rrweb throws when asked for a full frame while stopped.
    bridge.obs.onAppSnapshot(() => {
      if (this.stop) this.rr?.record.takeFullSnapshot(true);
    });
  }

  private async begin(): Promise<void> {
    // Asked again while recording: main lost the first frame (page reset or event dropped), so send a new one.
    if (this.stop) return this.rr?.record.takeFullSnapshot(true);
    this.rr ??= await import('rrweb');
    if (this.stop || !this.wanted) return;
    this.stop = this.rr.record({
      emit: (event) => bridge.obs.appEvent({ base: document.baseURI, event }),
      maskAllInputs: this.maskInputs,
      recordCanvas: false,
      collectFonts: false,
      checkoutEveryNms: FULL_FRAME_EVERY_MS,
      sampling: { mousemove: false, mouseInteraction: false, scroll: 80, input: 'last' },
    });
    if (!this.stop) throw new Error('rrweb record returned nothing');
    this.recording.set(true);
  }

  private end(): void {
    this.stop?.();
    this.stop = undefined;
    this.recording.set(false);
  }
}
