import { Injectable, signal } from '@angular/core';
import { mergeModData, type RegexModData } from './mod-regex';
import { type ModKind, type ModSelection, type RegexCategory, emptySelection, pruneSelection, selectionFromSaved } from './mod-selection';
import type { SavedModSel } from '../background/models';

export type { ModKind, ModSelection, RegexCategory } from './mod-selection';
export { emptySelection, selectionFromSaved } from './mod-selection';

@Injectable({ providedIn: 'root' })
export class ModRegexStore {
  readonly category = signal<RegexCategory>('vendor');
  readonly selections = signal<Record<ModKind, ModSelection>>({ tablet: emptySelection(), relic: emptySelection(), base: emptySelection() });

  private readonly files = signal<Record<string, RegexModData>>({});
  private readonly loading = new Set<string>();
  // Retried only when the player asks.
  private readonly errors = signal<ReadonlySet<string>>(new Set());

  readonly fromSaved = signal<{ kind: ModKind; id: string; name: string } | null>(null);
  // Saving again with other choices makes a new search instead of replacing it.
  justSavedId: string | null = null;

  openSaved(kind: ModKind, sel: SavedModSel, from: { id: string; name: string }): void {
    this.selections.update((s) => ({ ...s, [kind]: selectionFromSaved(sel) }));
    this.fromSaved.set({ kind, ...from });
    this.justSavedId = null;
    this.category.set(kind);
  }

  patch(kind: ModKind, p: Partial<ModSelection>): void {
    this.selections.update((s) => ({ ...s, [kind]: { ...s[kind], ...p } }));
  }

  pruneToTypes(kind: ModKind, possibleKeys: Iterable<string>): void {
    const cur = this.selections()[kind];
    const next = pruneSelection(cur, possibleKeys);
    if (next !== cur) this.patch(kind, next);
  }

  // Off → wanted → avoided → off.
  cycleMod(kind: ModKind, key: string): void {
    const s = this.selections()[kind];
    const mods = { ...s.mods };
    if (key in mods) {
      delete mods[key];
      this.patch(kind, { mods, avoid: [...s.avoid.filter((k) => k !== key), key] });
    } else if (s.avoid.includes(key)) {
      this.patch(kind, { avoid: s.avoid.filter((k) => k !== key) });
    } else {
      this.patch(kind, { mods: { ...mods, [key]: 0 }, avoid: s.avoid.filter((k) => k !== key) });
    }
  }

  // For code outside a reactive context (the trade service): resolves once the file is in, null if it failed.
  async need(id: string): Promise<RegexModData | null> {
    const hit = this.files()[id];
    if (hit) return hit;
    this.pending[id] ??= this.load(id).finally(() => delete this.pending[id]);
    await this.pending[id];
    return this.files()[id] ?? null;
  }

  private readonly pending: Record<string, Promise<void>> = {};

  data(id: string): RegexModData | null {
    const hit = this.files()[id];
    if (!hit && !this.errors().has(id) && !this.loading.has(id)) {
      this.loading.add(id);
      // Outside the current reactive context: this method is read inside computed signals.
      queueMicrotask(() => void this.need(id));
    }
    return hit ?? null;
  }

  // Every class's data on top of `own`'s; null while any is loading or failed.
  merged(own: string, ids: readonly string[]): RegexModData | null {
    const list = ids.map((id) => this.data(id));
    const first = this.data(own);
    // A missing class would leave its lines out of the token check, so nothing is shown until all load.
    if (!first || list.some((d) => !d)) return null;
    return mergeModData(first, list as RegexModData[]);
  }

  failed(id: string): boolean {
    return this.errors().has(id);
  }

  retry(id: string): void {
    this.errors.update((e) => new Set([...e].filter((x) => x !== id)));
  }

  private async load(id: string): Promise<void> {
    try {
      // The id can come from an imported collection: only a plain file name is fetched.
      if (!/^[a-z0-9_-]+$/i.test(id)) throw new Error('invalid id');
      const res = await fetch(`data/regex/${id}.json`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as RegexModData;
      this.files.update((f) => ({ ...f, [id]: data }));
      if (this.errors().has(id)) this.retry(id);
    } catch {
      this.errors.update((e) => new Set([...e, id]));
    } finally {
      this.loading.delete(id);
    }
  }
}
