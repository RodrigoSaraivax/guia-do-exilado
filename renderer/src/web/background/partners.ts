// Content creators who help spread the project (Settings › Community and the footer card).
export interface PartnerLink {
  kind: 'twitch' | 'youtube';
  // https only (main/src/app/ipc.cjs)
  url: string;
}

export interface Partner {
  name: string;
  // The first one is what the footer card opens.
  links: readonly PartnerLink[];
}

export const PARTNERS: readonly Partner[] = [
  {
    name: 'ChibaTTV',
    links: [
      { kind: 'twitch', url: 'https://www.twitch.tv/chibattv' },
      { kind: 'youtube', url: 'https://www.youtube.com/@ChibaTTV' },
    ],
  },
  {
    name: 'Bjotão PoE',
    links: [
      { kind: 'twitch', url: 'https://www.twitch.tv/bjotao' },
      { kind: 'youtube', url: 'https://www.youtube.com/@bjotao' },
    ],
  },
  {
    name: 'Bording',
    links: [
      { kind: 'twitch', url: 'https://www.twitch.tv/bordinng' },
      { kind: 'youtube', url: 'https://www.youtube.com/@BordingPOE' },
    ],
  },
];
