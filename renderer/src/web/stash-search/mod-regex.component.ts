import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { I18n, TPipe } from '../i18n/i18n';
import type { SavedString } from '../background/models';
import { IconComponent } from '../ui/icon.component';
import { SelectComponent, SelectOption } from '../ui/select.component';
import { CLASS_ICON } from './regex';
import { RegexBase, StatLine, hasMin, modTokens, statLines } from './mod-regex';
import { possibleLines, rarityOptions, selectionSearch, needsBothSides } from './mod-search';
import { ModKind, ModRegexStore, ModSelection, emptySelection } from './mod-regex.store';
import { ModTradeService } from './mod-trade.service';
import { BASE_CLASSES, BASE_CLASS_IDS } from './base-classes';
import { PanelChip, PanelDone, PanelNeedChange, RegexSearchPanelComponent } from './regex-search-panel.component';
import { RegexState } from './regex.state';

const ATTRS = ['str', 'dex', 'int', 'str_dex', 'str_int', 'dex_int'];
const MAX_USES = 20;
const FLASH_MS = 1800;
const NOTE_MS = 10000;

const TABLET_COLORS: Record<string, string> = {
  abyss: '#7d4fb8',
  breach: '#c450c4',
  delirium: '#a8a8b8',
  expedition: '#5aa0c8',
  irradiated: '#d4c04a',
  overseer: '#c86a3c',
  ritual: '#c83c3c',
  temple: '#4ab89a',
};

interface ModRow {
  line: StatLine;
  parts: { t: string; num: boolean }[];
  tag: string;
  other: boolean;
}

interface ModGroup {
  id: string;
  label: string;
  note: string;
  icon: string;
  rows: ModRow[];
}

// The Create screen of Tablets, Relics and Bases: picks on the left, modifiers in the middle, the search on the right.
@Component({
  selector: 'app-mod-regex',
  imports: [TPipe, IconComponent, SelectComponent, RegexSearchPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './mod-regex.component.html',
  styleUrls: ['./regex-create.scss', './mod-regex.component.scss'],
})
export class ModRegexComponent {
  readonly kind = input.required<ModKind>();

  private cfg = inject(ConfigService);
  private i18n = inject(I18n);
  private state = inject(ModRegexStore);
  private trade = inject(ModTradeService);
  private regexState = inject(RegexState, { optional: true });

  protected readonly attrs = ATTRS;

  constructor() {
    void this.trade.load();
    // Only a saved search opened to edit brings its name; after a save here the suggestion shows again.
    effect(() => {
      const from = this.state.fromSaved();
      if (from && from.kind === this.kind() && from.id !== this.state.justSavedId) untracked(() => this.saveName.set(from.name));
    });
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.noteTimer);
      clearTimeout(this.flashTimer);
    });
  }

  protected readonly sel = computed(() => this.state.selections()[this.kind()]);
  private readonly lang = computed<'en' | 'pt'>(() => (this.cfg.config().ui?.gameNames === 'pt' ? 'pt' : 'en'));
  private readonly fileId = computed(() => (this.kind() === 'base' ? this.sel().cls : this.kind()));
  protected readonly data = computed(() => this.state.data(this.fileId()));
  protected readonly allMods = computed(() => this.kind() === 'base' && this.sel().allMods);
  // With "all equipment" the list and the search tokens use every class's lines.
  protected readonly modData = computed(() => (this.allMods() ? this.state.merged(this.fileId(), BASE_CLASS_IDS) : this.data()));
  private readonly ownKeys = computed(() => {
    const d = this.data();
    return new Set(d ? statLines(d).map((l) => l.key) : []);
  });

  protected readonly classOptions = computed<SelectOption[]>(() =>
    BASE_CLASSES.map((c) => ({ value: c.id, label: this.lang() === 'pt' ? c.pt : c.en })),
  );
  protected readonly rarities = computed(() => rarityOptions(this.kind()));
  protected readonly baseIcon = computed(() => (this.kind() === 'base' ? CLASS_ICON[this.sel().cls] || 'bag' : this.kind() === 'tablet' ? 'layers' : 'gem'));

  protected name(o: { en: string; pt: string }): string {
    return this.lang() === 'pt' ? o.pt : o.en;
  }

  protected typeName(b: RegexBase): string {
    return this.name(b)
      .replace(/^Relíquia: |^Tábua (de |do |da )?| (Tablet|Relic)$/g, '')
      .replace(/^./, (c) => c.toUpperCase());
  }

  protected typeColor(b: RegexBase): string {
    return TABLET_COLORS[b.sub] ?? 'var(--copper)';
  }

  // --- left zone ---

  protected readonly baseQuery = signal('');
  protected readonly hasAttrs = computed(() => this.kind() === 'base' && !!this.data()?.bases.some((b) => b.sub));
  protected readonly usedAttrs = computed(() => ATTRS.filter((a) => this.data()?.bases.some((b) => b.sub === a)));
  protected readonly baseList = computed(() => {
    const q = this.baseQuery().trim().toLowerCase();
    const attr = this.sel().attr;
    return (this.data()?.bases ?? []).filter((b) => (!attr || b.sub === attr) && (!q || this.name(b).toLowerCase().includes(q)));
  });
  private readonly chosenBases = computed(() => (this.data()?.bases ?? []).filter((b) => this.sel().bases.includes(b.en)));

  protected setClass(cls: string): void {
    this.state.patch('base', emptySelection(cls, this.sel().allMods));
    this.baseQuery.set('');
    this.modQuery.set('');
  }

  // Picks that cannot roll on the new types are dropped right away.
  private setTypes(p: Partial<ModSelection>): void {
    const kind = this.kind();
    this.state.patch(kind, p);
    const data = this.modData();
    if (data) this.state.pruneToTypes(kind, possibleLines(data, this.state.selections()[kind], this.allMods()).map((l) => l.key));
  }

  protected toggleBase(id: string): void {
    const list = this.sel().bases;
    this.setTypes({ bases: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] });
  }

  protected anyType(): void {
    this.setTypes({ bases: [] });
  }

  protected setAttr(attr: string): void {
    this.setTypes({ attr, bases: [] });
  }

  protected toggleRarity(id: string): void {
    const list = this.sel().rarity;
    this.state.patch(this.kind(), { rarity: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] });
  }

  protected stepUses(d: number): void {
    this.state.patch(this.kind(), { minUses: Math.max(0, Math.min(MAX_USES, this.sel().minUses + d)) });
  }

  protected setItemLevel(value: string): void {
    this.state.patch(this.kind(), { minItemLevel: this.num(value, 100) });
  }

  // Back to the class's own list: picks from other equipment would stay hidden in the search, so they go.
  protected setAllMods(allMods: boolean): void {
    if (allMods === this.sel().allMods) return;
    const own = this.ownKeys();
    const s = this.sel();
    const mods = allMods ? s.mods : Object.fromEntries(Object.entries(s.mods).filter(([k]) => own.has(k)));
    const avoid = allMods ? s.avoid : s.avoid.filter((k) => own.has(k));
    this.state.patch('base', { allMods, mods, avoid });
  }

  // --- middle zone ---

  protected readonly modQuery = signal('');
  protected readonly onlyMarked = signal(false);
  private readonly lines = computed(() => {
    const d = this.modData();
    return d ? statLines(d) : [];
  });
  private readonly possible = computed(() => {
    const d = this.modData();
    return d ? possibleLines(d, this.sel(), this.allMods()) : [];
  });
  private readonly byKey = computed(() => new Map(this.lines().map((l) => [l.key, l])));
  protected readonly markedCount = computed(() => this.possible().filter((l) => this.stateOf(l.key)).length);

  protected readonly noTrade = computed(() => this.trade.noTrade(this.kind(), this.modData(), this.sel().cls));

  private row(l: StatLine, tag = ''): ModRow {
    const parts = this.statName(l)
      .split(/(#%?)/)
      .filter(Boolean)
      .map((t) => ({ t, num: t.startsWith('#') }));
    const other = this.allMods() && !this.ownKeys().has(l.key);
    return { line: l, parts, tag: other ? this.i18n.t('rxb.tag.other') : tag, other };
  }

  private readonly shownLines = computed(() => {
    const q = this.modQuery().trim().toLowerCase();
    const only = this.onlyMarked();
    return this.possible()
      .filter((l) => (!q || l.en.toLowerCase().includes(q) || l.pt.toLowerCase().includes(q)) && (!only || this.stateOf(l.key)))
      .sort((a, b) => this.statName(a).localeCompare(this.statName(b), this.lang()));
  });

  protected readonly groups = computed<ModGroup[]>(() => (this.kind() === 'tablet' ? this.tabletGroups() : this.sideGroups()));

  // Tablets: lines every type can roll, then one group per type for its own lines.
  private tabletGroups(): ModGroup[] {
    const bases = this.data()?.bases ?? [];
    const types = bases.map((b) => b.sub);
    const everywhere = (l: StatLine) => !l.subs.length || types.every((t) => l.subs.includes(t));
    const list = this.shownLines();
    const shared: ModGroup = { id: 'all', label: this.i18n.t('rxb.grp.all'), note: '', icon: 'layers', rows: list.filter(everywhere).map((l) => this.row(l)) };
    const chosen = this.chosenBases();
    const perType = (chosen.length ? chosen : bases).map((b) => {
      const name = this.typeName(b);
      return { id: b.sub, label: name, note: '', icon: 'diamond', rows: list.filter((l) => !everywhere(l) && l.subs.includes(b.sub)).map((l) => this.row(l, name)) };
    });
    return [shared, ...perType].filter((g) => g.rows.length);
  }

  private sideGroups(): ModGroup[] {
    const list = this.shownLines();
    const relicTag = (l: StatLine) => {
      if (this.kind() !== 'relic' || !l.subs.length || l.subs.length > 2) return '';
      const bases = this.data()?.bases ?? [];
      if (l.subs.length >= bases.length) return '';
      return l.subs.map((s) => bases.find((b) => b.sub === s)).filter((b): b is RegexBase => !!b).map((b) => this.typeName(b)).join(', ');
    };
    return [1, 2]
      .map((gen) => ({
        id: 'g' + gen,
        label: this.i18n.t(gen === 1 ? 'regex.mod.prefix' : 'regex.mod.suffix'),
        note: '',
        icon: gen === 1 ? 'arrowLeft' : 'arrowRight',
        rows: list.filter((l) => l.gen === gen).map((l) => this.row(l, relicTag(l))),
      }))
      .filter((g) => g.rows.length);
  }

  protected statName(l: StatLine): string {
    return this.name(l);
  }

  protected stateOf(key: string): '' | 'want' | 'avoid' {
    const s = this.sel();
    return Object.hasOwn(s.mods, key) ? 'want' : s.avoid.includes(key) ? 'avoid' : '';
  }

  protected cycle(key: string): void {
    this.state.cycleMod(this.kind(), key);
  }

  protected readonly canMin = hasMin;

  protected groupOn(g: ModGroup): boolean {
    return g.rows.length > 0 && g.rows.every((r) => r.line.key in this.sel().mods);
  }

  // Keeps the minimums already typed; "clear" also drops the group's avoided lines.
  protected toggleGroup(g: ModGroup): void {
    const s = this.sel();
    const keys = g.rows.map((r) => r.line.key);
    const mods = { ...s.mods };
    if (this.groupOn(g)) keys.forEach((k) => delete mods[k]);
    else keys.forEach((k) => (mods[k] ??= 0));
    this.state.patch(this.kind(), { mods, avoid: s.avoid.filter((k) => !keys.includes(k)) });
  }

  protected setMin(key: string, value: string): void {
    this.state.patch(this.kind(), { mods: { ...this.sel().mods, [key]: this.num(value, 9999) } });
  }

  private num(v: string, max: number): number {
    return Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
  }

  protected readonly failed = computed(() => (this.allMods() ? [this.fileId(), ...BASE_CLASS_IDS] : [this.fileId()]).some((id) => this.state.failed(id)));
  protected retry(): void {
    [this.fileId(), ...BASE_CLASS_IDS].forEach((id) => this.state.retry(id));
  }

  // --- the search ---

  private readonly picked = computed(() => this.possible().filter((l) => l.key in this.sel().mods));

  protected readonly result = computed(() => {
    const data = this.modData();
    if (!data) return { text: '', over: false, cut: [] as string[] };
    const lang = this.lang();
    return selectionSearch({ kind: this.kind(), sel: this.sel(), data, tokens: modTokens(data, lang), lang, all: this.allMods() });
  });

  private keyName(key: string): string {
    const l = this.byKey().get(key);
    return l ? this.statName(l) : key;
  }

  protected readonly cutNames = computed(() => this.result().cut.map((k) => this.keyName(k)));

  private readonly lastSkipped = signal<string[]>([]);
  protected readonly skippedNames = computed(() => {
    const s = this.sel();
    const marked = [...Object.keys(s.mods), ...s.avoid];
    const nt = this.noTrade();
    const keys = new Set([...marked.filter((k) => nt.has(k)), ...this.lastSkipped().filter((k) => marked.includes(k))]);
    return [...keys].map((k) => this.keyName(k));
  });

  protected readonly warnings = computed(() => {
    const list = needsBothSides(this.sel(), this.picked()) ? [this.i18n.t('regex.mod.needBoth')] : [];
    // The trade site has no filter for uses left, so only the stash search applies it.
    if (this.kind() === 'tablet' && this.sel().minUses > 0) list.push(this.i18n.t('rxb.warn.uses'));
    return list;
  });

  protected readonly hasSelection = computed(() => {
    const s = this.sel();
    return !!(s.bases.length || s.rarity.length || Object.keys(s.mods).length || s.avoid.length || s.minUses || s.minItemLevel || s.attr);
  });

  protected readonly chips = computed<PanelChip[]>(() => {
    const s = this.sel();
    const base = this.kind() === 'base';
    const keys = new Set(this.possible().map((l) => l.key));
    return [
      ...this.chosenBases().map((b): PanelChip => ({ id: `b:${b.en}`, name: base ? this.name(b) : this.typeName(b), state: 'base' })),
      ...this.rarities().filter((r) => s.rarity.includes(r.id)).map((r): PanelChip => ({ id: `r:${r.id}`, name: this.name(r), state: 'base' })),
      ...(s.minUses ? [{ id: 'uses', name: this.i18n.t('regex.sum.uses', { n: s.minUses }), state: 'base' } as PanelChip] : []),
      ...(s.minItemLevel ? [{ id: 'ilvl', name: this.i18n.t('regex.explain.ilvl', { n: s.minItemLevel }), state: 'base' } as PanelChip] : []),
      ...Object.keys(s.mods).filter((k) => keys.has(k)).map((k): PanelChip => ({ id: `m:${k}`, name: this.keyName(k), state: 'want', min: s.mods[k] })),
      ...s.avoid.filter((k) => keys.has(k)).map((k): PanelChip => ({ id: `m:${k}`, name: this.keyName(k), state: 'avoid' })),
    ];
  });

  protected removeChip(id: string): void {
    const [type, ...rest] = id.split(':');
    const key = rest.join(':');
    const s = this.sel();
    if (type === 'b') this.toggleBase(key);
    else if (type === 'r') this.toggleRarity(key);
    else if (type === 'm') {
      const mods = { ...s.mods };
      delete mods[key];
      this.state.patch(this.kind(), { mods, avoid: s.avoid.filter((k) => k !== key) });
    } else if (id === 'uses') this.state.patch(this.kind(), { minUses: 0 });
    else if (id === 'ilvl') this.state.patch(this.kind(), { minItemLevel: 0 });
  }

  protected setNeed(e: PanelNeedChange): void {
    this.state.patch(this.kind(), { mode: e.mode, needN: e.n });
  }

  protected reset(): void {
    this.state.patch(this.kind(), emptySelection(this.sel().cls, this.sel().allMods));
    if (this.state.fromSaved()?.kind === this.kind()) this.state.fromSaved.set(null);
    this.saveName.set('');
    this.lastSkipped.set([]);
  }

  protected readonly done = signal<PanelDone>('');
  protected readonly saveName = signal('');

  private readonly category = computed(() => this.i18n.t('regex.cat.' + this.kind()));

  protected readonly suggestedName = computed(() => {
    const head = this.chosenBases().map((b) => (this.kind() === 'base' ? this.name(b) : this.typeName(b)));
    if (!head.length && this.kind() === 'base') head.push(this.classOptions().find((c) => c.value === this.sel().cls)?.label ?? '');
    const mods = this.picked().map((l) => this.statName(l));
    const short = (l: string[], sep: string) => (l.length > 2 ? `${l.slice(0, 2).join(sep)} +${l.length - 2}` : l.join(sep));
    return [short(head, ', '), short(mods, ' + ')].filter(Boolean).join(' — ').slice(0, 80) || this.category();
  });

  private flashTimer: ReturnType<typeof setTimeout> | undefined;

  private flash(which: PanelDone): void {
    this.done.set(which);
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => this.done.set(''), FLASH_MS);
  }

  protected async copyNow(): Promise<void> {
    // Over the game limit the search would be cut in the middle of a term and match the wrong items.
    if (!this.result().text || this.result().over) return;
    if (await bridge.clipboard.write(this.result().text).catch(() => false)) this.flash('copy');
    else this.regexState?.flash(this.i18n.t('regex.copyFail'));
  }

  protected save(fav: boolean): void {
    const text = this.result().text;
    if (!text || this.result().over) return;
    const sel = { ...this.sel() };
    // Opened to edit: update that search (keeping its star unless saved as favorite).
    const from = this.state.fromSaved();
    const prev = from?.kind === this.kind() ? this.cfg.config().regex.saved.find((s) => s.id === from.id) : undefined;
    // Saving the same search again updates it; a different one after a save is new (only an edited search updates whatever changed).
    const fromId = prev && (prev.id !== this.state.justSavedId || prev.variants[0] === text) ? prev.id : null;
    // The name box is cleared after a save, so saving the same search again keeps the name it got.
    const name = this.saveName().trim() || (fromId && prev ? prev.name : this.suggestedName());
    const id = fromId ?? crypto.randomUUID();
    this.cfg.update((c) => {
      const old = c.regex.saved.find((s) => s.id === fromId);
      const item: SavedString = old
        ? { ...old, name, variants: [text], fav: fav || !!old.fav, sel }
        : { id, kind: this.kind(), name, category: this.category(), variants: [text], fav, sel };
      const saved = old ? c.regex.saved.map((s) => (s.id === old.id ? item : s)) : [item, ...c.regex.saved];
      return { ...c, regex: { ...c.regex, saved } };
    });
    this.state.justSavedId = id;
    this.state.fromSaved.set({ kind: this.kind(), id, name });
    this.saveName.set('');
    this.flash(fav ? 'star' : 'save');
  }

  // --- trade ---

  protected readonly busy = signal(false);
  protected readonly tradeNote = signal('');
  private noteTimer: ReturnType<typeof setTimeout> | undefined;
  protected readonly canTrade = computed(() => this.hasSelection() && !needsBothSides(this.sel(), this.picked()));

  protected async openTrade(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      const r = await this.trade.open(this.kind(), this.sel());
      this.lastSkipped.set(r.skipped);
      const parts = [r.copy ? this.i18n.t(r.copy.key) : ''];
      parts.push(r.ok ? this.i18n.t('mp.t.opened', { league: r.league ?? '' }) : this.trade.errorText(r.error));
      this.note(parts.filter(Boolean).join(' '));
    } catch {
      this.note(this.trade.errorText(undefined));
    } finally {
      this.busy.set(false);
    }
  }

  private note(text: string): void {
    this.tradeNote.set(text);
    clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => this.tradeNote.set(''), NOTE_MS);
  }
}
