import { ChangeDetectionStrategy, Component, Input, computed, inject } from '@angular/core';
import type { MapInfo } from '../../parser/map-parser';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { IconsService } from '../background/icons.service';
import { I18n, TPipe } from '../i18n/i18n';
import { skullsOf } from '../map-check/map-info.service';
import { IconComponent } from '../ui/icon.component';
import { ItemInfoState } from './item-info.state';
import { ItemMapModsComponent } from './item-map-mods.component';

// The first four found are used.
const STAT_TILES: [prop: string, term: string][] = [
  ['Item Quantity', 'stat.quantity'],
  ['Item Rarity', 'stat.rarity'],
  ['Waystone Drop Chance', 'stat.waystones'],
  ['Monster Effectiveness', 'stat.effect'],
  ['Monster Rarity', 'stat.rares'],
  ['Monster Pack Size', 'stat.pack'],
  ['Pack Size', 'stat.pack'],
];
const MAX_TILES = 4;
// Segment 1 is always lit for listed mods, so 3 skulls fill all 4.
const METER_SLOTS = [1, 2, 3, 4];

const STATE_CHIPS: { key: 'corrupted' | 'sanctified'; icon: string }[] = [
  { key: 'corrupted', icon: 'Vaal Orb' },
  { key: 'sanctified', icon: 'Omen of Sanctification' },
];

@Component({
  selector: 'app-item-verdict',
  host: { style: 'display: contents' },
  imports: [TPipe, IconComponent, ItemMapModsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './item-verdict.component.html',
  styleUrls: ['./shared.scss', './item-verdict.component.scss'],
})
export class ItemVerdictComponent {
  private data = inject(DataService);
  private cfg = inject(ConfigService);
  private icons = inject(IconsService);
  private i18n = inject(I18n);
  protected readonly state = inject(ItemInfoState);
  @Input({ required: true }) mp!: MapInfo;

  protected readonly meterSlots = METER_SLOTS;

  constructor() {
    void this.icons.load();
  }

  protected wayName(): string {
    return this.data.gameName('Waystone', 'items');
  }

  protected readonly chips = computed(() => {
    const mp = this.state.mapInfo();
    if (!mp) return [];
    return STATE_CHIPS.filter((c) => mp[c.key]).map((c) => ({
      key: c.key,
      src: this.icons.get(c.icon),
      label: this.data.term(c.key, true),
    }));
  });

  protected readonly stats = computed(() => {
    const mp = this.state.mapInfo();
    if (!mp) return [];
    const seen = new Set<string>();
    const out: { label: string; value: string; ok?: boolean }[] = [];
    for (const [prop, term] of STAT_TILES) {
      const s = mp.summary.find((x) => x.prop === prop);
      if (!s || seen.has(term) || out.length >= MAX_TILES) continue;
      seen.add(term);
      out.push({ label: this.data.term(term), value: s.value, ok: s.ok });
    }
    return out;
  });

  protected skulls(rank: number): number {
    return skullsOf(rank);
  }

  protected stars(n: number): string {
    return '★'.repeat(Math.max(0, Math.min(3, n)));
  }

  protected readonly profiles = computed(() => {
    const mi = this.cfg.config().mapInfo;
    // The default risk profile is stored as 'Padrão'.
    const risk = mi.profile || 'Padrão';
    return { risk: risk === 'Padrão' ? this.i18n.t('map.profile.default') : risk, farm: mi.farmProfile || 'Currency' };
  });
}
