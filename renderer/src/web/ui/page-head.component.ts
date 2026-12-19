import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { SlideIndicatorDirective } from './slide-indicator.directive';

export interface PageHeadTab {
  id: string;
  label: string;
  // Already translated (game names); used instead of `label`.
  text?: string;
  end?: boolean;
}

@Component({
  selector: 'app-page-head',
  imports: [TPipe, SlideIndicatorDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './page-head.component.html',
  styleUrl: './page-head.component.scss',
})
export class PageHeadComponent {
  readonly title = input('');
  readonly tabs = input<readonly PageHeadTab[]>([]);
  readonly active = input<string>('');
  readonly select = output<string>();
}
