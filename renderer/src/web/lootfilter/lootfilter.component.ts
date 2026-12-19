import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { PageHeadComponent } from '../ui/page-head.component';
import { SelectComponent, SelectOption } from '../ui/select.component';
import { SideNavComponent, SideNavItem } from '../ui/side-nav.component';
import { LootfilterChangesComponent } from './lootfilter-changes.component';
import { LootfilterSearchComponent } from './lootfilter-search.component';
import { LootfilterTiersComponent } from './lootfilter-tiers.component';
import { FilterGroup } from './lootfilter-groups';
import { LootfilterHelpComponent } from './lootfilter-help.component';
import { LootfilterAuthorComponent } from './lootfilter-author.component';
import { AUTHOR, CHANGES, HELP, LootfilterState } from './lootfilter.state';

const titleCase = (code: string): string =>
  code
    .toLowerCase()
    .split('-')
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');

// Written as FilterBlade shows them, in both languages, so the player finds the same name there.
const strictnessName = (code: string): string => {
  const plain = code.replace(/^\d+-/, '');
  return plain === 'SEMI-STRICT' ? 'Semi-Strict' : titleCase(plain);
};

@Component({
  selector: 'app-lootfilter',
  imports: [TPipe, IconComponent, PageHeadComponent, SelectComponent, SideNavComponent, LootfilterTiersComponent, LootfilterSearchComponent, LootfilterChangesComponent, LootfilterHelpComponent, LootfilterAuthorComponent],
  providers: [LootfilterState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './lootfilter.component.html',
  styleUrl: './lootfilter.component.scss',
})
export class LootfilterComponent implements OnInit {
  private i18n = inject(I18n);
  protected readonly state = inject(LootfilterState);
  protected readonly CHANGES = CHANGES;
  protected readonly HELP = HELP;
  protected readonly AUTHOR = AUTHOR;

  protected readonly navItems = computed<SideNavItem[]>(() => [
    { id: AUTHOR, icon: 'shield', label: 'lf.zh.title', accent: true },
    { id: HELP, icon: 'help', label: 'lf.howTo' },
    { id: CHANGES, icon: 'list', label: 'lf.changes', count: this.state.view()?.intents.length ?? 0 },
    ...this.state.groups().map((g) => ({
      id: g.id,
      icon: g.icon,
      label: g.label,
      count: g.tiers.length,
      section: g.section,
      image: this.groupImage(g),
    })),
  ]);

  protected groupImage(g: FilterGroup): string {
    for (const t of g.tiers) for (const b of t.bases) {
      const src = this.state.icons.get(b);
      if (src) return src;
    }
    return '';
  }

  protected readonly filterOptions = computed<SelectOption[]>(() =>
    (this.state.status()?.online ?? []).map((f) => ({ value: f.file, label: f.version ? `${f.name} (${f.version})` : f.name })),
  );

  protected readonly appliedText = computed(() => {
    const at = this.state.status()?.appliedAt;
    if (!at) return this.i18n.t('lf.neverApplied');
    const time = new Date(at).toLocaleTimeString(this.i18n.locale(), { hour: '2-digit', minute: '2-digit' });
    return this.i18n.t('lf.appliedAt', { time });
  });

  // Read from the filter header; changing them stays on FilterBlade.
  protected readonly picks = computed(() => {
    const v = this.state.view();
    if (!v) return [];
    const out: string[] = [];
    if (v.strictness) out.push(this.i18n.t('lf.strictness', { name: strictnessName(v.strictness) }));
    if (v.style) out.push(this.i18n.t('lf.style', { name: v.style === 'DEFAULT' ? this.i18n.t('lf.styleDefault') : titleCase(v.style) }));
    return out;
  });

  ngOnInit(): void {
    void this.state.start();
  }

  protected openEntry(id: string): void {
    this.state.query.set('');
    this.state.open.set(id);
  }

  protected onSearch(value: string): void {
    this.state.query.set(value);
  }
}
