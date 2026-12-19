// Lives while the app is open, so switching sub-tabs or tabs keeps the last search, its filters and the result.
import { Injectable, effect, inject, linkedSignal, signal } from '@angular/core';
import {
  bridge,
  type PobTraderMetaData,
  type PobTraderModConstraint,
  type PobTraderProgress,
  type PobTraderSearchOpts,
  type PobTraderSearchResult,
  type PobTraderSlotMod,
  type PobTraderStatWeight,
} from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { CHARACTER_PROFILE_ID, PobService } from '../background/pob.service';

export type SortMode = 'statValue' | 'statValuePrice' | 'price' | 'dps' | 'ehp' | 'weight';
export type TradeType = PobTraderSearchOpts['tradeType'];
export type Behaviour = 'Copy Current' | 'Keep' | 'Remove';

// PoB2's default: damage counts twice as much as the effective hit pool.
export const DEFAULT_WEIGHTS: PobTraderStatWeight[] = [
  { stat: 'FullDPS', label: 'Full DPS', weightMult: 1 },
  { stat: 'TotalEHP', label: 'Effective Hit Pool', weightMult: 0.5 },
];
export const MAX_PAGES = 10;

@Injectable({ providedIn: 'root' })
export class PobUpgradeStore {
  private readonly cfg = inject(ConfigService);
  private readonly pob = inject(PobService);
  lastMetaKey = '';
  // Build whose level already filled "Max level": a value the player typed for it is kept.
  maxLevelFor = '';
  lastModsKey = '';

  readonly meta = signal<PobTraderMetaData | null>(null);
  readonly slotMods = signal<PobTraderSlotMod[]>([]);
  readonly loadingMeta = signal(false);
  readonly searching = signal(false);
  readonly progress = signal<PobTraderProgress | null>(null);
  readonly error = signal('');
  readonly tempBaselineRaw = signal('');
  readonly tempBaselineLabel = signal('');
  readonly itemNotice = signal('');
  readonly detectedNotice = signal('');
  readonly selectedSlot = signal('Weapon 1');
  readonly selectedNodeId = signal<number | null>(null);
  readonly leagueChoice = signal('');
  readonly tradeType = signal<TradeType>(this.cfg.config().price.listing ?? 'securable');
  readonly fetchPages = signal(MAX_PAGES);
  readonly sortMode = signal<SortMode>('statValue');
  readonly maxPrice = signal<number | null>(null);
  readonly maxPriceType = signal<string>(this.cfg.config().price.coreCurrency ?? '');
  readonly advancedOpen = signal(false);
  readonly weightsOpen = signal(false);
  readonly statWeights = signal<PobTraderStatWeight[]>(DEFAULT_WEIGHTS);
  readonly minWeight = signal<number | null>(null);
  readonly maxLevel = signal<number | null>(null);
  readonly minSockets = signal<number | null>(null);
  readonly includeCorrupted = signal(true);
  readonly includeMirrored = signal(false);
  // Off again whenever the slot or the build changes.
  readonly onlyUnique = linkedSignal({
    source: () => `${this.pob.activeProfile()?.id ?? ''}|${this.selectedSlot()}|${this.selectedNodeId() ?? ''}`,
    computation: () => false,
  });
  // Listings are measured as sold, with their own runes and anoint, like the in-game card.
  readonly augmentBehaviour = signal<Behaviour>('Keep');
  readonly anointBehaviour = signal<Behaviour>('Keep');
  readonly jewelType = signal<'Base' | 'Radius'>('Base');
  readonly requiredMods = signal<PobTraderModConstraint[]>([]);
  readonly blockedMods = signal<PobTraderModConstraint[]>([]);
  readonly pasteUrl = signal('');
  readonly result = signal<PobTraderSearchResult | null>(null);
  readonly selectedId = signal('');

  constructor() {
    // Progress keeps arriving even when the sub-tab is closed during a search.
    bridge.pobTrader.onProgress((p) => this.progress.set(p));
    // Results measured against another build (My character pasted or removed) would mislead.
    let lastId: string | null = null;
    effect(() => {
      const p = this.pob.activeProfile();
      const id = p ? `${p.id}:${p.id === CHARACTER_PROFILE_ID ? (this.cfg.config().character?.pastedAt ?? 0) : ''}` : '';
      if (lastId !== null && id !== lastId) {
        this.result.set(null);
        this.selectedId.set('');
        this.error.set('');
        this.lastMetaKey = '';
      }
      lastId = id;
    });
  }
}
