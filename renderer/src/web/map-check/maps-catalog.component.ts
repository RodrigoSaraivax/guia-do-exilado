import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ConfigService } from '../background/config.service';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { SlideIndicatorDirective } from '../ui/slide-indicator.directive';
import { MapInfoService } from './map-info.service';
import { MAP_MOD_TYPES } from './map-mods-pt';
import { MapsState } from './maps.state';

@Component({
  selector: 'app-maps-catalog',
  host: { style: 'display: contents' },
  imports: [TPipe, IconComponent, SlideIndicatorDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './maps-catalog.component.html',
  styleUrls: ['./shared.scss', './maps-catalog.component.scss'],
})
export class MapsCatalogComponent {
  protected maps = inject(MapInfoService);
  protected cfg = inject(ConfigService);
  private i18n = inject(I18n);
  protected readonly state = inject(MapsState);

  protected readonly types = MAP_MOD_TYPES;

  protected readonly rows = computed(() => {
    const q = this.state.filter().trim().toLowerCase();
    const tab = this.state.tab();
    return this.state.all()
      .filter((m) => (tab === 'all' || m.type === tab) && (!q || m.label.toLowerCase().includes(q) || m.example.toLowerCase().includes(q)))
      .sort((a, b) => a.label.localeCompare(b.label, this.i18n.locale()));
  });

  protected makeNeutral(m: { id: string; skulls: number; interest: number }): void {
    if (m.skulls) this.state.setSkulls(m.id, m.skulls, m.skulls);
    if (m.interest) this.state.setStars(m.id, m.interest, m.interest);
  }
}
