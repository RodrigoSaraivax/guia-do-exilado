import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { I18n } from '../i18n/i18n';
import { RegexState } from './regex.state';
import { PanelChip, PanelNeedChange, RegexSearchPanelComponent } from './regex-search-panel.component';
import { RegexVendorEquipComponent } from './regex-vendor-equip.component';
import { RegexVendorModsComponent } from './regex-vendor-mods.component';
import { VENDOR_CLASSES, VENDOR_GROUPS, VendorGroup, buildVendorRegex, optionAllowed } from './vendor-regex';

const FLASH_MS = 1800;
// Item properties go first in the summary, like in the search itself.
const PROP_GROUPS = ['rarity', 'defence', 'props'];

// Vendor Create screen: equipment on the left, modifiers in the middle, the search on the right (no trade, no "don't want").
@Component({
  selector: 'app-regex-vendor-create',
  imports: [RegexVendorEquipComponent, RegexVendorModsComponent, RegexSearchPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './regex-vendor-create.component.html',
  styleUrls: ['./regex-create.scss', './regex-vendor-create.component.scss'],
})
export class RegexVendorCreateComponent {
  private cfg = inject(ConfigService);
  private i18n = inject(I18n);
  protected readonly state = inject(RegexState);
  private flashTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    // The state outlives this screen, so a pending "copied" mark is cleared with the timer.
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.flashTimer);
      this.state.done.set('');
    });
  }

  // Options the class does not have are left out of the search.
  private readonly effectiveOptions = computed(() => {
    const cls = this.state.classes();
    return new Set([...this.state.options()].filter((k) => optionAllowed(cls, k.split(':')[0], k.split(':').slice(1).join(':'))));
  });

  protected readonly result = computed(() =>
    buildVendorRegex({
      classes: this.state.classes(),
      options: this.effectiveOptions(),
      modMode: this.state.modMode(),
      moveSpeed: this.state.moveSpeed(),
      minItemLevel: this.state.minItemLevel(),
      maxReqLevel: this.state.maxReqLevel(),
      lang: this.cfg.config().ui?.gameNames === 'pt' ? 'pt' : 'en',
    }),
  );

  private readonly picked = computed(() => {
    const cls = this.state.classes();
    const pick = (groups: VendorGroup[], has: (g: string, id: string) => boolean) =>
      groups.flatMap((g) => g.options.filter((o) => has(g.id, o.id)).map((o) => ({ group: g.id, id: o.id, name: this.state.label(o).main })));
    const all = pick(VENDOR_GROUPS, (g, id) => this.state.isOn(g, id) && optionAllowed(cls, g, id));
    return {
      classes: pick(VENDOR_CLASSES, (_g, id) => cls.has(id)),
      mods: [...all.filter((m) => PROP_GROUPS.includes(m.group)), ...all.filter((m) => !PROP_GROUPS.includes(m.group))],
    };
  });

  protected readonly chips = computed<PanelChip[]>(() => {
    const pk = this.picked();
    const t = (k: string, n: number) => this.i18n.t(k, { n });
    const s = this.state;
    return [
      ...pk.classes.map((c): PanelChip => ({ id: `c:${c.id}`, name: c.name, state: 'base' })),
      ...(s.minItemLevel() ? [{ id: 'ilvl', name: t('regex.explain.ilvl', s.minItemLevel()), state: 'base' } as PanelChip] : []),
      ...(s.maxReqLevel() ? [{ id: 'req', name: t('regex.explain.req', s.maxReqLevel()), state: 'base' } as PanelChip] : []),
      ...(s.moveSpeed() ? [{ id: 'move', name: t('regex.explain.move', s.moveSpeed()), state: 'want' } as PanelChip] : []),
      ...pk.mods.map((m): PanelChip => ({ id: `m:${m.group}:${m.id}`, name: m.name, state: 'want' })),
    ];
  });

  protected removeChip(id: string): void {
    if (id === 'move') this.state.moveSpeed.set(0);
    else if (id === 'ilvl') this.state.minItemLevel.set(0);
    else if (id === 'req') this.state.maxReqLevel.set(0);
    else if (id.startsWith('c:')) this.state.toggleClass(id.slice(2));
    else if (id.startsWith('m:')) {
      const [, group, ...rest] = id.split(':');
      this.state.toggleOption(group, rest.join(':'));
    }
  }

  protected setNeed(e: PanelNeedChange): void {
    this.state.modMode.set(e.mode === 'any' ? 'any' : 'all');
  }

  protected readonly suggestedName = computed(() => {
    const pk = this.picked();
    const eq = pk.classes.map((c) => c.name);
    const mods = pk.mods.map((m) => m.name);
    if (this.state.moveSpeed()) mods.unshift(this.i18n.t('regex.explain.move', { n: this.state.moveSpeed() }));
    const head = eq.length > 2 ? `${eq.slice(0, 2).join(', ')} +${eq.length - 2}` : eq.join(', ');
    const tail = mods.length > 2 ? `${mods.slice(0, 2).join(' + ')} +${mods.length - 2}` : mods.join(' + ');
    return [head, tail].filter(Boolean).join(' — ').slice(0, 80);
  });

  private flash(which: 'copy' | 'save' | 'star'): void {
    this.state.done.set(which);
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => this.state.done.set(''), FLASH_MS);
  }

  protected async copyNow(): Promise<void> {
    const text = this.result().text;
    // Over the game limit the search would be cut in the middle of a term and match the wrong items.
    if (!text || this.result().over) return;
    if (await bridge.clipboard.write(text).catch(() => false)) this.flash('copy');
    else this.state.flash(this.i18n.t('regex.copyFail'));
  }

  // Updates in place when a saved search was opened to edit (keeping its star unless "Save and favorite"); does not clear the selection.
  protected save(fav: boolean): void {
    const text = this.result().text;
    const name = (this.state.saveName().trim() || this.suggestedName()).trim();
    if (!text || !name || this.result().over) return;
    const sel = this.state.vendorSel();
    const fromId = this.state.fromSaved();
    // Saving the same search again updates it; a different one after a save is new (only a search opened to edit updates whatever changed).
    const prev = this.cfg.config().regex.saved.find((s) => s.id === fromId);
    const sameAsJustSaved = !prev || fromId !== this.state.justSavedId || prev.variants[0] === text;
    const id = prev && sameAsJustSaved ? prev.id : crypto.randomUUID();
    this.cfg.update((c) => {
      const old = c.regex.saved.find((s) => s.id === id);
      const saved = old
        ? c.regex.saved.map((s) => (s.id === old.id ? { ...s, name, variants: [text], fav: fav || !!s.fav, sel } : s))
        : [{ id, name, category: this.i18n.t('regex.vendor.category'), variants: [text], fav, sel }, ...c.regex.saved];
      return { ...c, regex: { ...c.regex, saved } };
    });
    this.state.fromSaved.set(id);
    this.state.justSavedId = id;
    this.flash(fav ? 'star' : 'save');
  }
}
