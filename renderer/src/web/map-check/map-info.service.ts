import { Injectable, computed, inject } from '@angular/core';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { I18n } from '../i18n/i18n';
import type { ParsedItem } from '../../parser/item-parser';
import { MapInfo, parseMap } from '../../parser/map-parser';
import { MAP_MOD_DEFAULT_RANKS, MAP_MOD_LABELS, MAP_PROP_MODS } from './map-mods-pt';
import { MAP_PROPS, MapSearch, atLeastNum, buildMapSearch, buildMapTokens } from './map-regex';

const RANK_COUNT = 5;

// 0 = none, 1 = caution (rating 2), 2 = dangerous (3), 3 = avoid (4); rating 1 (easy) counts as none.
export function skullsOf(rank: number): number {
  return rank >= 2 ? Math.min(3, rank - 1) : 0;
}
export function rankOfSkulls(skulls: number): number {
  return skulls > 0 ? skulls + 1 : 0;
}

const DEFAULT_RISK_PROFILE = 'Padrão';

@Injectable({ providedIn: 'root' })
export class MapInfoService {
  private cfg = inject(ConfigService);
  private data = inject(DataService);
  private i18n = inject(I18n);

  // In Portuguese there is no official text for every mod yet, so it uses the short pt-BR label.
  label(id: string): string {
    if (this.data.namesMode() === 'en') {
      const def = this.data.mapMods().find((m) => m.id === id);
      if (def?.prop) return MAP_PROPS.find((p) => p.key === def.prop)?.label ?? id;
      return def?.patterns[0]?.join(' / ') ?? (id === '000' ? 'Unknown modifiers' : id);
    }
    return MAP_MOD_LABELS[id] ?? id;
  }

  rank(id: string): number {
    const custom = this.cfg.config().mapInfo.ranks[id];
    return custom ?? MAP_MOD_DEFAULT_RANKS[id] ?? 0;
  }

  isHidden(id: string): boolean {
    return !!this.cfg.config().mapInfo.hidden[id];
  }

  setRank(id: string, rank: number): void {
    this.cfg.update((c) => ({ ...c, mapInfo: { ...c.mapInfo, ranks: { ...c.mapInfo.ranks, [id]: rank } } }));
  }

  cycleRank(id: string): void {
    this.setRank(id, (this.rank(id) + 1) % RANK_COUNT);
  }

  setHidden(id: string, hidden: boolean): void {
    this.cfg.update((c) => ({ ...c, mapInfo: { ...c.mapInfo, hidden: { ...c.mapInfo.hidden, [id]: hidden } } }));
  }

  resetAll(): void {
    this.cfg.update((c) => ({ ...c, mapInfo: { ...c.mapInfo, ranks: {}, hidden: {} } }));
  }

  readonly activeProfileLabel = computed(() => {
    const name = this.cfg.config().mapInfo.profile || DEFAULT_RISK_PROFILE;
    return name === DEFAULT_RISK_PROFILE ? this.i18n.t('map.profile.default') : name;
  });

  readonly profileNames = computed(() => {
    const mi = this.cfg.config().mapInfo;
    const cur = mi.profile || 'Padrão';
    return [cur, ...Object.keys(mi.profiles ?? {}).filter((n) => n !== cur)].sort((a, b) => a.localeCompare(b));
  });

  switchProfile(name: string): void {
    this.cfg.update((c) => {
      const mi = c.mapInfo;
      if (name === mi.profile) return c;
      const profiles = { ...(mi.profiles ?? {}), [mi.profile || 'Padrão']: { ranks: mi.ranks, hidden: mi.hidden } };
      const next = profiles[name] ?? { ranks: {}, hidden: {} };
      delete profiles[name];
      return { ...c, mapInfo: { ...mi, profile: name, profiles, ranks: next.ranks, hidden: next.hidden } };
    });
  }

  createProfile(name: string): void {
    name = name.trim();
    if (!name || this.profileNames().includes(name)) return;
    this.cfg.update((c) => {
      const mi = c.mapInfo;
      const profiles = { ...(mi.profiles ?? {}), [mi.profile || 'Padrão']: { ranks: mi.ranks, hidden: mi.hidden } };
      return { ...c, mapInfo: { ...mi, profile: name, profiles } };
    });
  }

  // At least one always remains.
  deleteProfile(): void {
    const others = this.profileNames().filter((n) => n !== this.cfg.config().mapInfo.profile);
    if (!others.length) return;
    this.cfg.update((c) => {
      const mi = c.mapInfo;
      const profiles = { ...(mi.profiles ?? {}) };
      const next = profiles[others[0]];
      delete profiles[others[0]];
      return { ...c, mapInfo: { ...mi, profile: others[0], profiles, ranks: next.ranks, hidden: next.hidden } };
    });
  }

  renameProfile(from: string, to: string): void {
    to = to.trim().slice(0, 40);
    if (!to || to === from || this.profileNames().includes(to)) return;
    this.cfg.update((c) => {
      const mi = c.mapInfo;
      if ((mi.profile || 'Padrão') === from) return { ...c, mapInfo: { ...mi, profile: to } };
      const profiles = { ...(mi.profiles ?? {}) };
      if (!profiles[from]) return c;
      profiles[to] = profiles[from];
      delete profiles[from];
      return { ...c, mapInfo: { ...mi, profiles } };
    });
  }

  deleteProfileNamed(name: string): void {
    if (this.profileNames().length < 2) return;
    if ((this.cfg.config().mapInfo.profile || 'Padrão') === name) return this.deleteProfile();
    this.cfg.update((c) => {
      const profiles = { ...(c.mapInfo.profiles ?? {}) };
      delete profiles[name];
      return { ...c, mapInfo: { ...c.mapInfo, profiles } };
    });
  }

  renameFarm(from: string, to: string): void {
    to = to.trim().slice(0, 40);
    if (!to || to === from || this.farmNames().includes(to)) return;
    this.cfg.update((c) => {
      const mi = c.mapInfo;
      if ((mi.farmProfile || 'Currency') === from) return { ...c, mapInfo: { ...mi, farmProfile: to } };
      const farmProfiles = { ...(mi.farmProfiles ?? {}) };
      if (!farmProfiles[from]) return c;
      farmProfiles[to] = farmProfiles[from];
      delete farmProfiles[from];
      return { ...c, mapInfo: { ...mi, farmProfiles } };
    });
  }

  deleteFarmNamed(name: string): void {
    if (this.farmNames().length < 2) return;
    if ((this.cfg.config().mapInfo.farmProfile || 'Currency') === name) return this.deleteFarm();
    this.cfg.update((c) => {
      const farmProfiles = { ...(c.mapInfo.farmProfiles ?? {}) };
      delete farmProfiles[name];
      return { ...c, mapInfo: { ...c.mapInfo, farmProfiles } };
    });
  }

  exportProfile(): string {
    const mi = this.cfg.config().mapInfo;
    return JSON.stringify({ app: 'guia-do-exilado', kind: 'map-profile', name: mi.profile, ranks: mi.ranks, hidden: mi.hidden });
  }

  importProfile(text: string): string {
    try {
      const o = JSON.parse(text.trim());
      if (o?.kind !== 'map-profile' || typeof o.ranks !== 'object') return '';
      const clean = (r: Record<string, unknown>, ok: (v: unknown) => boolean) =>
        Object.fromEntries(Object.entries(r ?? {}).filter(([k, v]) => /^\d{3}$/.test(k) && ok(v)));
      const ranks = clean(o.ranks, (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < RANK_COUNT) as Record<string, number>;
      const hidden = clean(o.hidden, (v) => typeof v === 'boolean') as Record<string, boolean>;
      let name = String(o.name || this.i18n.t('map.importedName')).slice(0, 40);
      while (this.profileNames().includes(name)) name += ' (2)';
      this.cfg.update((c) => {
        const mi = c.mapInfo;
        const profiles = { ...(mi.profiles ?? {}), [mi.profile || 'Padrão']: { ranks: mi.ranks, hidden: mi.hidden } };
        return { ...c, mapInfo: { ...mi, profile: name, profiles, ranks, hidden } };
      });
      return name;
    } catch {
      return '';
    }
  }

  // Client language: the search compares with the text the game shows.
  private readonly tokens = computed(() => buildMapTokens(this.data.mapMods(), this.data.namesMode()));

  searchBy(o: { avoid: boolean; avoidSkulls: number; find: boolean; minStars: number; all: boolean; round?: boolean }): MapSearch {
    const mods = this.data.mapMods().filter((m) => m.id !== '000' && !m.legacy);
    const avoidMin = rankOfSkulls(Math.max(1, o.avoidSkulls));
    const avoid = mods
      .filter((m) => !m.prop && this.rank(m.id) >= avoidMin)
      .sort((a, b) => this.rank(b.id) - this.rank(a.id))
      .map((m) => m.id);
    const want = mods
      .filter((m) => this.interest(m.id) >= Math.max(1, o.minStars))
      .sort((a, b) => this.interest(b.id) - this.interest(a.id))
      .map((m) => m.id);
    return buildMapSearch(
      { avoid, want, findMode: o.all ? 'all' : 'any', mins: {}, useAvoid: o.avoid, useFind: o.find },
      this.searchTokens(!!o.round),
    );
  }

  // Starred properties become "value >= minimum" (any positive value without one).
  private searchTokens(round: boolean): Map<string, string> {
    const map = new Map(this.tokens());
    const mins = this.cfg.config().mapInfo.mins ?? {};
    for (const p of MAP_PROP_MODS) {
      const prop = MAP_PROPS.find((x) => x.key === p.key);
      if (prop) map.set(p.id, (this.data.namesMode() === 'pt' ? prop.ptPrefix : prop.prefix) + atLeastNum(Math.max(1, mins[p.key] ?? 0), round) + '%');
    }
    return map;
  }

  interest(id: string): number {
    return this.cfg.config().mapInfo.interest?.[id] ?? 0;
  }

  setInterest(id: string, v: number): void {
    this.cfg.update((c) => ({ ...c, mapInfo: { ...c.mapInfo, interest: { ...c.mapInfo.interest, [id]: v } } }));
  }

  setMin(key: string, v: number): void {
    const n = Math.max(0, Math.min(199, Math.floor(v) || 0));
    this.cfg.update((c) => ({ ...c, mapInfo: { ...c.mapInfo, mins: { ...c.mapInfo.mins, [key]: n } } }));
  }

  readonly farmNames = computed(() => {
    const mi = this.cfg.config().mapInfo;
    const cur = mi.farmProfile || 'Currency';
    return [cur, ...Object.keys(mi.farmProfiles ?? {}).filter((n) => n !== cur)].sort((a, b) => a.localeCompare(b));
  });

  switchFarm(name: string): void {
    this.cfg.update((c) => {
      const mi = c.mapInfo;
      if (name === mi.farmProfile) return c;
      const farmProfiles = { ...(mi.farmProfiles ?? {}), [mi.farmProfile || 'Currency']: { interest: mi.interest, mins: mi.mins } };
      const next = farmProfiles[name] ?? { interest: {}, mins: {} };
      delete farmProfiles[name];
      return { ...c, mapInfo: { ...mi, farmProfile: name, farmProfiles, interest: next.interest, mins: next.mins } };
    });
  }

  createFarm(name: string, preset?: string): void {
    name = name.trim();
    if (!name || this.farmNames().includes(name)) return;
    const p = FARM_PRESETS.find((x) => x.id === preset);
    this.cfg.update((c) => {
      const mi = c.mapInfo;
      const farmProfiles = { ...(mi.farmProfiles ?? {}), [mi.farmProfile || 'Currency']: { interest: mi.interest, mins: mi.mins } };
      const interest = p ? { ...p.interest } : { ...mi.interest };
      const mins = p ? { ...p.mins } : { ...mi.mins };
      return { ...c, mapInfo: { ...mi, farmProfile: name, farmProfiles, interest, mins } };
    });
  }

  deleteFarm(): void {
    const others = this.farmNames().filter((n) => n !== this.cfg.config().mapInfo.farmProfile);
    if (!others.length) return;
    this.cfg.update((c) => {
      const mi = c.mapInfo;
      const farmProfiles = { ...(mi.farmProfiles ?? {}) };
      const next = farmProfiles[others[0]];
      delete farmProfiles[others[0]];
      return { ...c, mapInfo: { ...mi, farmProfile: others[0], farmProfiles, interest: next.interest, mins: next.mins } };
    });
  }

  exportFarm(): string {
    const mi = this.cfg.config().mapInfo;
    return JSON.stringify({ app: 'guia-do-exilado', kind: 'farm-profile', v: 2, name: mi.farmProfile, interest: mi.interest, mins: mi.mins });
  }

  importFarm(text: string): string {
    try {
      const o = JSON.parse(text.trim());
      if (o?.kind !== 'farm-profile' || typeof o.interest !== 'object') return '';
      // Profiles exported before the 3-star scale (without "v") had 1 = desirable and 2 = priority.
      const legacy = o.v !== 2;
      const interest = Object.fromEntries(
        Object.entries(o.interest ?? {})
          .filter(([k, v]) => /^(\d{3}|p-[A-Za-z]+)$/.test(k) && [0, 1, 2, 3].includes(v as number))
          .map(([k, v]) => [k, legacy && (v as number) > 0 ? Math.min(3, (v as number) + 1) : v]),
      ) as Record<string, number>;
      const mins = Object.fromEntries(
        Object.entries(o.mins ?? {}).filter(([k, v]) => MAP_PROPS.some((p) => p.key === k) && Number.isInteger(v) && (v as number) >= 0 && (v as number) < 200),
      ) as Record<string, number>;
      let name = String(o.name || this.i18n.t('map.importedName')).slice(0, 40);
      while (this.farmNames().includes(name)) name += ' (2)';
      this.cfg.update((c) => {
        const mi = c.mapInfo;
        const farmProfiles = { ...(mi.farmProfiles ?? {}), [mi.farmProfile || 'Currency']: { interest: mi.interest, mins: mi.mins } };
        return { ...c, mapInfo: { ...mi, farmProfile: name, farmProfiles, interest, mins } };
      });
      return name;
    } catch {
      return '';
    }
  }

  isMap(item: ParsedItem | null): boolean {
    return !!item && (/waystone/i.test(item.itemClass) || /waystone/i.test(item.base));
  }

  parse(item: ParsedItem): MapInfo {
    const info = parseMap(
      item,
      this.data.mapMods(),
      (id) => this.rank(id),
      (id) => this.isHidden(id),
      (id) => this.label(id),
    );
    for (const m of info.mods) m.interest = this.interest(m.id);
    // Starred properties that reach the minimum count as desired mods in the overlay.
    const mins = this.cfg.config().mapInfo.mins ?? {};
    for (const sm of info.summary) {
      // The current client writes "Pack Size"; older and Portuguese copies give "Monster Pack Size".
      const label = sm.prop === 'Pack Size' ? 'Monster Pack Size' : sm.prop;
      const key = MAP_PROPS.find((p) => p.label === label)?.key;
      if (!key) continue;
      const id = 'p-' + key;
      const star = this.interest(id);
      const min = mins[key] ?? 0;
      if (!star && !min) continue;
      const val = parseInt(sm.value.replace(/[^\d-]/g, ''), 10) || 0;
      sm.ok = val >= Math.max(1, min);
      if (star && sm.ok) info.mods.push({ id, type: 'props', label: this.label(id), value: sm.value, rank: 0, interest: star });
    }
    return info;
  }
}

// Interest: 3 stars = priority, 2 = desirable, 1 = interesting. Mod ids: renderer/public/data/map-mods.json.
export const FARM_PRESETS: { id: string; interest: Record<string, number>; mins: Record<string, number> }[] = [
  { id: 'currency', interest: { 'p-rarity': 3, 'p-monsterRarity': 2, 'p-pack': 2 }, mins: {} },
  { id: 'sustain', interest: { 'p-waystones': 3, 'p-pack': 2 }, mins: {} },
  { id: 'rares', interest: { 'p-monsterRarity': 3, 'p-pack': 2 }, mins: {} },
  { id: 'custom', interest: {}, mins: {} },
];
