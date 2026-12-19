import { Injectable, inject } from '@angular/core';
import type { FollowItem } from '../../../../../ipc/models';
import { DataService } from '../../background/data.service';
import { I18n } from '../../i18n/i18n';
import type { TipItem, TipKind, TipLine } from '../../price-check/trade/price-tip';
import { FollowArtService } from './follow-art.service';

const RARITIES = ['normal', 'magic', 'rare', 'unique'] as const;
type Rarity = (typeof RARITIES)[number];

export function followRarity(it: FollowItem): Rarity {
  const r = String(it.rarity).toLowerCase();
  return (RARITIES as readonly string[]).includes(r) ? (r as Rarity) : 'normal';
}

// A followed build item as the price check eye box draws it (Minha build tab and Alt+B card).
@Injectable({ providedIn: 'root' })
export class FollowItemTips {
  private readonly data = inject(DataService);
  private readonly i18n = inject(I18n);
  private readonly art = inject(FollowArtService);

  // Uniques by their name, others by their own name, else the base, else "Rare item" and the like; game language.
  name(it: FollowItem): string {
    if (it.rarity === 'unique' && it.name) return this.data.gameName(it.name, 'uniques');
    return it.name || (it.base ? this.data.gameName(it.base, 'bases') : '') || this.i18n.t(`follow.items.unnamed.${followRarity(it)}`);
  }

  tip(it: FollowItem): TipItem {
    this.art.load();
    const base = it.base && it.name && it.base !== it.name ? this.data.gameName(it.base, 'bases') : '';
    const lines = (kind: TipKind, mods: string[]): TipLine[] => mods.map((text) => ({ kind, text }));
    const cut = Math.max(0, it.implicitCount);
    const sections = [lines('implicit', it.mods.slice(0, cut)), lines('explicit', it.mods.slice(cut))].filter((s) => s.length);
    return {
      icon: this.art.itemIcon(it),
      title: base ? [this.name(it), base] : [this.name(it)],
      rarity: followRarity(it),
      sections: sections.length ? sections : [[{ kind: 'req', text: this.i18n.t('follow.items.noMods') }]],
    };
  }
}
