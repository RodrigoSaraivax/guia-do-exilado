import { Injectable, computed, inject, signal } from '@angular/core';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { LogWatcherService } from '../background/log-watcher.service';
import { CAMPAIGN_ACTS, ENDGAME_ACT } from './campaign-acts';
import { guideStyleOf } from './guide-style';
import { PersistedStateService } from './persisted-state.service';
import type { FlatStep } from '../background/models';

const MANUAL_GRACE_MS = 2000;
const SYNC_LOOKAHEAD = 8;
// Steps removed from the guide, mapped to where a saved run should resume (1.0: Una is summoned in The Grim Tangle).
const REMOVED_STEPS: Record<string, string> = { 'a1-10': 'a1-11' };

@Injectable({ providedIn: 'root' })
export class GuideEngine {
  private data = inject(DataService);
  private cfg = inject(ConfigService);
  private log = inject(LogWatcherService);
  private state = inject(PersistedStateService);

  private readonly currentId = signal<string | null>(null);
  private lastManual = 0;
  private readonly ended = signal(false);
  // Only after opening the app or switching characters.
  private allowBackward = true;
  private respawnPending = 0;
  // The game regenerates the same area on "Respawn at checkpoint" and on reload.
  private lastAreaId: string | null = null;

  readonly steps = computed<FlatStep[]>(() => {
    // Optional-tagged steps carry no style tag, so they follow the "Complete only" rule.
    const complete = guideStyleOf(this.cfg.config().guide.style) === 'complete';
    return this.data.allSteps().filter((s) => complete || !(s.tags ?? []).includes('optional'));
  });

  readonly index = computed(() => {
    const steps = this.steps();
    if (!steps.length) return -1;
    const id = this.currentId();
    if (!id) return 0;
    const i = steps.findIndex((s) => s.id === id);
    if (i >= 0) return i;
    // The current step was hidden by a filter: uses the next visible one in the original order.
    const all = this.data.allSteps();
    const pos = all.findIndex((s) => s.id === id);
    // A step that no longer exists (guide update): resume at the start of its act, not of the campaign.
    if (pos < 0) {
      const act = Number(/^a(\d+)-/.exec(id)?.[1]);
      const first = steps.findIndex((s) => s.act === act);
      return Math.max(0, first);
    }
    const visible = new Set(steps.map((s) => s.id));
    for (let k = pos + 1; k < all.length; k++) {
      if (visible.has(all[k].id)) return steps.findIndex((s) => s.id === all[k].id);
    }
    return steps.length - 1;
  });

  readonly current = computed<FlatStep | null>(() => this.steps()[this.index()] ?? null);
  readonly currentAct = computed(() => this.current()?.act ?? 1);
  readonly hasPrev = computed(() => this.index() > 0);
  readonly hasNext = computed(() => this.index() < this.steps().length - 1);
  readonly isLast = computed(() => this.index() === this.steps().length - 1);

  readonly acts = computed(() => [...new Set(this.data.allSteps().map((s) => s.act))].sort((a, b) => a - b));

  readonly finished = computed(() => this.ended() && this.isLast());

  stepsOfAct(act: number): FlatStep[] {
    return this.steps().filter((s) => s.act === act);
  }

  init(): void {
    const saved = this.state.get().guide.stepId;
    this.currentId.set((saved && REMOVED_STEPS[saved]) || saved);
    this.ended.set(!!this.state.get().guide.finished);
    this.log.area$.subscribe((ev) => this.onArea(ev.areaId, ev.initial));
    this.log.login$.subscribe(() => {
      // Went back to character selection: the next one may be at another point of the campaign.
      this.allowBackward = true;
      this.respawnPending = 0;
      this.lastAreaId = null;
    });
    this.log.death$.subscribe(() => (this.respawnPending = Date.now()));
  }

  next(manual = true): void {
    if (this.hasNext()) this.setIndex(this.index() + 1, manual);
    else if (this.current()) this.setEnded(true);
  }

  private setEnded(ended: boolean): void {
    if (this.ended() === ended && !!this.state.get().guide.finished === ended) return;
    this.ended.set(ended);
    this.state.update((s) => (s.guide.finished = ended), true);
  }

  prev(): void {
    if (!this.hasPrev()) return;
    this.setIndex(this.index() - 1, true);
  }

  goTo(id: string): void {
    const i = this.steps().findIndex((s) => s.id === id);
    if (i >= 0) this.setIndex(i, true);
  }

  goToAct(act: number): void {
    const first = this.steps().find((s) => s.act === act);
    if (first) this.goTo(first.id);
  }

  reset(): void {
    this.setIndex(0, true);
  }

  private setIndex(i: number, manual: boolean): void {
    const step = this.steps()[i];
    if (!step) return;
    if (manual) this.lastManual = Date.now();
    if (step.id !== this.current()?.id) this.setEnded(false);
    this.currentId.set(step.id);
    this.state.update((s) => (s.guide.stepId = step.id), true);
  }

  private onArea(areaId: string, initial: boolean): void {
    const prevArea = this.lastAreaId;
    this.lastAreaId = areaId;
    // Respawn after death (up to 5 min later): does not count as entering the destination.
    if (!initial && this.respawnPending && Date.now() - this.respawnPending < 5 * 60 * 1000) {
      this.respawnPending = 0;
      return;
    }
    this.respawnPending = 0;
    const backward = this.allowBackward || initial;
    // Kept through the hideout (no act) right after login: the first campaign area decides.
    if (this.data.actOf(areaId)) this.allowBackward = false;
    // Same area again (Respawn at checkpoint, reload): the player did not go anywhere.
    if (!initial && prevArea === areaId) return;
    if (!this.cfg.config().guide.autoAdvance) return;
    if (!initial && Date.now() - this.lastManual < MANUAL_GRACE_MS) return;
    const cur = this.current();
    if (!cur) return;

    // At the last step's destination or past its act (no guide yet, or endgame town): campaign over.
    const reached = this.data.actOf(areaId);
    if (this.isLast() && (cur.target === areaId || (!!reached && reached > cur.act))) {
      this.setEnded(true);
      return;
    }
    // Endgame town with the guide in its last act: the rest was done without it. In an earlier act it is likely another character.
    const steps = this.steps();
    if (reached && reached >= ENDGAME_ACT && cur.act === steps[steps.length - 1].act) {
      this.setIndex(steps.length - 1, false);
      this.setEnded(true);
      return;
    }

    if (!initial && cur.target && cur.target === areaId) {
      // Optional steps in other areas are passed over: the player went straight on with the main route.
      let k = this.index() + 1;
      while (k < steps.length - 1 && steps[k].tags?.includes('optional') && steps[k].area !== areaId) k++;
      this.setIndex(k, false);
      return;
    }

    // Backwards only on app open or after login, so a waypoint back to an earlier act does not undo progress.
    const act = this.data.actOf(areaId);
    if (act && act <= CAMPAIGN_ACTS && act !== cur.act && (act > cur.act || backward)) {
      let k = steps.findIndex((s) => s.act === act && s.area === areaId);
      if (k < 0) k = steps.findIndex((s) => s.act === act);
      if (k >= 0) this.setIndex(k, false);
      return;
    }
    // Another character in the same act: if the area is unrelated to the current step, goes to its step.
    if (act && act === cur.act && backward && !this.data.isTown(areaId) && cur.area !== areaId && cur.target !== areaId) {
      const k = this.steps().findIndex((s) => s.act === act && s.area === areaId);
      if (k >= 0) {
        this.setIndex(k, false);
        return;
      }
    }
    if (initial) return;

    // Skipped stages: look ahead for a step in this area (towns are ignored, the player returns to them all the time).
    if (this.data.isTown(areaId) || cur.area === areaId) return;
    const start = this.index();
    for (let k = start + 1; k < Math.min(steps.length, start + 1 + SYNC_LOOKAHEAD); k++) {
      if (steps[k].area === areaId) {
        this.setIndex(k, false);
        return;
      }
    }
  }
}
