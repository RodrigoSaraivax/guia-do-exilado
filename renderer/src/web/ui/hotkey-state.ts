import type { AppConfig } from '../background/models';

export type HotkeyId = keyof AppConfig['hotkeys'];
export type HotkeyState = 'on' | 'off' | 'unset';

const prettyKey = (k: string): string => (k.toLowerCase() === 'capslock' ? 'Caps Lock' : k);

// A key only works while its feature is on (Help page).
function hotkeyEnabled(c: AppConfig, id: HotkeyId): boolean {
  switch (id) {
    case 'zoneLayouts':
      return c.layouts?.enabled !== false;
    case 'passiveTree':
    case 'treePrev':
    case 'treeNext':
    case 'treeZoomIn':
    case 'treeZoomOut':
    case 'treeUp':
    case 'treeDown':
    case 'treeLeft':
    case 'treeRight':
      return c.tree?.enabled !== false;
    case 'gemSetPrev':
    case 'gemSetNext':
      return c.gems?.enabled !== false;
    case 'pobCompare':
      return c.pob?.enabled === true;
    case 'stashPrices':
      return c.stash?.enabled !== false;
    case 'runeshape':
      return c.runes?.enabled !== false;
    case 'followBuild':
      return c.follow?.enabled !== false;
    case 'omnikey':
      return c.itemInfo.enabled && c.itemInfo.omnikey;
    case 'priceCheck':
    case 'priceLocked':
      return c.price.enabled;
    default:
      return true;
  }
}

export function hotkeyState(c: AppConfig, id: HotkeyId): { keys: string; state: HotkeyState } {
  const keys = prettyKey(c.hotkeys[id] ?? '');
  return { keys, state: !hotkeyEnabled(c, id) ? 'off' : keys ? 'on' : 'unset' };
}
