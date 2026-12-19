import { Injectable, computed, inject, signal } from '@angular/core';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import type { SavedString, SavedVendorSel } from '../background/models';
import { I18n } from '../i18n/i18n';
import { SEARCH_LIMIT } from './regex';
import { type LibrarySel, REGEX_LIBRARY } from './regex-library';
import { type ModKind, ModRegexStore } from './mod-regex.store';
import { cleanSel, isModSel } from './saved-sel';
import { recoverVendorSel } from './vendor-regex-recover';
import type { VendorGroup } from './vendor-regex';

export type RegexView = 'create' | 'lib';
export type LibFilter = 'all' | 'vendor' | ModKind;

const TOAST_MS = 2200;
const MAX_IMPORT = 300;
const MAX_NAME = 80;
const MAX_CATEGORY = 40;
const MAX_VARIANT = 500;
const MAX_VARIANTS = 10;

@Injectable()
export class RegexState {
  private cfg = inject(ConfigService);
  private i18n = inject(I18n);
  private modStore = inject(ModRegexStore);

  readonly limit = SEARCH_LIMIT;

  // The saved-searches view or Create; the shell keeps it in step with #/regex?view=.
  readonly view = signal<RegexView>('create');
  readonly libFilter = signal<LibFilter>('all');

  readonly toast = signal('');
  readonly classes = signal<Set<string>>(new Set());
  readonly options = signal<Set<string>>(new Set());
  readonly modMode = signal<'any' | 'all'>('any');
  readonly moveSpeed = signal(0);
  readonly minItemLevel = signal(0);
  readonly maxReqLevel = signal(0);
  readonly saveName = signal('');

  readonly done = signal<'' | 'copy' | 'save' | 'star'>('');

  readonly modQuery = signal('');

  groupName(g: VendorGroup): string {
    return this.cfg.config().ui?.gameNames === 'pt' ? g.pt : g.en;
  }

  label(o: { en: string; pt: string }): { main: string; sub: string } {
    return { main: this.cfg.config().ui?.gameNames === 'pt' ? o.pt : o.en, sub: '' };
  }

  toggleClass(id: string): void {
    this.classes.update((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  }

  toggleOption(group: string, id: string): void {
    const key = group + ':' + id;
    this.options.update((s) => {
      const n = new Set(s);
      n.has(key) ? n.delete(key) : n.add(key);
      return n;
    });
  }

  isOn(group: string, id: string): boolean {
    return this.options().has(group + ':' + id);
  }

  readonly hasSelection = computed(
    () => this.classes().size > 0 || this.options().size > 0 || this.moveSpeed() > 0 || this.minItemLevel() > 0 || this.maxReqLevel() > 0,
  );

  readonly fromSaved = signal<string | null>(null);
  // Saving again with other choices makes a new search instead of replacing it.
  justSavedId: string | null = null;

  vendorSel(): SavedVendorSel {
    return {
      classes: [...this.classes()],
      options: [...this.options()],
      modMode: this.modMode(),
      moveSpeed: this.moveSpeed(),
      minItemLevel: this.minItemLevel(),
      maxReqLevel: this.maxReqLevel(),
    };
  }

  private openVendor(sel: SavedVendorSel, from: SavedString | null): void {
    this.classes.set(new Set(sel.classes));
    this.options.set(new Set(sel.options));
    this.modMode.set(sel.modMode);
    this.moveSpeed.set(sel.moveSpeed);
    this.minItemLevel.set(sel.minItemLevel);
    this.maxReqLevel.set(sel.maxReqLevel);
    this.saveName.set(from?.name ?? '');
    this.fromSaved.set(from?.id ?? null);
    this.justSavedId = null;
    this.modStore.category.set('vendor');
    this.view.set('create');
  }

  resetVendor(): void {
    this.fromSaved.set(null);
    this.saveName.set('');
    this.modMode.set('any');
    this.classes.set(new Set());
    this.options.set(new Set());
    this.moveSpeed.set(0);
    this.minItemLevel.set(0);
    this.maxReqLevel.set(0);
  }

  // Ready-made vendor searches: name and description in the interface language, search text in the game client's (it is compared with the client text).
  readonly libAll = computed(() => {
    const pt = this.cfg.config().ui?.gameNames === 'pt';
    const uiPt = this.i18n.lang() !== 'en';
    return REGEX_LIBRARY.map((e) => ({ ...e, ...(uiPt ? e.pt : e.en), text: pt ? e.textPt : e.text, other: pt ? e.text : e.textPt }));
  });

  // Already among the saved searches in either game language.
  isLibSaved(e: { text: string; other: string }): boolean {
    return this.cfg.config().regex.saved.some((s) => s.variants.includes(e.text) || s.variants.includes(e.other));
  }

  saveLibrary(e: { name: string; text: string; other: string; sel: LibrarySel }): void {
    if (this.isLibSaved(e)) return;
    const item: SavedString = { id: crypto.randomUUID(), name: e.name, category: this.i18n.t('rxl.ready'), variants: [e.text], sel: libToVendor(e.sel) };
    this.cfg.update((c) => ({ ...c, regex: { ...c.regex, saved: [item, ...c.regex.saved] } }));
    this.flash(this.i18n.t('rxl.savedOk'));
  }

  customize(sel: LibrarySel): void {
    this.openVendor(libToVendor(sel), null);
  }

  customizeSaved(s: SavedString): void {
    const sel = this.selOf(s);
    if (!sel) return;
    if (s.kind && isModSel(sel)) {
      this.modStore.openSaved(s.kind, sel, { id: s.id, name: s.name });
      this.view.set('create');
    } else if (!s.kind && !isModSel(sel)) {
      this.openVendor(sel, s);
    }
  }

  // Searches saved without choices still get them when the text is exactly a vendor search Create makes.
  selOf(s: SavedString): SavedString['sel'] {
    if (s.sel) return s.sel;
    return !s.kind && s.variants.length === 1 ? (recoverVendorSel(s.variants[0]) ?? undefined) : undefined;
  }

  toggleFav(id: string): void {
    this.cfg.update((c) => ({ ...c, regex: { ...c.regex, saved: c.regex.saved.map((s) => (s.id === id ? { ...s, fav: !s.fav } : s)) } }));
  }

  deleteSaved(id: string): void {
    const item = this.cfg.config().regex.saved.find((s) => s.id === id);
    if (!item || !confirm(this.i18n.t('regex.saved.deleteConfirm', { name: item.name }))) return;
    this.cfg.update((c) => ({ ...c, regex: { ...c.regex, saved: c.regex.saved.filter((s) => s.id !== id) } }));
  }

  private patchSaved(id: string, change: (s: SavedString) => SavedString): void {
    this.cfg.update((c) => ({ ...c, regex: { ...c.regex, saved: c.regex.saved.map((s) => (s.id === id ? change(s) : s)) } }));
  }

  rename(id: string, name: string): void {
    const n = name.trim().slice(0, MAX_NAME);
    if (n) this.patchSaved(id, (s) => ({ ...s, name: n }));
  }

  // The copy goes right after the original and is not a favourite (the F6 order stays the same).
  duplicate(id: string): void {
    this.cfg.update((c) => {
      const i = c.regex.saved.findIndex((s) => s.id === id);
      if (i < 0) return c;
      const src = c.regex.saved[i];
      const copy: SavedString = { ...src, id: crypto.randomUUID(), name: this.i18n.t('rxl.copyName', { name: src.name }).slice(0, MAX_NAME), fav: false };
      const saved = [...c.regex.saved.slice(0, i + 1), copy, ...c.regex.saved.slice(i + 1)];
      return { ...c, regex: { ...c.regex, saved } };
    });
  }

  // Text changed by hand no longer matches the Create choices, so that search can no longer be opened to edit.
  saveText(e: SavedString, variants: string[]): string {
    const same = JSON.stringify(variants) === JSON.stringify(e.variants);
    const { sel, ...rest } = e;
    const item: SavedString = { ...rest, ...(same && sel ? { sel } : {}), id: e.id || crypto.randomUUID(), name: e.name.trim().slice(0, MAX_NAME), category: e.category.trim().slice(0, MAX_CATEGORY), variants };
    this.cfg.update((c) => {
      const list = c.regex.saved.some((s) => s.id === item.id) ? c.regex.saved.map((s) => (s.id === item.id ? item : s)) : [item, ...c.regex.saved];
      return { ...c, regex: { ...c.regex, saved: list } };
    });
    return item.id;
  }

  // Favourites keep their place in the list, which is the F6 order: `from` goes where `to` is.
  moveFav(from: string, to: string): void {
    if (from === to) return;
    this.cfg.update((c) => {
      const list = [...c.regex.saved];
      const i = list.findIndex((s) => s.id === from);
      if (i < 0) return c;
      const [moved] = list.splice(i, 1);
      const j = list.findIndex((s) => s.id === to);
      list.splice(j < 0 ? list.length : j + (j >= i ? 1 : 0), 0, moved);
      return { ...c, regex: { ...c.regex, saved: list } };
    });
  }

  async exportCollection(): Promise<void> {
    const items = this.cfg.config().regex.saved.map(({ name, category, variants, fav, kind, sel }) => ({ name, category, variants, fav: !!fav, kind, sel }));
    try {
      await bridge.clipboard.write(JSON.stringify({ app: 'guia-do-exilado', kind: 'regex-collection', items }));
      this.flash(this.i18n.t('regex.saved.exported'));
    } catch {
      this.flash(this.i18n.t('regex.copyFail'));
    }
  }

  // Returns false when the text is not a collection; a search already saved (same builder and text) is skipped.
  importCollection(text: string): boolean {
    let items: SavedString[];
    try {
      const o = JSON.parse(text.trim());
      if (o?.kind !== 'regex-collection' || !Array.isArray(o.items)) return this.importFailed();
      items = (o.items as unknown[]).filter(isSavedLike).slice(0, MAX_IMPORT).map(importItem).filter((i) => i.variants.length > 0);
    } catch {
      return this.importFailed();
    }
    if (!items.length) return this.importFailed();
    const sig = (s: SavedString) => `${s.kind ?? ''} ${JSON.stringify(s.variants)}`;
    // Skips searches already saved and repeats inside the collection itself.
    const have = new Set(this.cfg.config().regex.saved.map(sig));
    const fresh: SavedString[] = [];
    for (const item of items) {
      const key = sig(item);
      if (have.has(key)) continue;
      have.add(key);
      fresh.push(item);
    }
    if (fresh.length) this.cfg.update((c) => ({ ...c, regex: { ...c.regex, saved: [...fresh, ...c.regex.saved] } }));
    const skipped = items.length - fresh.length;
    this.flash(skipped ? this.i18n.t('regex.saved.importedSkip', { n: fresh.length, s: skipped }) : this.i18n.t('regex.saved.imported', { n: fresh.length }));
    return true;
  }

  private importFailed(): false {
    this.flash(this.i18n.t('regex.saved.importBad'));
    return false;
  }

  async copy(text: string): Promise<void> {
    // Over the game limit the search would be cut in the middle of a term and match the wrong items.
    if (text.length > this.limit) return this.flash(this.i18n.t('regex.saved.tooLong', { n: this.limit }));
    try {
      await bridge.clipboard.write(text);
      this.flash(this.i18n.t('regex.copied'));
    } catch {
      this.flash(this.i18n.t('regex.copyFail'));
    }
  }

  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  // A new message restarts the time (an older timer does not cut it short).
  flash(msg: string): void {
    this.toast.set(msg);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast.set(''), TOAST_MS);
  }
}

const MOD_KINDS: readonly string[] = ['tablet', 'relic', 'base'];

function isSavedLike(i: unknown): i is SavedString {
  return !!i && typeof (i as SavedString).name === 'string' && Array.isArray((i as SavedString).variants);
}

function importItem(i: SavedString): SavedString {
  const kind = MOD_KINDS.includes(i.kind ?? '') ? i.kind : undefined;
  return {
    id: crypto.randomUUID(),
    name: String(i.name).slice(0, MAX_NAME),
    category: String(i.category ?? '').slice(0, MAX_CATEGORY),
    variants: i.variants.filter((v) => typeof v === 'string').map((v) => v.slice(0, MAX_VARIANT)).slice(0, MAX_VARIANTS),
    fav: !!i.fav,
    kind,
    // The Create choices travel with the search, so it can still be opened to edit after the import.
    sel: cleanSel(i.sel, kind),
  };
}

function libToVendor(sel: LibrarySel): SavedVendorSel {
  return { classes: sel.classes ?? [], options: sel.mods ?? [], modMode: 'any', moveSpeed: sel.moveSpeed ? 10 : 0, minItemLevel: 0, maxReqLevel: 0 };
}
