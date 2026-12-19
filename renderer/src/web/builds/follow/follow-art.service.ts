import { Injectable, signal } from '@angular/core';
import { itemArt, type ArtItem, type ItemArtMaps } from './follow-art-lookup';

const names = (file: string): Promise<Record<string, string>> =>
  fetch('data/' + file)
    .then((r) => (r.ok ? r.json() : null))
    .then((j: { names?: Record<string, string> } | null) => j?.names ?? {})
    .catch(() => ({}));

// Item art for the equipment: the source's own art when it has one, else files inside the app (gem art: FollowGemData).
@Injectable({ providedIn: 'root' })
export class FollowArtService {
  private readonly maps = signal<ItemArtMaps>({ uniques: {}, bases: {} });
  private started = false;

  load(): void {
    if (this.started) return;
    this.started = true;
    // Craft bases (base-icons.json), other bases (equipment-icons.json) and uniques (unique-icons.json).
    void Promise.all([names('equipment-icons.json'), names('base-icons.json'), names('unique-icons.json')]).then(([eq, craft, uniques]) =>
      this.maps.set({ uniques, bases: { ...eq, ...craft } }),
    );
  }

  itemIcon(item: ArtItem): string {
    return itemArt(item, this.maps());
  }
}
