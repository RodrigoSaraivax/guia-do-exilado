import { Injectable, computed, inject, signal } from '@angular/core';
import { bridge, type CastlesState } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import type { CastleFaction } from '../../../../ipc/types';
import { type FollowError, addFollowed, bestTargets, defaultFaction, factionScores, indexMap, lords, myCastles, sameAccount } from './castles-data';
import { DEMO_FOLLOW } from './castles-demo';

const TICK_MS = 20_000;

@Injectable({ providedIn: 'root' })
export class CastlesService {
  private cfg = inject(ConfigService);
  private started = false;

  readonly state = signal<CastlesState | null>(null);
  // The nav button shows at once for a league that had a war before, else after the first good answer; it hides when the league has no war.
  private readonly seenOk = signal(false);
  readonly available = computed(() => (this.seenOk() || this.state()?.known === true) && this.state()?.status !== 'no-war');
  readonly busy = signal(false);
  // The last button action failed (league change refused, no answer): the hero shows a short line.
  readonly failed = signal(false);
  // Ticks so "3 min ago" texts stay current.
  readonly now = signal(Date.now());

  readonly account = computed(() => this.cfg.config().castles?.account || this.state()?.account || '');
  readonly castles = computed(() => this.state()?.castles ?? []);
  readonly scores = computed(() => {
    const s = this.state();
    return s ? factionScores(s) : [];
  });
  readonly mine = computed(() => myCastles(this.castles(), this.account()));
  readonly lords = computed(() => lords(this.castles(), this.account()));
  readonly byIndex = computed(() => indexMap(this.castles()));

  // Map search ("48" or part of an account); the ranking and the friends list fill it too.
  readonly query = signal('');
  // Castle picked on the map or in a list (official index).
  readonly selected = signal<number | null>(null);
  readonly selectedCastle = computed(() => {
    const i = this.selected();
    return i === null ? null : (this.byIndex().get(i) ?? null);
  });

  // The browser preview keeps its sample friends in memory only, so it never writes to the config.
  private readonly demo = /[?&]demo=1/.test(location.hash);
  private readonly demoFollow = signal<readonly string[]>(DEMO_FOLLOW);
  readonly followed = computed(() => (this.demo ? this.demoFollow() : (this.cfg.config().castles?.follow ?? [])));
  readonly myFaction = computed<CastleFaction>(() => defaultFaction(this.cfg.config().castles?.faction ?? '', this.mine(), this.scores()));
  // Best enemy castles to attack for the chosen faction (side card and map reticle).
  readonly targets = computed(() => bestTargets(this.castles(), this.myFaction()));

  toggleQuery(text: string): void {
    this.query.update((cur) => (sameAccount(cur, text) ? '' : text));
  }

  // A list row asks the map to centre on a castle; a new object each time so the same castle can be shown twice.
  readonly focusOn = signal<{ index: number } | null>(null);

  show(index: number): void {
    this.selected.set(index);
    this.focusOn.set({ index });
  }

  select(index: number | null): void {
    this.selected.update((cur) => (cur === index ? null : index));
  }

  setFaction(faction: CastleFaction): void {
    this.cfg.patch('castles', { faction });
  }

  follow(account: string): FollowError {
    const r = addFollowed(this.followed(), account, this.account());
    if (!r.error) this.saveFollowed(r.list);
    return r.error;
  }

  unfollow(account: string): void {
    this.saveFollowed(this.followed().filter((a) => !sameAccount(a, account)));
  }

  private saveFollowed(list: string[]): void {
    if (this.demo) this.demoFollow.set(list);
    else this.cfg.patch('castles', { follow: list });
  }

  private tabOpen = false;

  init(): void {
    if (this.started) return;
    this.started = true;
    setInterval(() => this.now.set(Date.now()), TICK_MS);
    bridge.castles.onState((s) => this.set(s));
    // A window hidden in the tray keeps the tab mounted; it must not keep the site busy.
    document.addEventListener('visibilitychange', () => this.sendWatch());
    void bridge.castles.state().then((s) => this.set(s));
  }

  private set(s: CastlesState): void {
    this.state.set(s);
    if (s.status === 'ok') this.seenOk.set(true);
  }

  watch(on: boolean): void {
    this.tabOpen = on;
    this.sendWatch();
  }

  private sendWatch(): void {
    bridge.castles.watch(this.tabOpen && !document.hidden);
  }

  async refresh(): Promise<void> {
    await this.run(() => bridge.castles.refresh());
  }

  async setLeague(league: string): Promise<void> {
    await this.run(() => bridge.castles.setLeague(league));
  }

  setAccount(account: string): void {
    this.cfg.patch('castles', { account: account.trim() });
  }

  private async run(fn: () => Promise<CastlesState>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      this.set(await fn());
      this.failed.set(false);
    } catch {
      this.failed.set(true);
    } finally {
      this.busy.set(false);
    }
  }
}
