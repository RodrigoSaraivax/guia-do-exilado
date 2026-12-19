import { Injectable, computed, inject, signal } from '@angular/core';
import { DataService } from '../background/data.service';
import { I18n } from '../i18n/i18n';
import { parseItem } from '../../parser/item-parser';
import { CraftDataService } from './craft-data.service';
import { canImport, importCandidates, importItem } from './craft-import';
import { CURRENCIES, FLUXES, alloyMaterials, boneMaterials, defaultSockets, essenceMaterials, essenceType, modText, rareCap, sideMax, socketMaterials, tierMap, tierOf, whyNot } from './craft-engine';
import type { CraftClassData, CraftItem, CraftMod, CraftRow, Material, Omen } from './craft-types';

export interface Step {
  item: CraftItem;
  used: Record<string, number>;
  label: string;
}

export interface Group {
  key: string;
  list: Material[];
}

interface ModView {
  uid: number;
  text: string;
  tier: number;
  name: string;
  fractured: boolean;
  unrevealed: boolean;
  origin: 'explicit' | 'essence' | 'desecrated';
  lord: string;
}

export const DEFAULT_SLUG = 'Bows';

export const MAX_HISTORY = 200;

const TIER_ORDER: Record<Material['tier'], number> = { lesser: 0, normal: 1, greater: 2, perfect: 3, corrupted: 4, alloy: 5 };

// Options rolled for one item (`for`), rerolled at most once by Abyssal Echoes.
export interface Reveal {
  opts: CraftRow[];
  rerolled: boolean;
  for: CraftItem;
}

@Injectable()
export class CraftState {
  private readonly cd = inject(CraftDataService);
  private readonly i18n = inject(I18n);
  private readonly game = inject(DataService);

  readonly slug = signal(DEFAULT_SLUG);
  readonly data = signal<CraftClassData | null>(null);
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly baseName = signal('');
  readonly ilvl = signal(82);
  readonly item = signal<CraftItem | null>(null);
  readonly matQuery = signal('');

  readonly matTab = signal<string>(CraftState.loadPref('gde.craft.tab', 'currencies'));
  readonly onlyUsable = signal(CraftState.loadPref('gde.craft.usable', '') === '1');

  private static loadPref(key: string, def: string): string {
    try {
      return localStorage.getItem(key) ?? def;
    } catch {
      return def;
    }
  }

  savePref(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* no storage: only holds for this session */
    }
  }

  readonly sel = signal<Material | null>(null);

  // Several at once, as long as they serve the same currency.
  readonly omens = signal<Omen[]>([]);

  readonly keepOmens = signal(false);

  readonly repeat = signal(1);

  readonly overMats = signal(false);
  readonly hover = signal<Material | null>(null);

  readonly hoverOmen = signal<Omen | null>(null);

  readonly history = signal<Step[]>([]);
  readonly used = signal<Record<string, number>>({});
  readonly usedOpen = signal(false);
  readonly toast = signal<{ text: string; kind: 'ok' | 'err' } | null>(null);
  readonly shake = signal(false);
  readonly flash = signal<Set<number>>(new Set());
  readonly query = signal('');
  readonly open = signal<Set<string>>(new Set());

  readonly revealing = signal<Reveal | null>(null);
  // Only open while the item is the one it was rolled for.
  readonly openReveal = computed(() => {
    const r = this.revealing();
    return r && r.for === this.item() ? r : null;
  });

  mx = -100;
  my = -100;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private flashTimer: ReturnType<typeof setTimeout> | null = null;
  // A slower answer for an older class choice is ignored.
  private classReq = 0;

  gt(key: string): string {
    return this.game.term(key);
  }

  readonly lang = computed<'en' | 'pt'>(() => (this.game.namesMode() === 'pt' ? 'pt' : 'en'));
  readonly tm = computed(() => (this.data() ? tierMap(this.data()!) : new Map<string, number>()));

  static group(list: Material[], keyOf: (m: Material) => string): Group[] {
    const out: Group[] = [];
    for (const m of list) {
      const key = keyOf(m);
      let g = out.find((x) => x.key === key);
      if (!g) out.push((g = { key, list: [] }));
      g.list.push(m);
    }
    for (const g of out) g.list.sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier]);
    return out;
  }

  readonly essenceMats = computed(() => (this.data() ? essenceMaterials(this.data()!) : []));
  readonly alloyMats = computed(() => (this.data() ? alloyMaterials(this.data()!) : []));
  readonly bones = computed(() => (this.data() ? boneMaterials(this.data()!) : []));
  readonly socketMats = computed(() => (this.data() ? socketMaterials(this.data()!) : []));

  readonly allMats = computed(() => [...CURRENCIES, ...this.essenceMats(), ...this.alloyMats(), ...this.bones(), ...FLUXES, ...this.socketMats()]);

  readonly blocked = computed(() => {
    const it = this.item();
    const d = this.data();
    const out = new Map<string, string>();
    if (!it || !d) return out;
    for (const m of this.allMats()) {
      const w = whyNot(it, d, m, []);
      if (w) out.set(m.id, this.i18n.t(w.key, w.params));
    }
    return out;
  });

  readonly view = computed(() => {
    const it = this.item();
    if (!it) return null;
    const tm = this.tm();
    const lang = this.lang();
    const toView = (m: CraftMod): ModView => ({
      uid: m.uid,
      text: modText(m, lang),
      tier: tierOf(tm, m.row),
      name: m.row.name ? m.row.name[lang] : '',
      fractured: m.fractured,
      unrevealed: !!m.unrevealed,
      origin: m.src,
      lord: m.row.lord ?? '',
    });
    const pre = it.mods.filter((m) => m.row.gen === 1).map(toView);
    const suf = it.mods.filter((m) => m.row.gen === 2).map(toView);
    const maxPre = sideMax(it, 1);
    const maxSuf = sideMax(it, 2);
    const base = lang === 'pt' ? it.base.pt : it.base.name;
    const name = it.rarity === 'magic' ? [pre[0]?.name, base, suf[0]?.name].filter(Boolean).join(' ') : base;
    return {
      name,
      base,
      img: it.base.img,
      rarity: it.rarity,
      props: (lang === 'pt' ? it.base.ptProps : it.base.props).filter((p) => !/Movement Speed/i.test(p)),
      req: it.base.req,
      implicit: (lang === 'pt' ? it.base.ptImplicit : it.base.implicit).filter((l) => !/hidden/i.test(l)),
      pre,
      suf,
      freePre: Math.max(0, maxPre - pre.length),
      freeSuf: Math.max(0, maxSuf - suf.length),
      maxPre,
      maxSuf,
      slotsPre: Math.max(3, maxPre),
      slotsSuf: Math.max(3, maxSuf),
      ilvl: it.ilvl,
      corrupted: !!it.corrupted,
      sanctified: !!it.sanctified,
      sockets: Array.from({ length: it.sockets }, (_, i) => ({ i, rune: it.socketed[i] ?? null })),
    };
  });

  restored = false;

  async pickClass(slug: string): Promise<void> {
    const req = ++this.classReq;
    this.loading.set(true);
    this.failed.set(false);
    try {
      const d = await this.cd.loadClass(slug);
      if (req !== this.classReq) return;
      this.slug.set(slug);
      this.data.set(d);
      const best = [...d.bases].sort((a, b) => b.lvl - a.lvl)[0];
      this.baseName.set(best?.name ?? '');
      this.resetItem();
    } catch {
      if (req === this.classReq) this.failed.set(true);
    } finally {
      if (req === this.classReq) this.loading.set(false);
    }
  }

  async importText(raw: string): Promise<boolean> {
    const p = parseItem(raw);
    await this.cd.loadIndex();
    const classes = this.cd.index()?.classes ?? [];
    if (!p || !canImport(p)) {
      this.say(this.i18n.t('craft.import.fail'), 'err');
      return false;
    }
    for (const slug of importCandidates(p, classes)) {
      const d = await this.cd.loadClass(slug).catch(() => null);
      const r = d && importItem(p, d);
      if (!d || !r) continue;
      this.classReq++;
      this.slug.set(slug);
      this.data.set(d);
      this.baseName.set(r.item.base.name);
      this.ilvl.set(r.item.ilvl);
      this.resetItem();
      this.item.set(r.item);
      this.say(r.missed ? this.i18n.t('craft.import.missed', { n: r.missed }) : this.i18n.t('craft.import.ok'), r.missed ? 'err' : 'ok');
      return true;
    }
    this.say(this.i18n.t('craft.import.fail'), 'err');
    return false;
  }

  resetItem(): void {
    const d = this.data();
    if (!d) return;
    const base = d.bases.find((b) => b.name === this.baseName()) ?? d.bases[0];
    this.item.set(base ? { slug: d.slug, base, ilvl: this.ilvl(), rarity: 'normal', mods: [], sockets: defaultSockets(d), socketed: [], cap: rareCap(d) } : null);
    this.history.set([]);
    this.used.set({});
    this.sel.set(null);
    this.omens.set([]);
    this.toast.set(null);
    this.open.set(new Set());
    this.revealing.set(null);
  }

  icon(name: string): string {
    this.cd.info();
    return this.cd.iconOf(name);
  }

  matIcon(m: Material): string {
    this.cd.info();
    return this.cd.iconAny([m.name, essenceType(m.name)]);
  }

  iconAny(names: string[]): string {
    this.cd.info();
    return this.cd.iconAny(names);
  }

  shown(name: string): string {
    return this.game.gameName(name, 'items');
  }

  tierLabel(m: Material): string {
    if (m.action === 'desecrate') return this.shown(m.name).split(' ')[0];
    return this.i18n.t('craft.tierName.' + m.tier);
  }

  fmt(n: number): string {
    // Tiny prices keep two significant digits so they never show as 0 (same as the Economy tab).
    if (n > 0 && n < 0.01) return n.toLocaleString(this.i18n.locale(), { maximumSignificantDigits: 2 });
    const r = n >= 100 ? Math.round(n) : n >= 10 ? Math.round(n * 10) / 10 : Math.round(n * 100) / 100;
    return r.toLocaleString(this.i18n.locale());
  }

  closeReveal(): void {
    this.revealing.set(null);
  }

  lordName(l: string): string {
    return l ? l.charAt(0).toUpperCase() + l.slice(1) : '';
  }

  undo(): void {
    this.undoTo(this.history().length - 1);
  }

  // Item level field included.
  undoTo(i: number): void {
    const h = this.history();
    const st = h[i];
    if (!st) return;
    this.history.set(h.slice(0, i));
    this.item.set(st.item);
    this.ilvl.set(st.item.ilvl);
    this.used.set(st.used);
    this.flashUids(new Set());
    this.toast.set(null);
    this.revealing.set(null);
  }

  cancel(): void {
    this.sel.set(null);
  }

  flashUids(ids: Set<number>): void {
    this.flash.set(ids);
    if (this.flashTimer) clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => this.flash.set(new Set()), 1400);
  }

  say(text: string, kind: 'ok' | 'err'): void {
    this.toast.set({ text, kind });
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast.set(null), kind === 'err' ? 4500 : 6000);
  }

  matDesc(m: Material): string {
    const lang = this.lang();
    switch (m.action) {
      case 'essence': {
        const key = m.tier === 'alloy' ? 'craft.desc.alloy' : m.tier === 'perfect' || m.tier === 'corrupted' ? 'craft.desc.essencePerfect' : 'craft.desc.essence';
        return this.i18n.t(key) + (m.row ? ' ' + this.rowText(m.row) : '');
      }
      case 'desecrate':
        return this.i18n.t(m.altered ? 'craft.desc.altered' : 'craft.desc.desecrate') + (m.maxIlvl ? ' ' + this.i18n.t('craft.maxIlvl', { n: m.maxIlvl }) : '');
      case 'flux':
        return this.i18n.t('craft.desc.' + m.id.replace(':', '.'));
      case 'socket': {
        const s = m.socket!;
        return this.i18n.t('craft.desc.socket') + ' ' + (lang === 'pt' && s.pt ? s.pt : s.en);
      }
      default:
        return this.i18n.t('craft.desc.' + m.action);
    }
  }

  omenDesc(o: Omen): string {
    return this.i18n.t('craft.desc.omen', { effect: this.i18n.t('craft.omenFx.' + o.effect) });
  }

  priceOf(name: string): string {
    const ex = this.cd.info1(name)?.ex;
    return ex == null ? this.i18n.t('craft.noPrice') : this.fmt(ex) + ' ex';
  }

  rowText(row: CraftMod['row']): string {
    return (this.lang() === 'pt' && row.pt ? row.pt : row.en).replace(/\(([^)—]*)—([^)]*)\)/g, '$1–$2');
  }
}
