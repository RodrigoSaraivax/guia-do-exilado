export interface ItemArtMaps {
  uniques: Record<string, string>;
  bases: Record<string, string>;
}

export interface ArtItem {
  name: string;
  base: string;
  rarity?: string;
  icon?: string;
}

// A magic item's base carries its affixes ("Concentrated Ultimate Life Flask of the Abundant"): drop the suffix, then prefix words.
function baseArt(base: string, bases: Record<string, string>): string {
  const full = base.toLowerCase().trim();
  if (bases[full]) return bases[full];
  const words = full.replace(/\s+of\s+.*$/, '').split(/\s+/);
  for (let i = 0; i < words.length; i++) {
    const hit = bases[words.slice(i).join(' ')];
    if (hit) return hit;
  }
  return '';
}

// Source art first, then the unique's own picture, then the base.
export function itemArt(item: ArtItem, maps: ItemArtMaps): string {
  if (item.icon) return item.icon;
  const name = item.name.toLowerCase();
  const unique = !item.rarity || item.rarity.toLowerCase() === 'unique' ? maps.uniques[name] : undefined;
  return unique ?? maps.bases[name] ?? baseArt(item.base, maps.bases);
}
