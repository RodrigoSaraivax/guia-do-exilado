import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { TrimmedIconDirective } from './trimmed-icon.directive';
import { CURRENCIES, FLUXES, OMENS, essenceType, maxSockets } from './craft-engine';
import type { Material, Omen } from './craft-types';
import { CraftState, Group } from './craft.state';

type MatTab = 'currencies' | 'essences' | 'desecrate' | 'alloys' | 'fluxes' | 'sockets' | 'omens';

@Component({
  selector: 'app-craft-materials',
  host: { style: 'display: contents' },
  imports: [TPipe, IconComponent, TrimmedIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './craft-materials.component.html',
  styleUrls: ['./shared.scss', './craft-materials.component.scss'],
})
export class CraftMaterialsComponent {
  protected readonly state = inject(CraftState);

  private groupsOf(tab: MatTab): Group[] {
    switch (tab) {
      case 'currencies':
        return CraftState.group(CURRENCIES, (m) => m.action);
      case 'essences':
        return CraftState.group(this.state.essenceMats(), (m) => essenceType(m.name));
      case 'desecrate':
        return this.state.bones().length ? [{ key: 'bones', list: this.state.bones() }] : [];
      case 'alloys':
        return CraftState.group(this.state.alloyMats(), (m) => m.name);
      case 'fluxes':
        return FLUXES.map((m) => ({ key: m.id, list: [m] }));
      case 'sockets':
        return CraftState.group(this.state.socketMats(), (m) => essenceType(m.name));
      default:
        return [];
    }
  }

  protected readonly tabs = computed(() => {
    const d = this.state.data();
    const t: { id: MatTab; label: string; icon: string[] }[] = [{ id: 'currencies', label: 'craft.currencies', icon: ['Chaos Orb'] }];
    const first = (names: (string | undefined)[]) => names.filter(Boolean) as string[];
    t.push({ id: 'essences', label: 'craft.essences', icon: first([...this.state.essenceMats().map((m) => m.name), 'Essence of Abrasion']) });
    t.push({ id: 'desecrate', label: 'craft.desecrate', icon: first([(this.state.bones()[1] ?? this.state.bones()[0])?.name, 'Preserved Rib']) });
    if (this.state.alloyMats().length) t.push({ id: 'alloys', label: 'craft.alloys', icon: first([this.state.alloyMats()[0].name]) });
    t.push({ id: 'fluxes', label: 'craft.fluxes', icon: ['Blazing Flux'] });
    if (d && maxSockets(d) > 0 && this.state.socketMats().length) t.push({ id: 'sockets', label: 'craft.augments', icon: first([...this.state.socketMats().map((m) => m.name), 'Desert Rune']) });
    t.push({ id: 'omens', label: 'craft.omens', icon: ['Omen of Whittling'] });
    return t;
  });

  // A search looks in every tab; otherwise only the chosen one ('all' shows them all).
  protected readonly sections = computed(() => {
    const q = this.state.matQuery().trim().toLowerCase();
    const tab = this.state.matTab();
    const usable = this.state.onlyUsable();
    const blocked = this.state.blocked();
    const hit = (n: string): boolean => !q || n.toLowerCase().includes(q) || this.state.shown(n).toLowerCase().includes(q);
    const out: { id: MatTab; label: string; icon: string[]; groups: Group[]; omens: Omen[] }[] = [];
    for (const t of this.tabs()) {
      if (!q && tab !== 'all' && t.id !== tab) continue;
      if (t.id === 'omens') {
        const omens = this.omenList().filter((o) => hit(o.name));
        if (omens.length) out.push({ ...t, groups: [], omens });
        continue;
      }
      const groups = this.groupsOf(t.id)
        .map((g) => (usable ? { ...g, list: g.list.filter((m) => !blocked.has(m.id)) } : g))
        .filter((g) => g.list.length && g.list.some((m) => hit(m.name)));
      if (groups.length) out.push({ ...t, groups, omens: [] });
    }
    return out;
  });

  protected readonly counts = computed(() => {
    const blocked = this.state.blocked();
    const all = this.state.allMats();
    return { ok: all.filter((m) => !blocked.has(m.id)).length, total: all.length };
  });

  protected pickTab(id: string): void {
    this.state.matTab.set(id);
    this.state.savePref('gde.craft.tab', id);
  }

  protected setUsable(on: boolean): void {
    this.state.onlyUsable.set(on);
    this.state.savePref('gde.craft.usable', on ? '1' : '');
  }

  // The card follows the mouse, then falls back to the material in hand.
  protected readonly focus = computed(() => this.state.hover() ?? this.state.sel());

  protected readonly omenList = computed(() => OMENS);

  protected choose(m: Material, ev?: MouseEvent): void {
    if (ev) {
      this.state.mx = ev.clientX;
      this.state.my = ev.clientY;
    }
    this.state.sel.set(this.state.sel()?.id === m.id ? null : m);
  }

  // Omens for other currencies and the opposite side (Sinistral x Dextral) are removed.
  protected chooseOmen(o: Omen): void {
    const cur = this.state.omens();
    if (cur.some((x) => x.id === o.id)) {
      this.state.omens.set(cur.filter((x) => x.id !== o.id));
      return;
    }
    const side = o.effect === 'sinistral' || o.effect === 'dextral';
    this.state.omens.set([...cur.filter((x) => x.actions.some((a) => o.actions.includes(a)) && !(side && (x.effect === 'sinistral' || x.effect === 'dextral'))), o]);
  }

  protected omenOn(o: Omen): boolean {
    return this.state.omens().some((x) => x.id === o.id);
  }

  protected clearOmens(): void {
    this.state.omens.set([]);
  }

  protected tierShort(m: Material): string {
    return this.state.tierLabel(m).charAt(0).toUpperCase();
  }

}
