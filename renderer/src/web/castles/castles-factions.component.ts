import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { CastleFaction } from '../../../../ipc/types';
import { TPipe } from '../i18n/i18n';
import { captureBuckets } from './castles-data';
import { CastlesService } from './castles.service';

interface DayLine {
  line: string;
  area: string;
  total: number;
}

@Component({
  selector: 'app-castles-factions',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './castles-factions.component.html',
  styleUrl: './castles-factions.component.scss',
})
export class CastlesFactionsComponent {
  protected readonly svc = inject(CastlesService);

  // 24 h sparkline per faction, in a 100x18 box.
  protected readonly day = computed(() => {
    const now = this.svc.now();
    const out = new Map<CastleFaction, DayLine>();
    for (const f of this.svc.scores()) {
      const hours = captureBuckets(this.svc.castles(), f.info.id, now);
      const max = Math.max(1, ...hours);
      const pts = hours.map((v, h) => `${((h / 23) * 100).toFixed(1)},${(18 - (v / max) * 15).toFixed(1)}`).join(' ');
      out.set(f.info.id, { line: pts, area: `0,18 ${pts} 100,18`, total: hours.reduce((a, b) => a + b, 0) });
    }
    return out;
  });
}
