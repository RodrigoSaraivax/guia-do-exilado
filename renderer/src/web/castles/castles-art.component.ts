import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { CastleFaction } from '../../../../ipc/types';
import { factionInfo } from './castles-data';

// Our faction glyphs (32x32): Ezomyte tower over the river, Maraketh sun over the dunes, Karui island over the waves.
@Component({
  selector: 'svg[cwGlyph]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { viewBox: '0 0 32 32' },
  template: `
    @switch (cwGlyph()) {
      @case ('Ezomyte') {
        <svg:path d="M12.5 23V12.5L11 11V6.5h2.2v2h1.9v-2h1.8v2h1.9v-2H21V11l-1.5 1.5V23z" fill="currentColor" />
        <svg:path d="M15 23v-3.2a1 1 0 0 1 2 0V23z" fill="#141210" />
        <svg:rect x="15.2" y="13" width="1.6" height="2.6" rx=".6" fill="#141210" />
        <svg:path d="M7 26.2c1.5-1.2 3-1.2 4.5 0s3 1.2 4.5 0 3-1.2 4.5 0 3 1.2 4.5 0" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
      }
      @case ('Maraketh') {
        <svg:circle cx="16" cy="13" r="4.2" fill="currentColor" />
        <svg:path d="M16 5.2v2M8.2 13h2M21.8 13h2M10.5 7.5l1.4 1.4M21.5 7.5l-1.4 1.4M10.5 18.5l1.4-1.4M21.5 18.5l-1.4-1.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
        <svg:path d="M5.5 25.5c3.5-3.6 7-3.6 10.5 0 3.5-3.6 7-3.6 10.5 0z" fill="currentColor" />
      }
      @default {
        <svg:path d="M7 22.5l6-11 3 4.6 2.6-3.8 6.4 10.2z" fill="currentColor" />
        <svg:path d="M13 11.5l1.7 3.1-1.7 1-1.7-1z" fill="#141210" opacity=".55" />
        <svg:path d="M6 26c1.7-1.3 3.3-1.3 5 0s3.3 1.3 5 0 3.3-1.3 5 0 3.3 1.3 5 0" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
      }
    }
  `,
})
class CastlesGlyphComponent {
  readonly cwGlyph = input.required<CastleFaction>();
}

// Faction medal: dark disc, faction ring and glyph. Same look as on the map.
@Component({
  selector: 'app-castles-emblem',
  imports: [CastlesGlyphComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: inline-flex; flex: none' },
  template: `
    <svg [attr.width]="size()" [attr.height]="size()" viewBox="-20 -20 40 40" [style.color]="color()" aria-hidden="true">
      <circle r="18.5" fill="#000" fill-opacity=".45" />
      <circle r="17" fill="#151311" [attr.stroke]="color()" stroke-width="2.4" />
      <circle r="15.8" [attr.fill]="color()" fill-opacity=".16" />
      <svg [cwGlyph]="faction()" x="-15.3" y="-16.2" width="30.6" height="30.6" />
    </svg>
  `,
})
export class CastlesEmblemComponent {
  readonly faction = input.required<CastleFaction>();
  readonly size = input(22);
  protected readonly color = computed(() => factionInfo(this.faction()).medal);
}

export type CastleMark = 'crown' | 'danger' | 'fort' | 'safe' | 'strength' | 'moon' | 'front';

// Small marks shared by the map, its panel and legend, the HUD card and the war guide.
@Component({
  selector: 'app-castles-mark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: inline-flex; flex: none' },
  template: `
    <svg [attr.width]="size()" [attr.height]="size()" viewBox="0 0 24 24" aria-hidden="true">
      @switch (kind()) {
        @case ('crown') {
          <path d="M3 18l1.5-10 5 4.5L12 5l2.5 7.5 5-4.5L21 18z" fill="#ffd98a" stroke="#6b4512" stroke-width="1.4" stroke-linejoin="round" />
          <rect x="3" y="18.5" width="18" height="2.6" rx="1" fill="#ffd98a" stroke="#6b4512" stroke-width="1.2" />
        }
        @case ('danger') {
          <path d="M12 2.5L22.5 21H1.5z" fill="#ff4a36" stroke="#2a0805" stroke-width="1.5" stroke-linejoin="round" />
          <rect x="10.8" y="8.5" width="2.4" height="7" rx="1" fill="#fff" />
          <circle cx="12" cy="18" r="1.4" fill="#fff" />
        }
        @case ('fort') {
          <rect x="6" y="6" width="12" height="12" fill="none" stroke="#c9a46a" stroke-width="1.8" transform="rotate(45 12 12)" />
        }
        @case ('strength') {
          <rect x="3" y="14" width="4" height="7" rx="1" fill="#d0a36c" />
          <rect x="10" y="9" width="4" height="12" rx="1" fill="#d0a36c" />
          <rect x="17" y="4" width="4" height="17" rx="1" fill="#86603a" />
        }
        @case ('moon') {
          <circle cx="12" cy="12" r="8" fill="#5a0f12" stroke="#ff5a4a" stroke-width="1.6" />
          <circle cx="15.5" cy="9.5" r="6.5" fill="#24201c" />
        }
        @case ('front') {
          <line x1="1" y1="12" x2="23" y2="12" stroke="#d9b36c" stroke-width="2.2" stroke-dasharray="4 3" />
        }
        @default {
          <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#8fd49a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
        }
      }
    </svg>
  `,
})
export class CastlesMarkComponent {
  readonly kind = input.required<CastleMark>();
  readonly size = input(18);
}
