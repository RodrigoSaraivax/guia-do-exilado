// Side menu: every screen is always visible, under its group's caption.
type NavGroupId = 'featured' | 'progress' | 'items' | 'market' | 'more';
// Featured entries carry their own colour.
type NavTone = 'war' | 'market' | 'help';

export interface NavLink {
  readonly path: string;
  // Screens that live inside /ferramentas or /servicos are picked by ?tab=.
  readonly tab?: string;
  // Other ?tab= values shown as tabs inside the same screen (Tools: Alarms and Notes; Services: Market, My listings and History).
  readonly alsoTabs?: readonly string[];
  readonly icon: string;
  readonly label: string;
  readonly tone?: NavTone;
}

export interface NavGroup {
  readonly id: NavGroupId;
  readonly label: string;
  readonly links: readonly NavLink[];
}

const TOOLS = '/ferramentas';
const SERVICES = '/servicos';
export const CASTLES = '/castelos';
// The screen each tabbed page opens with no (or an unknown) ?tab=.
const DEFAULT_TAB: Readonly<Record<string, string>> = { [TOOLS]: 'macros', [SERVICES]: 'services' };
// The tabs shown inside the Tools screen; Craft, Anoints and Live search have their own menu entries.
export const TOOLS_PAGE_TABS: readonly string[] = ['macros', 'alarm', 'notes'];

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    id: 'featured',
    label: 'nav.group.featured',
    links: [
      { path: '/ajuda', icon: 'help', label: 'nav.help', tone: 'help' },
      { path: CASTLES, icon: 'castle', label: 'nav.castles', tone: 'war' },
      { path: SERVICES, tab: 'services', alsoTabs: ['market', 'mine', 'history'], icon: 'scale', label: 'nav.group.services', tone: 'market' },
      { path: '/patrimonio', icon: 'bag', label: 'nav.patrimony', tone: 'market' },
    ],
  },
  {
    id: 'progress',
    label: 'nav.group.progress',
    links: [
      { path: '/campanha', icon: 'map', label: 'nav.campaign' },
      { path: '/minha-build', icon: 'route', label: 'nav.myBuild' },
      { path: '/meu-personagem', icon: 'hood', label: 'nav.myCharacter' },
      { path: '/builds', icon: 'swords', label: 'nav.builds' },
      { path: '/guias', icon: 'book', label: 'nav.guides' },
    ],
  },
  {
    id: 'items',
    label: 'nav.group.items',
    links: [
      { path: '/regex', icon: 'search', label: 'nav.regex' },
      { path: '/filtro', icon: 'layers', label: 'nav.lootfilter' },
      { path: '/upgrader', icon: 'gem', label: 'nav.upgrader' },
      { path: TOOLS, tab: 'craft', icon: 'hammer', label: 'nav.craft' },
      { path: TOOLS, tab: 'anoints', icon: 'drop', label: 'anoints.title' },
    ],
  },
  {
    id: 'market',
    label: 'nav.group.market',
    links: [
      { path: '/economia', icon: 'coins', label: 'nav.economy' },
      { path: TOOLS, tab: 'live', icon: 'bell', label: 'live.title' },
    ],
  },
  {
    id: 'more',
    label: 'nav.group.more',
    links: [
      { path: TOOLS, tab: 'macros', alsoTabs: ['alarm', 'notes'], icon: 'wrench', label: 'nav.tools' },
    ],
  },
];

export interface NavMatch {
  readonly group: NavGroup;
  readonly link: NavLink;
}

const linkTabs = (l: NavLink): readonly (string | null)[] => [l.tab ?? null, ...(l.alsoTabs ?? [])];

// Finds the screen for a path like '/ferramentas' plus its ?tab=; null for screens outside the groups (Settings).
export function findNav(path: string, tab: string | null): NavMatch | null {
  // An unknown ?tab= opens the page's first screen, so the menu must point there too.
  const fallback = DEFAULT_TAB[path];
  const known = tab && NAV_GROUPS.some((g) => g.links.some((l) => l.path === path && linkTabs(l).includes(tab)));
  const wanted = fallback ? (known ? tab : fallback) : null;
  for (const group of NAV_GROUPS) {
    const link = group.links.find((l) => l.path === path && linkTabs(l).includes(wanted));
    if (link) return { group, link };
  }
  return null;
}

export const linkKey = (l: NavLink): string => (l.tab ? `${l.path}?tab=${l.tab}` : l.path);
