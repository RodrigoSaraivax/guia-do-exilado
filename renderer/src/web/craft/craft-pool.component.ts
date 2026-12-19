import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { addManual, chaosPoolItem, desecratedGroups, essenceType, genericText, modText, poolGroups, sideMax, sideOf, tierOf, variantOf } from './craft-engine';
import type { PoolGroup } from './craft-engine';
import type { CraftRow, Material, Rarity } from './craft-types';
import { CraftState, MAX_HISTORY } from './craft.state';

// Icon per modifier tag (PoE2DB tags), most specific first; the filter buttons use the same list.
const TAG_ICONS: { id: string; icon: string; tags: string[] }[] = [
  { id: 'fire', icon: 'flame', tags: ['fire'] },
  { id: 'cold', icon: 'snowflake', tags: ['cold'] },
  { id: 'lightning', icon: 'bolt', tags: ['lightning'] },
  { id: 'chaos', icon: 'skull', tags: ['chaos'] },
  { id: 'physical', icon: 'sword', tags: ['physical'] },
  { id: 'life', icon: 'heart', tags: ['life'] },
  { id: 'mana', icon: 'drop', tags: ['mana'] },
  { id: 'defence', icon: 'shield', tags: ['armour', 'evasion', 'energy_shield'] },
  { id: 'resistance', icon: 'globe', tags: ['resistance'] },
  { id: 'critical', icon: 'target', tags: ['critical'] },
  { id: 'speed', icon: 'clock', tags: ['speed'] },
  { id: 'attribute', icon: 'dumbbell', tags: ['attribute'] },
  { id: 'caster', icon: 'spark', tags: ['caster', 'gem'] },
  { id: 'attack', icon: 'swords', tags: ['attack'] },
  { id: 'minion', icon: 'users', tags: ['minion'] },
];

interface PoolRow {
  g: PoolGroup;
  key: string;
  icon: string;
  tone: string;
  name: string;
  more: string[];
  tiers: { n: number; on: boolean }[];
  itemTier: number;
  unknown: boolean;
  bar: number;
  lines: { title: string; rows: PoolGroup['rows'] }[];
  lords: string[];
  // PoE2DB-style badges: tag names, tier count, top tier level, family weight.
  tags: string[];
  top: number;
  canRoll: number;
}

interface PoolSide {
  gen: 1 | 2;
  used: number;
  max: number;
  rows: PoolRow[];
}

type SectionId = 'base' | 'desecrated' | 'essence' | 'alloy' | 'other';

@Component({
  selector: 'app-craft-pool',
  host: { style: 'display: contents' },
  imports: [TPipe, IconComponent, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './craft-pool.component.html',
  styleUrls: ['./shared.scss', './craft-pool.component.scss'],
})
export class CraftPoolComponent {
  protected readonly i18n = inject(I18n);
  protected readonly state = inject(CraftState);
  protected readonly tag = signal('');

  protected readonly pool = computed(() => {
    const it = this.state.item();
    const d = this.state.data();
    if (!it || !d) return { groups: [], totalWeight: 0 };
    const m = this.state.sel();
    const os = this.state.omens();
    const adds = !m || ['transmute', 'augment', 'regal', 'alchemy', 'chaos', 'exalt'].includes(m.action);
    let rarity: Rarity = it.rarity;
    if (rarity === 'normal') rarity = m?.action === 'alchemy' ? 'rare' : 'magic';
    else if (rarity === 'magic' && m?.action === 'regal') rarity = 'rare';
    const side = adds && m && os.length && os.every((o) => o.actions.includes(m.action)) ? sideOf(os) : undefined;
    // Chaos: the omen picks the side that loses a modifier; the new one can land on either side.
    if (m?.action === 'chaos') return poolGroups(chaosPoolItem(it, side), d, { minLvl: m.minLvl ?? 0, rarity });
    return poolGroups(it, d, { minLvl: adds ? (m?.minLvl ?? 0) : 0, side, rarity });
  });

  protected readonly poolShown = computed(() => this.pool().groups.filter((g) => this.matches(g, true)));

  protected readonly tagList = computed(() => {
    const d = this.state.data();
    const have = new Set((d?.mods ?? []).flatMap((r) => r.tags));
    return TAG_ICONS.filter((t) => t.tags.some((x) => have.has(x)));
  });

  private readonly bodyEl = viewChild<ElementRef<HTMLElement>>('body');
  protected readonly active = signal<SectionId>('base');

  private matches(g: PoolGroup, tagFilter: boolean): boolean {
    const q = this.state.query().trim().toLowerCase();
    const tag = tagFilter ? TAG_ICONS.find((t) => t.id === this.tag()) : undefined;
    const hit = (r: CraftRow): boolean => genericText(r, this.state.lang()).toLowerCase().includes(q) || genericText(r, 'en').toLowerCase().includes(q);
    return (!q || g.lines.some((l) => hit(l.row))) && (!tag || g.rows.some((r) => r.row.tags.some((t) => tag.tags.includes(t))));
  }

  // Version A rows: one line per family, tiers as chips, chance with a bar; families on the item go last.
  private buildSides(groups: PoolGroup[], prefix: string): PoolSide[] {
    const it = this.state.item();
    const tm = this.state.tm();
    const lang = this.state.lang();
    const top = Math.max(...groups.map((g) => g.chance), 0.0001);
    const toRow = (g: PoolGroup): PoolRow => {
      const tags = new Set(g.rows.flatMap((r) => r.row.tags));
      const ic = TAG_ICONS.find((t) => t.tags.some((x) => tags.has(x)));
      const byTier = new Map<number, boolean>();
      for (const r of g.rows) {
        const n = tierOf(tm, r.row);
        byTier.set(n, (byTier.get(n) ?? false) || r.chance > 0);
      }
      const onItem = it?.mods.find((m) => m.row.fam === g.fam);
      const order = g.lines.map((l) => variantOf(l.row));
      return {
        g,
        key: prefix + g.fam + '|' + g.gen,
        icon: ic?.icon ?? 'diamond',
        tone: ic?.id ?? '',
        name: genericText(g.lines[0].row, lang),
        more: g.lines.slice(1).map((l) => genericText(l.row, lang)),
        tiers: [...byTier].sort((a, b) => a[0] - b[0]).map(([n, on]) => ({ n, on })),
        itemTier: onItem ? tierOf(tm, onItem.row) : 0,
        unknown: g.rows.some((r) => r.row.unk),
        bar: g.chance / top,
        lines: order.map((v, i) => ({ title: g.lines.length > 1 ? genericText(g.lines[i].row, lang) : '', rows: g.rows.filter((r) => variantOf(r.row) === v) })),
        lords: [...new Set(g.rows.map((r) => r.row.lord).filter((l): l is string => !!l))],
        tags: [...tags].filter((t) => t !== 'damage').slice(0, 3),
        top: Math.max(...g.rows.map((r) => r.row.lvl)),
        canRoll: [...byTier.values()].filter(Boolean).length,
      };
    };
    return ([1, 2] as const)
      .map((gen) => {
        const rows = groups.filter((g) => g.gen === gen).map(toRow);
        return {
          gen,
          used: it ? it.mods.filter((m) => m.row.gen === gen).length : 0,
          max: it ? sideMax(it, gen, it.rarity === 'normal' ? 'rare' : it.rarity) : 0,
          rows: [...rows.filter((r) => !r.g.onItem), ...rows.filter((r) => r.g.onItem)],
        };
      });
  }

  protected readonly sides = computed(() => this.buildSides(this.poolShown(), ''));

  protected readonly desSides = computed(() => {
    const it = this.state.item();
    const d = this.state.data();
    if (!it || !d) return [];
    return this.buildSides(desecratedGroups(it, d).filter((g) => this.matches(g, true)), 'd:');
  });

  protected readonly sections = computed(() => {
    const out: { id: SectionId; label: string; icon: string }[] = [{ id: 'base', label: this.i18n.t('craft.origin.base'), icon: '' }];
    if (this.desSides().some((x) => x.rows.length)) out.push({ id: 'desecrated', label: this.state.gt('craft.desecratedPl'), icon: this.boneIcon() });
    if (this.essenceList().length) out.push({ id: 'essence', label: this.state.gt('craft.essences'), icon: this.state.iconAny(this.essenceList()[0].icons) });
    if (this.alloyList().length) out.push({ id: 'alloy', label: this.state.gt('craft.alloys'), icon: this.state.iconAny(this.alloyList()[0].icons) });
    if (this.otherList().length) out.push({ id: 'other', label: this.i18n.t('craft.origin.other'), icon: '' });
    return out;
  });

  // The buttons jump inside one list instead of switching views.
  protected jump(id: SectionId): void {
    const body = this.bodyEl()?.nativeElement;
    const el = body?.querySelector<HTMLElement>(`[data-sec="${id}"]`);
    if (!body || !el) return;
    this.jumping = id;
    clearTimeout(this.jumpTimer);
    this.jumpTimer = setTimeout(() => (this.jumping = null), 1200);
    body.scrollTo({ top: el.offsetTop, behavior: 'smooth' });
    this.active.set(id);
  }

  // While a jump scrolls, the clicked button stays lit; a short last section never reaches the top, so the bottom counts as it.
  private jumping: SectionId | null = null;
  private jumpTimer?: ReturnType<typeof setTimeout>;

  protected onScroll(): void {
    const body = this.bodyEl()?.nativeElement;
    if (!body) return;
    const secs = Array.from(body.querySelectorAll<HTMLElement>('[data-sec]'));
    const atEnd = body.scrollTop + body.clientHeight >= body.scrollHeight - 2;
    let cur: SectionId = 'base';
    for (const el of secs) {
      if (el.offsetTop <= body.scrollTop + 8) cur = el.dataset['sec'] as SectionId;
    }
    if (this.jumping) {
      if (cur !== this.jumping && !atEnd) return;
      cur = this.jumping;
      this.jumping = null;
    } else if (atEnd && secs.length) cur = secs[secs.length - 1].dataset['sec'] as SectionId;
    if (cur !== this.active()) this.active.set(cur);
  }

  // What the material and omens in hand change, as short chips.
  protected readonly limits = computed(() => {
    const m = this.state.sel();
    if (!m) return null;
    const os = this.state.omens().filter((o) => o.actions.includes(m.action));
    const side = sideOf(os);
    return { mat: m, omens: os, min: m.minLvl, side };
  });

  protected pickTag(id: string): void {
    this.tag.set(this.tag() === id ? '' : id);
  }

  private originOf(mats: Material[]) {
    const q = this.state.query().trim().toLowerCase();
    return CraftState.group(mats, (m) => essenceType(m.name))
      .map((g) => ({
        type: g.key,
        name: this.state.shown(essenceType(g.list[0].name)),
        icons: g.list.map((m) => m.name),
        rows: g.list.map((m) => ({ id: m.id, row: m.row!, label: this.state.tierLabel(m) })),
      }))
      .map((g) => ({ ...g, pre: g.rows.filter((r) => r.row.gen === 1), suf: g.rows.filter((r) => r.row.gen === 2) }))
      .filter((g) => (!q || g.name.toLowerCase().includes(q) || g.rows.some((r) => this.state.rowText(r.row).toLowerCase().includes(q))));
  }

  protected readonly essenceList = computed(() => this.originOf(this.state.essenceMats()));
  protected readonly alloyList = computed(() => this.originOf(this.state.alloyMats()));

  protected readonly otherList = computed(() => {
    const d = this.state.data();
    if (!d) return [];
    const q = this.state.query().trim().toLowerCase();
    return (d.sources ?? []).map((s) => {
      const fams = new Map<string, { key: string; gen: number; text: string; row: CraftRow }>();
      for (const r of s.rows) {
        const k = r.fam + '|' + r.gen;
        if (!fams.has(k)) fams.set(k, { key: k, gen: r.gen, text: genericText(r, this.state.lang()), row: r });
      }
      const rows = [...fams.values()].filter((g) => !q || g.text.toLowerCase().includes(q)).sort((a, b) => a.gen - b.gen || a.text.localeCompare(b.text));
      return { id: s.id, title: s.title[this.state.lang()] || s.title.en, rows };
    }).filter((s) => s.rows.length);
  });

  protected toggleGroup(key: string): void {
    this.state.open.update((s) => {
      const n = new Set(s);
      if (!n.delete(key)) n.add(key);
      return n;
    });
  }

  protected readonly fracIcon = computed(() => this.state.icon('Fracturing Orb'));
  protected readonly boneIcon = computed(() => this.state.icon(this.state.bones()[1]?.name ?? this.state.bones()[0]?.name ?? ''));

  protected addToItem(row: CraftRow, as: 'normal' | 'fractured' | 'desecrated' = 'normal'): void {
    const it = this.state.item();
    if (!it) return;
    const res = addManual(it, row, Math.random, as);
    if (!res.ok) {
      this.state.say(this.i18n.t('craft.blocked', { why: this.i18n.t(res.key, res.params) }), 'err');
      return;
    }
    this.state.history.update((h) => [...h.slice(-(MAX_HISTORY - 1)), { item: it, used: this.state.used(), label: 'manual' }]);
    this.state.item.set(res.item);
    this.state.flashUids(new Set(res.added.map((m) => m.uid)));
    this.state.say(this.i18n.t('craft.manualAdded', { mod: modText(res.added[0], this.state.lang()) }), 'ok');
  }


  protected pct(x: number): string {
    return (x * 100).toLocaleString(this.i18n.locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
  }

  protected tierNo(row: { fam: string; gen: 1 | 2; lvl: number }): number {
    return tierOf(this.state.tm(), row as never);
  }

  protected canAdd(row: CraftRow, onItem: boolean): boolean {
    const it = this.state.item();
    return !!it && !onItem && !it.corrupted && !it.sanctified && row.lvl <= it.ilvl;
  }
}
