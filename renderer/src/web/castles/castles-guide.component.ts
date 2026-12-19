import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, inject } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { GUIDE_BOARDS, GUIDE_ICONS, GuideIcon, GuideShape, GUIDE_ROAD, GUIDE_TIPS, GUIDE_VS_NO, GUIDE_VS_YES } from './castles-guide.data';

@Component({
  selector: 'app-castles-guide',
  imports: [NgTemplateOutlet, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './castles-guide.component.html',
  styleUrl: './castles-guide.component.scss',
})
export class CastlesGuideComponent {
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly road = GUIDE_ROAD;
  protected readonly boards = GUIDE_BOARDS;
  protected readonly yes = GUIDE_VS_YES;
  protected readonly no = GUIDE_VS_NO;
  protected readonly tips = GUIDE_TIPS;

  protected shapes(kind: GuideIcon): readonly GuideShape[] {
    return GUIDE_ICONS[kind];
  }

  // The tab scrolls inside the app's content area, not the window.
  open(): void {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.host.nativeElement.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
  }
}
