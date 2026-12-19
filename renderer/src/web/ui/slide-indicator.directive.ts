import { DestroyRef, Directive, ElementRef, afterNextRender, inject, input } from '@angular/core';

// Sets --ind-x/-y/-w/-h on the host too, so other decorations (the campaign's lit rail) can follow the same spot.
@Directive({
  selector: '[appSlideInd]',
  host: { class: 'has-ind' },
})
export class SlideIndicatorDirective {
  /** Selector of the active child. */
  readonly appSlideInd = input<string>('');
  readonly slideAxis = input<'x' | 'y'>('x');

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly destroyRef = inject(DestroyRef);
  private marker?: HTMLSpanElement;
  private placed = false;
  private frame = 0;
  private destroyed = false;

  constructor() {
    afterNextRender(() => this.attach());
  }

  private attach(): void {
    const host = this.host;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    const marker = document.createElement('span');
    marker.className = 'slide-ind instant' + (this.slideAxis() === 'y' ? ' slide-ind--y' : '');
    marker.setAttribute('aria-hidden', 'true');
    host.appendChild(marker);
    this.marker = marker;
    this.place();
    const schedule = () => {
      cancelAnimationFrame(this.frame);
      this.frame = requestAnimationFrame(() => this.place());
    };
    // The marker's own class changes must not wake the observer, or it would loop.
    const mutations = new MutationObserver((records) => {
      if (records.some((r) => r.target !== marker)) schedule();
    });
    mutations.observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    const resize = new ResizeObserver(schedule);
    resize.observe(host);
    void document.fonts?.ready.then(() => {
      if (!this.destroyed) schedule();
    });
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      cancelAnimationFrame(this.frame);
      mutations.disconnect();
      resize.disconnect();
      marker.remove();
    });
  }

  private place(): void {
    const marker = this.marker;
    if (!marker) return;
    const active = this.host.querySelector<HTMLElement>(this.appSlideInd() || '.on, .active');
    if (!active || !active.offsetParent) {
      marker.classList.add('hidden');
      // Clear the spot too, or decorations that follow it (the lit rail) keep the old place.
      for (const v of ['--ind-x', '--ind-y', '--ind-w', '--ind-h']) this.host.style.removeProperty(v);
      return;
    }
    const host = this.host.getBoundingClientRect();
    const box = active.getBoundingClientRect();
    const style = this.host.style;
    // The marker sits inside the host's border, so the border width comes off.
    const x = box.left - host.left - this.host.clientLeft + this.host.scrollLeft;
    const y = box.top - host.top - this.host.clientTop + this.host.scrollTop;
    style.setProperty('--ind-x', `${x}px`);
    style.setProperty('--ind-y', `${y}px`);
    style.setProperty('--ind-w', `${box.width}px`);
    style.setProperty('--ind-h', `${box.height}px`);
    if (marker.classList.contains('hidden')) marker.classList.remove('hidden');
    if (!this.placed) {
      this.placed = true;
      // Jump into place the first time; slide from the next change on.
      requestAnimationFrame(() => marker.classList.remove('instant'));
    }
  }
}
