import { Injectable, computed, inject, signal } from '@angular/core';
import { I18n } from '../i18n/i18n';
import { DataService, type CampaignBonus } from '../background/data.service';
import { itemIconPath } from '../background/item-icons';
import type { FlatStep, GuideOptional, HudQuestItem, QuestReward, RewardItem } from '../background/models';

const ICONS: [RegExp, string][] = [
  [/support gem/i, 'gem-support'],
  [/spirit gem/i, 'gem-spirit'],
  [/skill gem|uncut/i, 'gem-skill'],
  [/gold/i, 'gold'],
  [/book|tome|scroll/i, 'book'],
  [/passive/i, 'passive'],
  [/resistance|maximum (life|mana|spirit)|spirit$|attributes?$/i, 'passive'], // permanent boss bonuses
  [/charm/i, 'charm'],
  [/rune/i, 'rune'],
  [/^ring$|ring$/i, 'ring'],
  [/amulet/i, 'amulet'],
  [/orb/i, 'orb'],
  [/waystone/i, 'waystone'],
  [/flask/i, 'flask'], // a common flask is not important (only permanent potions/tonics)
  [/potion|draught/i, 'potion'],
  [/tattoo|lesson/i, 'relic'],
  [/weapon/i, 'tool'],
  [/spikes|verisium|charter|horn/i, 'tool'],
];

const IMPORTANT = new Set(['gem-skill', 'gem-support', 'gem-spirit', 'book', 'passive', 'potion', 'relic']);

// Not listed twice on the same step.
const COVERED: Partial<Record<CampaignBonus['cat'], RegExp>> = {
  resist: /Resistance/i,
  spirit: /^\+\d+ Spirit$/i,
  vitals: /Maximum (Life|Mana)/i,
  passive: /Passive|Book of Speciali[sz]ation/i,
  choice: /Venom Draught/i,
};

export type RewardStatus = 'all' | 'behind' | 'ahead';

@Injectable({ providedIn: 'root' })
export class RewardsService {
  private data = inject(DataService);
  private i18n = inject(I18n);

  // Kept while moving between tabs, not saved.
  readonly list = {
    query: signal(''),
    act: signal(0),
    status: signal<RewardStatus>('all'),
    open: signal<ReadonlySet<number>>(new Set()),
    closed: signal<ReadonlySet<number>>(new Set()),
  };

  parse(items: string, onlyImportant = false): RewardItem[] {
    return items
      .split(',')
      .map((p) => p.trim())
      // poe2db lists unused game data ([DNT-UNUSED]) and "None" where a quest gives nothing.
      .filter((p) => p && !/\[(DNT|UNUSED)/i.test(p) && !/^(None|Nenhum|Nenhuma)$/i.test(p) && !/respec/i.test(p))
      .map((part) => {
        const qty = /^(\d+)\s+/.exec(part)?.[1] ?? /\bx(\d+)\b/i.exec(part)?.[1];
        const level = /Level (\d+)/i.exec(part)?.[1];
        const tier = /Tier (\d+)/i.exec(part)?.[1];
        const name = part
          .replace(/\(Level \d+\)|Level \d+|\(Tier \d+\)|\bx\d+\b/gi, '')
          .replace(/^\d+\s+/, '')
          .trim();
        const icon = ICONS.find(([re]) => re.test(name))?.[1] ?? 'relic';
        let label = this.data.gameName(name, 'items');
        if (level) label += ' · ' + this.i18n.t('guides.rewardLv', { n: level });
        if (tier) label += ` · T${tier}`;
        if (qty) label = `${qty} ${label}`;
        return { icon, label, title: part, img: this.data.itemIcon(name) };
      })
      .filter((it) => !onlyImportant || IMPORTANT.has(it.icon));
  }

  forReward(r: QuestReward): { from?: string; items: RewardItem[] } {
    return { from: r.from, items: this.parse(r.items, true) };
  }

  // `doneId`: for optional areas it is the act's last step, since the player may skip them where they show.
  private readonly bonusSteps = computed(() => {
    const all = this.data.allSteps();
    return this.data.bonuses().map((b) => {
      const act = all.filter((s) => s.act === b.act);
      const last = act[act.length - 1];
      const own = b.atEnd ? undefined : act.find((s) => s.area === b.area);
      const side = b.atEnd || own ? undefined : act.find((s) => s.optionals?.some((o) => typeof o !== 'string' && o.area === b.area));
      const found = own ?? side ?? (b.atEnd ? undefined : act.find((s) => s.target === b.area));
      const stepId = (found ?? last)?.id ?? '';
      return { b, stepId, doneId: side ? (last?.id ?? '') : stepId };
    });
  });

  stepsOfBonus(b: CampaignBonus): { stepId: string; doneId: string } {
    return this.bonusSteps().find((x) => x.b === b) ?? { stepId: '', doneId: '' };
  }

  bonusesOf(step: FlatStep): CampaignBonus[] {
    return this.bonusSteps()
      .filter((x) => x.stepId === step.id)
      .map((x) => x.b);
  }

  bonusPlace(b: CampaignBonus, shownArea: string): string {
    const plain = (name: string) => name.replace(/^The /i, '').toLowerCase();
    const where = this.data.localize(b.where);
    return plain(where) === plain(shownArea) ? '' : where;
  }

  questItems(b: CampaignBonus): HudQuestItem[] {
    return (b.items ?? []).map(({ item, verb }) => ({ name: this.data.gameName(item, 'items'), icon: this.data.itemIcon(item) ?? itemIconPath(item), verb }));
  }

  forStep(step: FlatStep): { from?: string; items: RewardItem[] }[] {
    const bonuses = this.bonusesOf(step);
    return (step.rewards ?? []).map((r) => this.withoutBonuses(this.forReward(r), bonuses)).filter((r) => r.items.length);
  }

  optionalOf(step: FlatStep, o: GuideOptional): { text: string; reward: RewardItem[] } {
    const info = this.optional(o);
    return { text: info.text, reward: this.withoutBonuses({ items: info.reward }, this.bonusesOf(step)).items };
  }

  withoutBonuses<T extends { items: RewardItem[] }>(reward: T, bonuses: CampaignBonus[]): T {
    return { ...reward, items: reward.items.filter((it) => !bonuses.some((b) => COVERED[b.cat]?.test(it.title ?? ''))) };
  }

  leagueOf(area: string | null | undefined): { text: string; reward: RewardItem[] } | undefined {
    if (!area) return undefined;
    const r = this.data.leagueRewards().find((x) => x.areas.includes(area));
    if (!r) return undefined;
    const text = this.i18n.t('camp.league');
    if (r.items) return { text, reward: this.parse(r.items) };
    if (!r.generic) return undefined;
    const { en, pt } = r.generic;
    const icon = ICONS.find(([re]) => re.test(en))?.[1] ?? 'relic';
    const img = r.art ? this.data.itemIcon(r.art) : undefined;
    return { text, reward: [{ icon, label: this.data.namesMode() === 'pt' ? pt : en, title: en, img }] };
  }

  // The step's own area plus side areas only reachable through its optionals (Mud Burrow).
  leagueLinesOf(step: FlatStep, optionals: GuideOptional[] = step.optionals ?? []): { text: string; reward: RewardItem[] }[] {
    const own = this.leagueOf(step.area);
    const side = optionals.flatMap((o) => {
      const area = typeof o === 'string' ? undefined : o.area;
      const info = area && area !== step.area ? this.leagueOf(area) : undefined;
      return info ? [{ ...info, text: `${info.text} (${this.data.areaName(area)})` }] : [];
    });
    return own ? [own, ...side] : side;
  }

  optional(o: GuideOptional): { text: string; reward: RewardItem[] } {
    if (typeof o === 'string') return { text: this.data.localize(o), reward: [] };
    const text = this.data.localize(this.i18n.lang() === 'en' ? (o.en ?? o.text) : o.text);
    const items = [...(o.items ? this.parse(o.items, true) : []), ...(o.reward ? this.parse(o.reward.items, true) : [])];
    return { text, reward: items };
  }
}
