// Files and the game are handled in the main process (main/src/lootfilter/); this only shows and asks.
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import {
  bridge,
  type ExiladoLootfilterApi,
  type LootfilterError,
  type LootfilterIntent,
  type LootfilterReply,
  type LootfilterSound,
  type LootfilterSoundPick,
  type LootfilterStatus,
  type LootfilterStyle,
  type LootfilterTier,
  type LootfilterView,
} from '../background/bridge';
import { DataService } from '../background/data.service';
import { plainText as fold } from '../background/plain-text';
import { I18n } from '../i18n/i18n';
import type { SelectOption } from '../ui/select.component';
import { LootfilterNoticeService } from './lootfilter-notice.service';
import { LootfilterIconsService } from './lootfilter-icons.service';
import { FilterGroup, buildGroups, groupLabelKey } from './lootfilter-groups';
import { tierId, tierName } from './lootfilter-text';

export const CHANGES = 'changes';
export const HELP = 'help';
export const AUTHOR = 'author';
const TOAST_MS = 5000;
const MIN_QUERY = 2;
const MAX_HITS = 80;
const SOUNDS_GAP_MS = 2000;
// The game's 300 is loud; the preview stays below the app's other sounds.
const PREVIEW_GAIN = 0.6;
const VOLUME_MAX = 300;

interface LookSlot {
  key: string;
  intents: LootfilterIntent[];
  saved: Promise<boolean>;
}

const lookKey = (intents: LootfilterIntent[]): string =>
  intents.map((i) => `${i.type}|${i.target.type}|${i.target.tier}|${i.type === 'set-action' ? i.action : ''}`).join(';');

export interface BaseHit {
  base: string;
  tier: LootfilterTier;
}

const isError = <T>(r: LootfilterReply<T> | undefined): r is { error: LootfilterError } =>
  !r || (typeof r === 'object' && 'error' in r);

@Injectable()
export class LootfilterState {
  private i18n = inject(I18n);
  private notice = inject(LootfilterNoticeService);
  private data = inject(DataService);
  readonly icons = inject(LootfilterIconsService);
  api: ExiladoLootfilterApi = bridge.lootfilter;

  readonly status = signal<LootfilterStatus | null>(null);
  readonly view = signal<LootfilterView | null>(null);
  readonly error = signal<LootfilterError | ''>('');
  readonly busy = signal(false);
  readonly loaded = signal(false);
  readonly open = signal('');
  readonly query = signal('');
  readonly toast = signal('');
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  readonly sounds = signal<{ game: boolean; custom: string[] }>({ game: false, custom: [] });
  private soundsAt = 0;
  private lookQueue: Promise<unknown> = Promise.resolve();
  private readonly soundUrls = new Map<string, Promise<string>>();
  private previewSeq = 0;
  private playing: HTMLAudioElement | null = null;

  readonly groups = computed(() => {
    const v = this.view();
    return v ? buildGroups(v) : [];
  });

  readonly current = computed(() => this.groups().find((g) => g.id === this.open()) ?? null);

  private readonly byType = computed(() => {
    const map = new Map<string, LootfilterTier[]>();
    for (const g of this.groups()) for (const t of g.tiers) map.set(t.type, [...(map.get(t.type) ?? []), t]);
    return map;
  });

  private readonly moveChoices = computed(() => {
    const hides = this.i18n.t('lf.hidesTag');
    const map = new Map<string, SelectOption[]>();
    for (const g of this.groups())
      for (const t of g.tiers)
        map.set(
          tierId(t),
          this.moveTargets(t).map((d) => ({ value: tierId(d), label: `${tierName(d.type, d.tier)}${d.visibility === 'Hide' ? ' ' + hides : ''}` })),
        );
    return map;
  });

  readonly searching = computed(() => this.query().trim().length >= MIN_QUERY);

  // The filter itself always uses the English name.
  displayName(base: string): string {
    return this.data.gameName(base);
  }

  // One more than shown, to know there are more.
  private readonly hits = computed<BaseHit[]>(() => {
    if (!this.searching()) return [];
    const q = fold(this.query().trim());
    const hits: BaseHit[] = [];
    scan: for (const g of this.groups())
      for (const tier of g.tiers)
        for (const base of tier.bases) {
          if (!fold(base).includes(q) && !fold(this.data.ptName(base) ?? '').includes(q)) continue;
          hits.push({ base, tier });
          if (hits.length > MAX_HITS) break scan;
        }
    return hits;
  });

  readonly shownHits = computed(() => this.hits().slice(0, MAX_HITS));
  readonly hitsCapped = computed(() => this.hits().length > MAX_HITS);

  readonly unresolved = computed(() => new Map((this.view()?.unresolved ?? []).map((u) => [u.index, u.reason])));

  findTier(type: string, tier: string): LootfilterTier | null {
    return this.byType().get(type)?.find((t) => t.tier === tier) ?? null;
  }

  // Set to have the list open and scroll to a tier.
  readonly reveal = signal('');

  revealTier(tier: LootfilterTier): void {
    const group = this.groups().find((g) => g.tiers.some((t) => tierId(t) === tierId(tier)));
    if (!group) return;
    this.open.set(group.id);
    this.reveal.set(tierId(tier));
  }

  tierLabel(type: string, tier: string): string {
    return `${this.i18n.t(groupLabelKey(type))} › ${tierName(type, tier)}`;
  }

  // A tier without a list of names cannot take a base (adding one would narrow it).
  moveTargets(tier: LootfilterTier): LootfilterTier[] {
    return (this.byType().get(tier.type) ?? []).filter((t) => tierId(t) !== tierId(tier) && t.editable && t.bases.length > 0);
  }

  // The same array while the view does not change.
  moveOptions(tier: LootfilterTier): SelectOption[] {
    return this.moveChoices().get(tierId(tier)) ?? [];
  }

  setVisibility(tier: LootfilterTier, visibility: 'Show' | 'Hide'): Promise<void> {
    return this.edit({ type: 'set-visibility', target: { type: tier.type, tier: tier.tier }, visibility });
  }

  turnOn(tier: LootfilterTier): Promise<void> {
    return this.edit({ type: 'set-enabled', target: { type: tier.type, tier: tier.tier }, enabled: true });
  }

  moveBase(from: LootfilterTier, base: string, targetId: string | number | null): Promise<void> {
    const target = this.moveTargets(from).find((t) => tierId(t) === targetId);
    if (!target || !this.lastBaseOk(from)) return Promise.resolve();
    return this.edit({ type: 'move-base', target: { type: target.type, tier: target.tier }, from: from.tier, base });
  }

  removeBase(tier: LootfilterTier, base: string): Promise<void> {
    if (!this.lastBaseOk(tier)) return Promise.resolve();
    return this.edit({ type: 'remove-base', target: { type: tier.type, tier: tier.tier }, base });
  }

  setSound(tier: LootfilterTier, sound: LootfilterSound | null): Promise<boolean> {
    return this.setLook([{ type: 'set-sound', target: { type: tier.type, tier: tier.tier }, sound }]);
  }

  // Queued so a control released while the previous one saves is not lost; true when the filter took the change.
  setLook(intents: LootfilterIntent[]): Promise<boolean> {
    const key = lookKey(intents);
    // Arrow keys on a slider fire once per step: a waiting save of the same setting just takes the newer value.
    const waiting = this.waitingLook;
    if (waiting && waiting.key === key) {
      waiting.intents = intents;
      return waiting.saved;
    }
    const slot: LookSlot = { key, intents, saved: Promise.resolve(false) };
    slot.saved = this.lookQueue.then(async () => {
      if (this.waitingLook === slot) this.waitingLook = null;
      if (!slot.intents.length || this.busy()) return false;
      this.savingLook.set(true);
      try {
        await this.change(() => this.api.edit(slot.intents));
      } finally {
        this.savingLook.set(false);
      }
      return !this.error();
    });
    this.waitingLook = slot;
    this.lookQueue = slot.saved.catch(() => false);
    return slot.saved;
  }
  private waitingLook: LookSlot | null = null;

  // The appearance controls stay usable while one of their own changes is saving (the next one queues).
  readonly savingLook = signal(false);

  // Kept only inside the app, not in the Windows clipboard.
  readonly lookClipboard = signal<LootfilterStyle | null>(null);

  copyLook(tier: LootfilterTier): void {
    this.lookClipboard.set(tier.style);
    this.say(this.i18n.t('lf.look.copied'));
  }

  resetLook(tier: LootfilterTier): Promise<void> {
    return this.change(() => this.api.resetLook({ type: tier.type, tier: tier.tier }));
  }

  // Read again when a tier opens, so a sound file the player just dropped in the folder shows up.
  async loadSounds(): Promise<void> {
    if (Date.now() - this.soundsAt < SOUNDS_GAP_MS) return;
    this.soundsAt = Date.now();
    // A file the player replaced must not keep playing the old cached copy.
    for (const [key, url] of this.soundUrls)
      if (key.startsWith('c')) {
        void url.then((u) => u && URL.revokeObjectURL(u));
        this.soundUrls.delete(key);
      }
    const r = await this.api.sounds();
    if (!isError(r)) this.sounds.set(r);
  }

  // Never kept on disk: the game's sounds are read from the installed game each time the tab is opened.
  async preview(pick: LootfilterSoundPick, volume: number): Promise<void> {
    const seq = ++this.previewSeq;
    const key = pick.kind === 'game' ? `g${pick.id}` : `c${pick.file}`;
    let url = this.soundUrls.get(key);
    if (!url) {
      url = this.fetchSound(pick);
      this.soundUrls.set(key, url);
    }
    const src = await url;
    if (!src) {
      this.soundUrls.delete(key);
      return;
    }
    // A slow first read must not cut off a sound picked after it.
    if (seq !== this.previewSeq) return;
    this.playing?.pause();
    const audio = new Audio(src);
    audio.volume = Math.max(0, Math.min(1, (volume / VOLUME_MAX) * PREVIEW_GAIN));
    this.playing = audio;
    audio.play().catch((err: unknown) => {
      if (!(err instanceof DOMException && err.name === 'AbortError')) this.say(this.i18n.t('lf.err.sound-failed'));
    });
  }

  private async fetchSound(pick: LootfilterSoundPick): Promise<string> {
    const r = await this.api.sound(pick);
    if (isError(r)) {
      this.say(this.i18n.t('lf.err.' + (r ? r.error : 'unexpected')));
      return '';
    }
    return URL.createObjectURL(new Blob([r.data as BlobPart], { type: r.mime }));
  }

  readonly dragging = signal<{ base: string; from: LootfilterTier } | null>(null);

  readonly dropTargets = computed(() => {
    const d = this.dragging();
    return new Set(d ? this.moveTargets(d.from).map(tierId) : []);
  });

  canDrop(tier: LootfilterTier): boolean {
    return this.dropTargets().has(tierId(tier));
  }

  dropOn(tier: LootfilterTier): Promise<void> {
    const d = this.dragging();
    // Checked before the drag ends: the accepted tiers come from the dragged item.
    const accepted = !!d && this.canDrop(tier);
    this.dragging.set(null);
    if (!d || !accepted) return Promise.resolve();
    return this.moveBase(d.from, d.base, tierId(tier));
  }

  readonly groupChanges = computed(() => {
    const counts = new Map<string, number>();
    const groupOfType = new Map<string, string>();
    for (const g of this.groups()) for (const t of g.types) groupOfType.set(t, g.id);
    for (const i of this.view()?.intents ?? []) {
      const g = groupOfType.get(i.target.type);
      if (g) counts.set(g, (counts.get(g) ?? 0) + 1);
    }
    return counts;
  });

  async resetGroup(group: FilterGroup): Promise<void> {
    if (!confirm(this.i18n.t('lf.resetGroupConfirm'))) return;
    await this.change(() => this.api.reset(group.types));
  }

  // Only known names can be added: a typo would break the filter in the game.
  private readonly knownBases = computed(() => {
    const byType = new Map<string, Map<string, string>>();
    for (const g of this.groups())
      for (const t of g.tiers) {
        const map = byType.get(t.type) ?? new Map<string, string>();
        for (const b of t.bases) {
          map.set(fold(b), b);
          const pt = this.data.ptName(b);
          if (pt) map.set(fold(pt), b);
        }
        byType.set(t.type, map);
      }
    return byType;
  });

  private readonly namesByType = computed(() => {
    const collator = new Intl.Collator('en', { sensitivity: 'base' });
    return new Map(
      [...this.knownBases()].map(([type, map]) => [type, [...new Set(map.values())].map((b) => this.displayName(b)).sort(collator.compare)]),
    );
  });

  baseNamesFor(type: string): string[] {
    return this.namesByType().get(type) ?? [];
  }

  knownBase(type: string, name: string): string {
    return this.knownBases().get(type)?.get(fold(name.trim())) ?? '';
  }

  // Never listed twice: one already in another tier is moved instead.
  // false when refused: the typed name stays in the box.
  async addBase(tier: LootfilterTier, name: string): Promise<boolean> {
    const base = this.knownBase(tier.type, name);
    if (!base || tier.bases.includes(base)) return true;
    const holder = (this.byType().get(tier.type) ?? []).find((t) => t.enabled && tierId(t) !== tierId(tier) && t.bases.includes(base));
    // A tier the app cannot edit keeps the item: a move would never apply.
    if (holder && !holder.editable) {
      this.say(this.i18n.t('lf.addLocked'));
      return false;
    }
    if (holder) await this.moveBase(holder, base, tierId(tier));
    else await this.edit({ type: 'add-base', target: { type: tier.type, tier: tier.tier }, base });
    return true;
  }

  // An empty list would catch every item, so taking the last one switches the tier off (asked first).
  private lastBaseOk(tier: LootfilterTier): boolean {
    return tier.bases.length > 1 || confirm(this.i18n.t('lf.lastBaseConfirm'));
  }

  constructor() {
    const unsub = bridge.lootfilter.onUpdate((s) => {
      if (s?.updateAvailable !== this.status()?.updateAvailable && this.loaded()) void this.refresh();
    });
    inject(DestroyRef).onDestroy(() => {
      unsub();
      this.playing?.pause();
      for (const url of this.soundUrls.values()) void url.then((u) => u && URL.revokeObjectURL(u));
    });
  }

  async start(): Promise<void> {
    void this.icons.load();
    await this.refresh();
    this.loaded.set(true);
  }

  async refresh(): Promise<void> {
    await this.run(async () => {
      const status = await this.api.status();
      if (isError(status)) return this.fail(status);
      this.setStatus(status);
      if (status.active) await this.loadView();
      else this.view.set(null);
    });
  }

  async pickFolder(): Promise<void> {
    await this.run(async () => {
      const status = await this.api.pickFolder();
      if (isError(status)) return this.fail(status);
      this.setStatus(status);
      this.error.set('');
      if (status.active) await this.loadView();
    });
  }

  async select(file: string): Promise<void> {
    await this.run(async () => {
      const status = await this.api.select(file);
      if (isError(status)) return this.fail(status);
      this.setStatus(status);
      this.open.set('');
      // Never the tiers of the previous filter under the name of the new one.
      this.view.set(null);
      await this.loadView();
    });
  }

  edit(intent: LootfilterIntent): Promise<void> {
    return this.change(() => this.api.edit(intent));
  }

  undo(index: number): Promise<void> {
    return this.change(() => this.api.undo(index));
  }

  async resetAll(): Promise<void> {
    if (!confirm(this.i18n.t('lf.resetConfirm'))) return;
    await this.change(() => this.api.reset());
  }

  // One chat message.
  async apply(): Promise<void> {
    await this.run(async () => {
      const r = await this.api.apply();
      if (isError(r)) return this.fail(r);
      const msg = this.i18n.t(r.sent ? 'lf.applied' : 'lf.saved', { command: r.command });
      this.say(r.unresolved ? `${msg} ${this.i18n.t('lf.appliedUnresolved', { n: r.unresolved })}` : msg);
      await this.refreshStatus();
    });
  }

  // One chat message.
  async fetchUpdate(): Promise<void> {
    await this.run(async () => {
      const r = await this.api.fetchUpdate();
      if (isError(r)) return this.fail(r);
      this.say(this.i18n.t(r.sent ? 'lf.fetchSent' : 'lf.fetchNotSent', { command: r.command }));
    });
  }

  private setStatus(status: LootfilterStatus): void {
    this.status.set(status);
    this.notice.set(status.updateAvailable);
  }

  private async loadView(): Promise<void> {
    const view = await this.api.view();
    if (isError(view)) return this.fail(view);
    this.view.set(view);
    if (!this.open()) this.open.set(buildGroups(view)[0]?.id ?? CHANGES);
  }

  private async refreshStatus(): Promise<void> {
    const status = await this.api.status();
    if (!isError(status)) this.setStatus(status);
  }

  private async change(call: () => Promise<LootfilterReply<LootfilterView>>): Promise<void> {
    await this.run(async () => {
      const view = await call();
      if (isError(view)) return this.fail(view);
      this.view.set(view);
      await this.refreshStatus();
    });
  }

  private async run(job: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await job();
    } catch (err) {
      console.warn('lootfilter: unexpected', err);
      this.error.set('unexpected');
    } finally {
      this.busy.set(false);
    }
  }

  private fail(r: { error: LootfilterError } | undefined): void {
    this.error.set(r ? r.error : 'unexpected');
  }

  private say(text: string): void {
    this.toast.set(text);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast.set(''), TOAST_MS);
  }
}
