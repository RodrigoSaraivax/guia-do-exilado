import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { modifiersPage } from '../../parser/item-parser';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { I18n } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { ItemInfoState } from './item-info.state';
import { ItemLangService } from './item-lang.service';

@Component({
  selector: 'app-item-tiles',
  host: { style: 'display: contents' },
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './item-tiles.component.html',
  styleUrls: ['./shared.scss', './item-tiles.component.scss'],
})
export class ItemTilesComponent {
  private i18n = inject(I18n);
  private lang = inject(ItemLangService);
  private cfg = inject(ConfigService);
  protected readonly state = inject(ItemInfoState);

  protected readonly tiles = computed(() => {
    const it = this.state.item();
    if (!it) return [];
    const main = it.rarity === 'Unique' || !it.base ? it.name : it.base;
    const modsPage = modifiersPage(it);
    const list = [
      { id: 'wiki', icon: 'book', label: this.i18n.t('item.tile.wiki'), enabled: !!main },
      { id: 'db', icon: 'database', label: 'PoE2DB', enabled: !!main },
      { id: 'mods', icon: 'scroll', label: this.i18n.t('item.tile.mods'), enabled: !!modsPage },
      { id: 'sim', icon: 'sliders', label: this.i18n.t('item.tile.simulator'), enabled: ['Normal', 'Magic', 'Rare'].includes(it.rarity) },
      { id: 'craft', icon: 'hammer', label: 'Craft of Exile', enabled: true },
    ];
    if (this.cfg.config().pob?.enabled) list.push({ id: 'upgrade', icon: 'search', label: this.i18n.t('item.tile.upgrade'), enabled: true });
    return list;
  });

  protected openTile(id: string): void {
    const it = this.state.item();
    if (!it) return;
    const wiki = (page: string) => 'https://www.poe2wiki.net/index.php?search=' + encodeURIComponent(page);
    const db = (page: string) => 'https://poe2db.tw/us/' + encodeURIComponent(page.replace(/ /g, '_'));
    const main = it.rarity === 'Unique' || !it.base ? it.name : it.base;
    if (id === 'wiki' && main) void bridge.files.openExternal(wiki(main));
    else if (id === 'db' && main) void bridge.files.openExternal(db(main));
    else if (id === 'mods') void bridge.files.openExternal(db(modifiersPage(it)) + '#ModifiersCalc');
    else if (id === 'sim') bridge.item.openInSimulator(this.lang.translate(this.state.raw())); // the simulator data is in English
    else if (id === 'craft') void bridge.item.craftOfExile(this.lang.translate(this.state.raw())); // Craft of Exile imports the English text
    else if (id === 'upgrade') bridge.pobTrader.openFromItem(this.lang.translate(this.state.raw())); // PoB2 reads the English text
    bridge.item.hide();
  }
}
