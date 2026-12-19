import { Injectable, computed, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { bridge, type FollowCardState, type FollowNotice, type FollowReply } from '../../background/bridge';
import { ConfigService } from '../../background/config.service';
import { DataService } from '../../background/data.service';
import { PobService } from '../../background/pob.service';
import { LogWatcherService } from '../../background/log-watcher.service';
import type { FollowBuild } from '../../background/models';
import { actStarts, areaAct, currentStageIndex, diffStages, enteredStage, nextStageStart, noticeGroups, previousStage, stageStart, type StageProgress } from './follow-stage';

// The followed build lives in the main window (the level only reaches it); the Alt+B card and the notice get what it publishes.
// It is also the Upgrader build: this service keeps Upgrader › Minhas builds pointing at it (none when it has no PoB).
// Time to switch back to the game: the notice only shows with PoE2 in front.
const TEST_DELAY_MS = 5000;
// Furthest act each character entered (act stages and the endgame stage follow it across restarts).
const ACTS_KEY = 'gde.followActs';
const MAX_SAVED_CHARACTERS = 20;

function readActs(): Record<string, number> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(ACTS_KEY) || '{}');
    if (!v || typeof v !== 'object') return {};
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter((e): e is [string, number] => Number.isInteger(e[1])));
  } catch {
    return {};
  }
}

@Injectable({ providedIn: 'root' })
export class FollowService {
  private cfg = inject(ConfigService);
  private data = inject(DataService);
  private log = inject(LogWatcherService);
  private pob = inject(PobService);
  private started = false;
  // Level before the latest level-up, to tell when a stage starts.
  private lastLevel: number | null = null;
  private lastCharacter = '';
  private syncedMtime = 0;
  private syncing: Promise<void> = Promise.resolve();
  // The followed build could not be read: the Upgrader keeps its build until one is followed.
  private keepUpgrader = false;

  readonly build = signal<FollowBuild | null>(null);
  readonly loaded = signal(false);
  // Followed build with no PoB (Maxroll, most of Mobalytics): the Upgrader has no build and says why.
  readonly withoutPob = computed(() => !!this.build() && !this.build()?.pob);

  readonly acts = computed(() => actStarts(this.data.areas()));
  readonly level = computed(() => this.log.level());
  private readonly reachedActs = signal<Record<string, number>>(readActs());
  readonly act = computed(() => this.reachedActs()[this.log.character()] ?? null);
  readonly progress = computed<StageProgress>(() => ({ level: this.level(), act: this.act() }));
  readonly current = computed(() => {
    const b = this.build();
    return b ? currentStageIndex(b.stages, this.progress(), this.acts()) : -1;
  });
  // Stage on screen in Minha build, Alt+B and Alt+T alike: a pick (tab or Q/E) holds until the level moves to another stage.
  readonly viewed = linkedSignal({
    source: () => `${this.build()?.id}:${this.build()?.importedAt}:${this.current()}`,
    computation: () => this.current(),
  });
  readonly starts = computed(() => (this.build()?.stages ?? []).map((s) => stageStart(s, this.acts())));
  readonly nextLevel = computed(() => {
    const b = this.build();
    return b ? nextStageStart(b.stages, this.level(), this.acts()) : null;
  });

  constructor() {
    effect(() => {
      if (this.loaded()) bridge.follow.publish(this.cardState());
    });
    effect(() => {
      const b = this.build();
      if (!this.loaded() || !bridge.isElectron) return;
      if (b) this.keepUpgrader = false;
      if (!b && this.keepUpgrader) return;
      this.syncing = this.syncing.then(() => untracked(() => this.syncUpgrader(b))).catch(() => undefined);
    });
    // The saved or first logged level (not a level-up) is the starting point.
    effect(() => {
      const lv = this.level();
      if (this.lastLevel == null && lv != null) {
        this.lastLevel = lv;
        this.lastCharacter = untracked(() => this.log.character());
      }
    });
  }

  // The Alt+B card never shows skipped stages: it gets the build without them (Q/E, "next stage" and the diffs follow).
  private cardState(): FollowCardState {
    const b = this.build();
    const level = this.level();
    if (!b) return { build: null, current: -1, level, starts: [] };
    const all = this.starts();
    const kept = b.stages.map((s, i) => ({ s, i })).filter(({ s }) => !s.skipped);
    const viewed = kept.findIndex(({ i }) => i === this.viewed());
    const here = kept.findIndex(({ i }) => i === this.current());
    return {
      build: { ...b, stages: kept.map(({ s }) => s) },
      current: viewed >= 0 ? viewed : here,
      level,
      starts: kept.map(({ i }) => all[i] ?? null),
      here,
    };
  }

  // Once, from the shell: loads the followed build and watches level-ups for the stage notice.
  init(): void {
    if (this.started) return;
    this.started = true;
    void this.reload();
    bridge.follow.onChanged((b) => {
      const kept = this.keepUpgrader;
      this.keepUpgrader = false;
      this.build.set(b);
      if (!b && kept) this.syncing = this.syncing.then(() => this.syncUpgrader(null)).catch(() => undefined);
    });
    this.log.levelUp$.subscribe((ev) => this.onLevelUp(ev.level, ev.character));
    this.log.area$.subscribe((ev) => this.onArea(ev.areaId, !ev.initial));
    // Q/E on the card count only the stages not skipped.
    bridge.follow.onViewed((index) => {
      const kept = (this.build()?.stages ?? []).map((s, i) => ({ s, i })).filter(({ s }) => !s.skipped);
      const hit = kept[index];
      if (hit) this.viewed.set(hit.i);
    });
  }

  async reload(): Promise<void> {
    const r = await bridge.follow.active().catch(() => ({ ok: false as const, data: null }));
    let build = r.ok ? r.data : null;
    this.keepUpgrader = !r.ok;
    // Before builds were one: the Upgrader build chosen then becomes the followed one, so nothing disappears.
    const upgrader = this.cfg.config().pob.activeProfileId;
    if (r.ok && !build && upgrader && bridge.isElectron && this.pob.profiles().some((p) => p.id === upgrader && p.xmlPath)) {
      const m = await bridge.follow.fromProfile(upgrader);
      if (m.ok) build = m.data;
    }
    this.build.set(build);
    this.loaded.set(true);
  }

  // Upgrader = followed build: its PoB listed in Minhas builds and active, or no Upgrader build.
  private async syncUpgrader(b: FollowBuild | null): Promise<void> {
    const link = b?.pob ?? null;
    if (b && link) {
      this.pob.addLinkedProfile({ id: link.profileId, name: b.name, xmlPath: link.xmlPath, sourceUrl: b.source.url, className: b.className, ascendClassName: b.ascendancy });
    }
    const id = link?.profileId ?? '';
    // Same Upgrader build with a newer PoB file (imported again, edited in PoB2): the Upgrader reads it again.
    const reload = !!link && this.pob.followedProfile()?.id === id && !this.pob.characterProfile() && this.syncedMtime !== link.mtimeMs;
    this.syncedMtime = link?.mtimeMs ?? 0;
    if (reload) await this.pob.loadActiveProfile();
    else await this.pob.setActive(id);
  }

  // Upgrader › Minhas builds: picking a build follows it.
  async followProfile(profileId: string): Promise<FollowReply<FollowBuild>> {
    const r = await bridge.follow.fromProfile(profileId);
    if (r.ok) this.build.set(r.data);
    return r;
  }

  // Deleting the followed build's PoB in Minhas builds also stops following it.
  async removeProfile(profileId: string): Promise<void> {
    const followed = this.build()?.pob?.profileId === profileId;
    await this.pob.deleteProfile(profileId);
    if (followed) await this.stop();
  }

  async importBuild(input: string): Promise<FollowReply<FollowBuild>> {
    const text = input.trim();
    if (!text) return { ok: false, code: 'empty', error: '' };
    const r = await bridge.follow.import(text);
    if (r.ok) this.build.set(r.data);
    return r;
  }

  // Update button: the poe.ninja character read again.
  async refresh(): Promise<FollowReply<{ build: FollowBuild; changed: boolean }>> {
    const r = await bridge.follow.refresh();
    if (r.ok) this.build.set(r.data.build);
    return r;
  }

  async setStageSkip(stageId: string, skipped: boolean): Promise<void> {
    const r = await bridge.follow.setStageSkip(stageId, skipped);
    if (r.ok) this.build.set(r.data);
  }

  async setStageLevel(stageId: string, level: number | null): Promise<void> {
    const r = await bridge.follow.setStageLevel(stageId, level);
    if (r.ok) this.build.set(r.data);
  }

  async stop(): Promise<void> {
    this.keepUpgrader = false;
    await bridge.follow.stop();
    this.build.set(null);
  }

  // Settings › "Testar aviso": the notice of the current stage (the next one when the current is the first), a few seconds later.
  testNotice(): boolean {
    const b = this.build();
    const cur = this.current();
    if (!b || cur < 0) return false;
    const later = b.stages.findIndex((s, i) => i > cur && !s.skipped);
    const idx = (previousStage(b.stages, cur) || later < 0) ? cur : later;
    const level = this.starts()[idx] ?? this.level() ?? 1;
    setTimeout(() => bridge.follow.notify(this.noticeFor(b, idx, level)), TEST_DELAY_MS);
    return true;
  }

  private onLevelUp(to: number, character: string): void {
    // Another character (party member, character switch) only moves the baseline.
    const from = !this.lastCharacter || character === this.lastCharacter ? this.lastLevel : null;
    this.lastLevel = to;
    this.lastCharacter = character;
    // A new character (or one deleted and made again with the same name) starts over; its next area sets the act.
    if (to <= 2) this.saveAct(character, null);
    const act = this.act();
    this.notifyEntered({ level: from, act }, { level: to, act });
  }

  private saveAct(character: string, act: number | null): void {
    // Latest character last, so the oldest ones drop out first.
    const others = Object.entries(this.reachedActs()).filter(([name]) => name !== character);
    const saved = Object.fromEntries((act == null ? others : [...others, [character, act] as [string, number]]).slice(-MAX_SAVED_CHARACTERS));
    this.reachedActs.set(saved);
    try {
      localStorage.setItem(ACTS_KEY, JSON.stringify(saved));
    } catch {
      // Private storage full or off: the act is still known until the app closes.
    }
  }

  // Entering a later act, the interludes or the endgame (maps, endgame town) moves act and endgame stages.
  private onArea(areaId: string, live: boolean): void {
    const act = areaAct(areaId);
    const character = this.log.character();
    const had = this.act();
    if (act == null || !character || (had != null && had >= act)) return;
    this.saveAct(character, act);
    const level = this.level();
    if (live) this.notifyEntered({ level, act: had }, { level: level ?? 0, act });
  }

  private notifyEntered(from: StageProgress, to: StageProgress): void {
    const b = this.build();
    const cfg = this.cfg.config().follow;
    if (!b || cfg?.enabled === false || cfg?.notify === false) return;
    const idx = enteredStage(b.stages, from, to, this.acts());
    if (idx == null) return;
    bridge.follow.notify(this.noticeFor(b, idx, to.level ?? 0));
  }

  private noticeFor(b: FollowBuild, idx: number, level: number): FollowNotice {
    const cur = b.stages[idx];
    const prev = previousStage(b.stages, idx);
    const diff = diffStages(prev, cur);
    const gems = cur.groups.flatMap((g) => g.gems);
    const newSkill = gems.find((g) => !g.support && diff.addedGems.includes(g.name));
    const starts = this.starts();
    const from = starts[idx] ?? level;
    // Lowest start above this one, as on the card (stages may be out of order).
    const next = nextStageStart(b.stages, from, this.acts());
    return {
      fromLevel: from,
      toLevel: next != null ? next - 1 : null,
      groups: noticeGroups(prev, cur),
      buildName: b.name,
      stageTitle: cur.title,
      level,
      addedGems: diff.addedGems,
      removedGems: diff.removedGems,
      addedNodes: diff.addedNodes,
      iconGem: newSkill?.name ?? gems.find((g) => !g.support)?.name ?? '',
    };
  }
}
