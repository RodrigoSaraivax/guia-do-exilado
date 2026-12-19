import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { CastleEventKind, CastleFaction } from '../../../../ipc/types';
import { I18n, TPipe } from '../i18n/i18n';
import { DAY_MS, castleTier, factionInfo, takenWithin } from './castles-data';
import { CastlesShieldComponent } from './castles-shield';
import { CastlesService } from './castles.service';
import { parseTime, span } from './castles-time';

const SHOWN = 8;

interface JournalItem {
  key: string;
  at: number;
  index: number;
  kind: CastleEventKind;
  faction: CastleFaction;
  from?: CastleFaction;
  mine: boolean;
}

// "War journal": what the app saw change, plus captures of the last 24 h read from each castle.
@Component({
  selector: 'app-castles-conquests',
  imports: [TPipe, CastlesShieldComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card">
      <h3 class="ct">{{ 'castles.feed' | t }} <small>{{ 'castles.feed.d' | t }}</small></h3>
      @for (e of items(); track e.key) {
        <button type="button" class="ev" [class.alarm]="e.mine && e.kind !== 'captured'" (click)="svc.show(e.index)">
          <svg class="ico" [cwShield]="e.faction" [tier]="tier(e.index)"></svg>
          <span class="what">
            <b [style.color]="light(e.faction)">{{ text(e) }}</b>
            @if (e.from && e.kind === 'captured') {
              <span> {{ 'castles.ev.from' | t: { f: e.from } }}</span>
            }
          </span>
          <span class="when">{{ ago(e.at) }}</span>
        </button>
      } @empty {
        <p class="empty">{{ 'castles.feed.empty' | t }}</p>
      }
    </section>
  `,
  styleUrl: './castles-side.scss',
  styles: `
    .ev {
      display: grid;
      grid-template-columns: auto 1fr auto;
      gap: 10px;
      align-items: center;
      width: 100%;
      padding: 5px 2px;
      border: 0;
      border-bottom: 1px dashed #2f2924;
      background: none;
      color: var(--text);
      font-family: var(--font-body);
      font-size: var(--fs-sm);
      text-align: left;
      cursor: pointer;
      &:last-of-type {
        border-bottom: 0;
      }
      &:hover,
      &:focus-visible {
        background: rgba(255, 255, 255, 0.045);
        outline: none;
      }
      &.alarm b {
        color: #ff8a7a !important;
      }
    }
    .what {
      min-width: 0;
      b {
        font-weight: 600;
      }
      span {
        color: var(--muted);
      }
    }
    .when {
      color: var(--muted);
      font-size: var(--fs-xs);
      white-space: nowrap;
    }
  `,
})
export class CastlesConquestsComponent {
  protected readonly svc = inject(CastlesService);
  private i18n = inject(I18n);

  protected readonly items = computed<JournalItem[]>(() => {
    const events = this.svc.state()?.events ?? [];
    const seen = new Set(events.filter((e) => e.kind !== 'attacked').map((e) => e.index));
    const out: JournalItem[] = events.map((e) => ({ key: `e${e.at}-${e.index}-${e.kind}`, at: e.at, index: e.index, kind: e.kind, faction: e.faction, from: e.previousFaction, mine: e.mine }));
    const now = this.svc.now();
    for (const c of this.svc.castles())
      if (!seen.has(c.index) && takenWithin(c, now, DAY_MS))
        out.push({ key: `c${c.index}-${c.captured}`, at: parseTime(c.captured), index: c.index, kind: 'captured', faction: c.faction, mine: false });
    return out.sort((a, b) => b.at - a.at).slice(0, SHOWN);
  });

  protected tier(index: number) {
    return castleTier(this.svc.byIndex().get(index)?.commanders ?? 0);
  }

  protected light(f: CastleFaction): string {
    return factionInfo(f).light;
  }

  protected text(e: JournalItem): string {
    if (e.kind === 'lost') return this.i18n.t('castles.ev.lost', { n: e.index, f: e.faction });
    if (e.kind === 'attacked') return this.i18n.t(e.mine ? 'castles.ev.attackedMine' : 'castles.ev.attacked', { n: e.index });
    return this.i18n.t('castles.ev.took.' + this.tier(e.index), { f: e.faction, n: e.index });
  }

  protected ago(at: number): string {
    return this.i18n.t('castles.ago', { t: span(this.i18n, this.svc.now() - at) });
  }
}
