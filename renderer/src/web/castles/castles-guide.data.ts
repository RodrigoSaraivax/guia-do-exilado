// "How the war works" guide of the Castles tab; text lives in i18n (castles.g.*), drawings are inline SVG (viewBox 0 0 40 40).

export interface GuideShape {
  readonly d: string;
  readonly fill?: string;
  readonly stroke?: string;
  readonly sw?: number;
}

export type GuideIcon = 'keep' | 'tent' | 'flag' | 'crown' | 'catapult' | 'shield' | 'chest';

const circle = (cx: number, cy: number, r: number): string => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
const INK = '#1d150e';
const STONE = '#efe2c4';

export const GUIDE_ICONS: Readonly<Record<GuideIcon, readonly GuideShape[]>> = {
  keep: [
    { d: 'M4 36V22v-3h2v3h2v-3h2v3h2v-3h2v3V36z M28 36V22v-3h2v3h2v-3h2v3h2v-3h2v3V36z', fill: STONE, stroke: INK, sw: 1.2 },
    { d: 'M12 36V12v-3h2.6v3h2.6v-3h2.6v3h2.6v-3h2.6v3h2.6v-3V36z', fill: STONE, stroke: INK, sw: 1.2 },
    { d: 'M17 36v-5a3 3 0 0 1 6 0v5z', fill: '#3a2615' },
    { d: 'M20 9V1', stroke: INK, sw: 1.2 },
    { d: 'M20 1h7l-2 2 2 2h-7z', fill: '#d9a03e', stroke: INK, sw: 0.8 },
  ],
  tent: [
    { d: 'M20 6 4 34h32z', fill: '#3a2a1c', stroke: '#d0a36c', sw: 1.6 },
    { d: 'M14 34l6-12 6 12', fill: '#1b140e', stroke: '#d0a36c', sw: 1.4 },
    { d: 'M20 6V1h6l-2 2 2 2h-6', fill: '#ff9b4a' },
  ],
  flag: [
    { d: 'M10 4v32', stroke: '#d0a36c', sw: 2 },
    { d: 'M10 5h20l-5 6 5 6H10z', fill: '#c98a52' },
  ],
  crown: [
    { d: 'M6 30 4 12l9 8 7-12 7 12 9-8-2 18z', fill: '#e6b97a', stroke: '#3a2615', sw: 1.4 },
    { d: circle(20, 22, 2.5), fill: '#9a2a18' },
  ],
  catapult: [
    { d: 'M6 32h28M10 32l4-10h12l4 10', stroke: '#d0a36c', sw: 2 },
    { d: 'M20 22 30 8', stroke: '#e6b97a', sw: 2.4 },
    { d: circle(31, 7, 3.5), fill: '#9a8466' },
    { d: circle(12, 33, 3), fill: '#3a2a1c', stroke: '#d0a36c', sw: 1 },
    { d: circle(28, 33, 3), fill: '#3a2a1c', stroke: '#d0a36c', sw: 1 },
  ],
  shield: [
    { d: 'M20 4 6 9v10c0 9 6 14 14 17 8-3 14-8 14-17V9z', fill: '#2a3a52', stroke: '#d0a36c', sw: 1.6 },
    { d: 'M20 10v20M12 18h16', stroke: '#d0a36c', sw: 1.6 },
  ],
  chest: [
    { d: 'M8 16h24a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V18a2 2 0 0 1 2-2z', fill: '#6b4524', stroke: '#e6b97a', sw: 1.4 },
    { d: 'M6 16q14-12 28 0', fill: '#7d5229', stroke: '#e6b97a', sw: 1.4 },
    { d: 'M18 19h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z', fill: '#e6b97a' },
  ],
};

export interface GuideMilestone {
  readonly id: string;
  readonly icon: GuideIcon;
  readonly quests?: boolean;
  readonly now?: boolean;
}

export const GUIDE_ROAD: readonly GuideMilestone[] = [
  { id: 'm1', icon: 'tent', quests: true },
  { id: 'm2', icon: 'flag' },
  { id: 'm3', icon: 'crown' },
  { id: 'm4', icon: 'keep', now: true },
];

// A line is a run of text pieces; some are bold. Keys: castles.g.<id>.<n>, n from 1.
interface GuidePart {
  readonly key: string;
  readonly bold: boolean;
}

export interface GuideBoard {
  readonly id: string;
  readonly icon: GuideIcon;
  readonly numbered: boolean;
  readonly lines: readonly (readonly GuidePart[])[];
}

// Pattern letters: n = normal piece, b = bold piece.
const line = (id: string, pattern: string): readonly GuidePart[] => [...pattern].map((c, i) => ({ key: `castles.g.${id}.${i + 1}`, bold: c === 'b' }));

export const GUIDE_BOARDS: readonly GuideBoard[] = [
  {
    id: 'take',
    icon: 'catapult',
    numbered: true,
    lines: [line('take1', 'nbn'), line('take2', 'nbn'), line('take3', 'nbn'), line('take4', 'nbn'), line('take5', 'nbn')],
  },
  {
    id: 'hold',
    icon: 'shield',
    numbered: false,
    lines: [line('hold1', 'bn'), line('hold2', 'nbn'), line('hold3', 'bn'), line('hold4', 'n')],
  },
  {
    id: 'gain',
    icon: 'chest',
    numbered: false,
    lines: [line('gain1', 'bn'), line('gain2', 'bn'), line('gain3', 'bnbn'), line('gain4', 'bn')],
  },
];

export const GUIDE_VS_YES = ['castles.g.yes1', 'castles.g.yes2', 'castles.g.yes3'] as const;
export const GUIDE_VS_NO = ['castles.g.no1', 'castles.g.no2', 'castles.g.no3'] as const;
export const GUIDE_TIPS = [1, 2, 3, 4].map((n) => ({ b: `castles.g.tip${n}.b`, t: `castles.g.tip${n}.t` }));
