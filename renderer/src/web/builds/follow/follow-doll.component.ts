import { ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, computed, inject, input, linkedSignal, viewChild } from '@angular/core';
import type { FollowItem, FollowStage } from '../../../../../ipc/models';
import { NgTemplateOutlet } from '@angular/common';
import { TPipe } from '../../i18n/i18n';
import { IconComponent } from '../../ui/icon.component';
import { FollowArtService } from './follow-art.service';
import { FollowItemTips, followRarity } from './follow-item-tip.service';
import { ItemBoxComponent } from '../../price-check/trade/item-box.component';
import { changedSlots, DOLL_AREA, FLASK_SLOTS, fallbackIcon, labelOf, slotKind } from './follow-doll-layout';

interface SlotView {
  slot: string;
  area: string;
  label: string;
  icon: string;
  fallback: string;
  item: FollowItem;
  rarity: string;
  // Game-language name, or "Rare item" and the like when the source gave none.
  name: string;
  isNew: boolean;
  charm: boolean;
}

interface EmptySlot {
  slot: string;
  area: string;
  label: string;
  charm: boolean;
}

interface TipView {
  slot: string;
  left: number;
  top: number;
  // Slot box, to flip the tip to the other side or clamp it once its size is known.
  anchor: { left: number; right: number; top: number };
}

const TIP_GAP = 10;
const SCREEN_MARGIN = 8;

type DollSlot = { empty: false; view: SlotView } | ({ empty: true } & EmptySlot);

@Component({
  selector: 'app-follow-doll',
  imports: [TPipe, IconComponent, NgTemplateOutlet, ItemBoxComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './follow-doll.component.html',
  styleUrls: ['./follow-box.scss', './follow-doll.component.scss'],
})
export class FollowDollComponent {
  private readonly art = inject(FollowArtService);
  private readonly tips = inject(FollowItemTips);
  private readonly tipEl = viewChild<ElementRef<HTMLElement>>('tipEl');
  readonly stage = input.required<FollowStage>();
  readonly prev = input<FollowStage | null>(null);
  readonly title = input('');
  // Like the game: the item box shows while the mouse (or keyboard focus) is on the slot.
  // A stage without that slot drops it: the removed slot never gets its mouseleave.
  protected readonly tip = linkedSignal<FollowStage, TipView | null>({
    source: this.stage,
    computation: (stage, prev) => (prev?.value && stage.items.some((i) => i.slot === prev.value?.slot) ? prev.value : null),
  });
  // Drawn by the same box as the price check eye.
  protected readonly tipItem = computed(() => {
    // Looked up in the current stage, so a stage change under the mouse never shows the old item.
    const slot = this.tip()?.slot;
    const view = slot ? this.views().find((v) => v.slot === slot) : null;
    return view ? this.tips.tip(view.item) : null;
  });

  private readonly views = computed<SlotView[]>(() => {
    const changed = changedSlots(this.prev(), this.stage());
    return this.stage().items.map((item) => {
      const kind = slotKind(item.slot);
      return {
        slot: item.slot,
        area: DOLL_AREA[item.slot] ?? '',
        label: labelOf(kind),
        icon: this.art.itemIcon(item),
        fallback: fallbackIcon(item, kind),
        item,
        rarity: followRarity(item),
        name: this.tips.name(item),
        isNew: changed.has(item.slot),
        charm: kind === 'charm',
      };
    });
  });

  // Every equipment slot keeps its place, like the game inventory; missing ones show empty.
  protected readonly doll = computed<DollSlot[]>(() => {
    const bySlot = new Map(this.views().map((v) => [v.slot, v]));
    return Object.entries(DOLL_AREA).map(([slot, area]): DollSlot => {
      const view = bySlot.get(slot);
      return view ? { empty: false, view } : { empty: true, slot, area, label: labelOf(slot), charm: false };
    });
  });

  // Flasks always show their two places; charms and anything else only when the build has them.
  protected readonly belt = computed<DollSlot[]>(() => {
    const rest = this.views().filter((v) => !v.area);
    const flasks = FLASK_SLOTS.map((slot): DollSlot => {
      const view = rest.find((v) => v.slot === slot);
      return view ? { empty: false, view } : { empty: true, slot, area: '', label: labelOf('flask'), charm: false };
    });
    const others = rest.filter((v) => !FLASK_SLOTS.includes(v.slot)).map((view): DollSlot => ({ empty: false, view }));
    return [...flasks, ...others];
  });

  // Gear first, in the doll order, then flasks and charms.
  protected readonly list = computed(() => {
    const order = Object.keys(DOLL_AREA);
    const rank = (s: string) => (order.includes(s) ? order.indexOf(s) : order.length);
    return [...this.views()].sort((a, b) => rank(a.slot) - rank(b.slot));
  });
  protected readonly newCount = computed(() => this.views().filter((v) => v.isNew).length);

  constructor() {
    this.art.load();
    // Once the box is drawn its size is known: keep it beside the slot and inside the window.
    afterRenderEffect(() => {
      const t = this.tip();
      const el = this.tipEl()?.nativeElement;
      if (!t || !el) return;
      // Top layer: above every panel of the page, whatever their stacking.
      if (!el.matches(':popover-open')) el.showPopover();
      const { width, height } = el.getBoundingClientRect();
      const roomRight = window.innerWidth - t.anchor.right - TIP_GAP - SCREEN_MARGIN;
      const left = width <= roomRight ? t.anchor.right + TIP_GAP : Math.max(SCREEN_MARGIN, t.anchor.left - TIP_GAP - width);
      const top = Math.max(SCREEN_MARGIN, Math.min(t.anchor.top, window.innerHeight - height - SCREEN_MARGIN));
      if (left !== t.left || top !== t.top) this.tip.set({ ...t, left, top });
    });
  }

  protected showTip(view: SlotView, ev: Event): void {
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const anchor = { left: r.left, right: r.right, top: r.top };
    this.tip.set({ slot: view.slot, left: r.right + TIP_GAP, top: r.top, anchor });
  }

  protected hideTip(): void {
    this.tip.set(null);
  }
}
