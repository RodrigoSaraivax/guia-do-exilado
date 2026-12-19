import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { CastleFaction } from '../../../../ipc/types';
import type { CastleTier } from './castles-data';

// One shape of the faction shield (viewBox 0 0 100 110).
export interface ShieldPart {
  d: string;
  fill: string;
}

interface ShieldColors {
  // Outer rim, inner field (also the gate and windows) and the castle.
  rim: string;
  field: string;
  keep: string;
}

const COLORS: Record<CastleFaction, ShieldColors> = {
  Karui: { rim: '#24ad4a', field: '#032b12', keep: '#5cd35e' },
  Ezomyte: { rim: '#2275d1', field: '#031c46', keep: '#459aea' },
  Maraketh: { rim: '#cf932b', field: '#452806', keep: '#ebb54c' },
};

export const SHIELD_VIEW_W = 100;
export const SHIELD_VIEW_H = 110;
const SHIELD = 'M17 3H83Q86 12 97 18V57Q95 85 50 108Q5 85 3 57V18Q14 12 17 3Z';
const INNER = 'M20.5 9H79.5Q82 15.5 91 20.5V57Q89 81 50 101Q11 81 9 57V20.5Q18 15.5 20.5 9Z';
const KEEP = [
  'M39 33V22h4.5v4h4v-4h5v4h4v-4H61v11l-3 3V60H42V36z',
  'M20 54V39.5h4v3.5h3.5v-3.5h4v3.5H35v-3.5h4V54l-2 2v16H22V56z',
  'M61 54V39.5h4v3.5h3.5v-3.5h4v3.5H76v-3.5h4V54l-2 2v16H63V56z',
  'M37 58h26v14H37z',
  'M19 70h62v6H19z',
];
const OPENINGS = ['M44 76V67a6 6 0 0 1 12 0v9z', 'M47.5 41v-4a2.5 2.5 0 0 1 5 0v4z', 'M25.5 61v-4a2 2 0 0 1 4 0v4z', 'M70.5 61v-4a2 2 0 0 1 4 0v4z'];

// The author's shield art, coloured by faction.
export function shieldParts(faction: CastleFaction): ShieldPart[] {
  const c = COLORS[faction] ?? COLORS.Ezomyte;
  return [
    { d: SHIELD, fill: c.rim },
    { d: INNER, fill: c.field },
    ...KEEP.map((d) => ({ d, fill: c.keep })),
    ...OPENINGS.map((d) => ({ d, fill: c.field })),
  ];
}

// Size tier as 1, 2 or 3 pips centred on x = 0.
export const pipXs = (tier: CastleTier, gap: number): number[] => Array.from({ length: tier + 1 }, (_, i) => (i - tier / 2) * gap);

export const PIP_FILL = '#f3e3c2';
export const PIP_STROKE = '#1d150e';

// Shield with its tier pips as an icon (lists, legend, detail card).
@Component({
  selector: 'svg[cwShield]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { viewBox: '0 0 100 128', 'aria-hidden': 'true' },
  template: `
    @for (p of parts(); track $index) {
      <svg:path [attr.d]="p.d" [attr.fill]="p.fill" />
    }
    @for (x of pips(); track $index) {
      <svg:circle [attr.cx]="50 + x" cy="119" r="5.5" [attr.fill]="pipFill" [attr.stroke]="pipStroke" stroke-width="2" />
    }
  `,
})
export class CastlesShieldComponent {
  readonly cwShield = input.required<CastleFaction>();
  readonly tier = input<CastleTier>(1);
  protected readonly pipFill = PIP_FILL;
  protected readonly pipStroke = PIP_STROKE;
  protected readonly parts = computed(() => shieldParts(this.cwShield()));
  protected readonly pips = computed(() => pipXs(this.tier(), 16));
}
