import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from './icon.component';
import { SlideIndicatorDirective } from './slide-indicator.directive';

export interface SideNavItem {
  id: string;
  label: string;
  icon: string;
  count?: number;
  section?: string;
  image?: string;
  /** Copper highlight, for an entry that stands apart from the list (the author's filters). */
  accent?: boolean;
}

const COLLAPSED_KEY = 'gde.sidenav.collapsed';

function savedCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

// One choice for every side menu.
const collapsedState = signal(savedCollapsed());

@Component({
  selector: 'app-side-nav',
  imports: [TPipe, IconComponent, SlideIndicatorDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './side-nav.component.html',
  styleUrl: './side-nav.component.scss',
  host: { '[class.collapsed]': 'collapsed()', '[class.one-line]': 'oneLine() && !collapsed()' },
})
export class SideNavComponent {
  readonly title = input.required<string>();
  readonly items = input.required<readonly SideNavItem[]>();
  readonly active = input<string>('');
  readonly oneLine = input(false);
  readonly select = output<string>();

  protected startsSection(index: number): boolean {
    const list = this.items();
    const section = list[index]?.section;
    return !!section && section !== list[index - 1]?.section;
  }

  protected readonly collapsed = collapsedState.asReadonly();

  protected toggle(): void {
    collapsedState.update((v) => !v);
    try {
      localStorage.setItem(COLLAPSED_KEY, collapsedState() ? '1' : '0');
    } catch {
      /* no storage: it just does not remember */
    }
  }
}
