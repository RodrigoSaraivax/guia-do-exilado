// Equipment layout of the Build do guia page, in the game inventory proportions. Pure.
import type { FollowItem, FollowStage } from '../../../../../ipc/models';

// grid-area (row-start / col-start / row-end / col-end) on an 8 x 6 grid, like the PoE2 inventory.
export const DOLL_AREA: Readonly<Record<string, string>> = {
  weapon: '1 / 1 / 5 / 3',
  helmet: '1 / 4 / 3 / 6',
  offhand: '1 / 7 / 5 / 9',
  amulet: '3 / 6 / 4 / 7',
  ring3: '3 / 3 / 4 / 4',
  ring1: '4 / 3 / 5 / 4',
  body: '3 / 4 / 6 / 6',
  ring2: '4 / 6 / 5 / 7',
  gloves: '5 / 1 / 7 / 3',
  boots: '5 / 7 / 7 / 9',
  belt: '6 / 4 / 7 / 6',
};

export const FLASK_SLOTS: readonly string[] = ['flask1', 'flask2'];

const SLOT_ICON: Readonly<Record<string, string>> = {
  weapon: 'swords',
  offhand: 'shield',
  helmet: 'helmet',
  body: 'armour',
  gloves: 'glove',
  boots: 'boot',
  amulet: 'amuletIc',
  ring1: 'ringIc',
  ring2: 'ringIc',
  ring3: 'ringIc',
  belt: 'belt',
  flask: 'drop',
  charm: 'diamond',
};

// Checked in order: "Crossbow" before "Bow", "Quarterstaff" before "Staff".
const BASE_ICON: readonly [RegExp, string][] = [
  [/crossbow/i, 'crossbow'],
  [/bow/i, 'bow'],
  [/quarterstaff/i, 'qstaff'],
  [/staff/i, 'staff'],
  [/quiver/i, 'quiver'],
  [/wand/i, 'wand'],
  [/sceptre/i, 'sceptre'],
  [/spear/i, 'spear'],
  [/flail/i, 'flail'],
  [/mace|hammer|maul/i, 'mace'],
  [/axe|cleaver/i, 'axe'],
  [/claw/i, 'claw'],
  [/dagger|knife/i, 'dagger'],
  [/focus/i, 'focus'],
  [/buckler/i, 'buckler'],
  [/talisman/i, 'talisman'],
];

export const slotKind = (slot: string): string => slot.replace(/\d+$/, '').replace(/^ring$/, 'ring1');
export const labelOf = (kind: string): string => `follow.slot.${kind.startsWith('ring') ? 'ring' : kind.replace(/\d+$/, '')}`;

export function fallbackIcon(item: FollowItem, kind: string): string {
  if (kind === 'weapon' || kind === 'offhand') {
    const hit = BASE_ICON.find(([re]) => re.test(item.base) || re.test(item.name));
    if (hit) return hit[1];
  }
  return SLOT_ICON[kind] ?? 'bag';
}

// Unnamed items are told apart by their mods.
const itemKey = (i: FollowItem) => i.name || i.mods.join('|');

// Slots whose item is not the one of the stage before (none when there is nothing to compare with).
export function changedSlots(prev: FollowStage | null, cur: FollowStage): Set<string> {
  if (!prev || !prev.items.length) return new Set();
  const before = new Map(prev.items.map((i) => [i.slot as string, itemKey(i)]));
  return new Set(cur.items.filter((i) => before.get(i.slot) !== itemKey(i)).map((i) => i.slot as string));
}
