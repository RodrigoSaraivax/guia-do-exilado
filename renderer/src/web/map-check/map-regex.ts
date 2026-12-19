import type { MapModDef } from '../../parser/map-parser';
import { AFFIX_PREFIX_EN, AFFIX_PT, AFFIX_SUFFIX_EN, NAME_FIRST, NAME_PT, NAME_SECOND } from './waystone-names';

export type MapLang = 'en' | 'pt';

// PoE2 search: quoted terms with a space = AND; "a|b" = OR; "!a|b" = NOT. 250 character limit.
// Each mod gets the shortest English snippet not found in any other mod or in the lines every waystone has.

export const SEARCH_LIMIT = 250;

const COMMON = [
  'waystone (tier #)',
  'waystone drop chance',
  'item quantity',
  'item rarity',
  'monster pack size',
  'pack size',
  'monster rarity',
  'monster effectiveness',
  'monster level',
  'magic monsters',
  'rare monsters',
  'experience gained',
  'revives available',
  'item level',
  'corrupted',
  'unidentified',
  'unmodifiable',
  'sanctified',
  'waystone',
  'can be used in a map device, allowing you to enter a map. waystones can only be used once.',
  // Extra lines of the current mods (poe2db, Waystones):
  '# more waystones found in area',
  '# more rarity of items found in this area',
  '# more pack size',
  '# more magic and rare monsters',
  'rare monsters have # more chance of monster modifiers',
  'monsters have # more effectiveness',
  '# increased rare monsters',
  '# increased waystones found in area',
];

// Portuguese client text, only so tokens do not hit these lines by mistake.
const COMMON_PT = [
  'nível da pedra-guia',
  'chance de obtenção de pedra-guia',
  'quantidade de itens',
  'raridade de itens',
  'tamanho de grupos de monstros',
  'raridade de monstros',
  'efetividade do monstro',
  'renascimentos disponíveis',
  'nível do item',
  'corrompido',
  'não identificado',
  'pedra-guia',
  'pedras-guia encontradas na área',
  'raridade de itens encontrados nesta área',
  'tamanho de grupos',
  'monstros mágicos e raros',
  'modificadores de monstros',
  'efetividade',
  'monstros raros',
];

// A magic waystone is named after its affixes ("Painful Waystone of Sleet").
const MAGIC_EN = [...AFFIX_PREFIX_EN.map((p) => p + ' waystone'), ...AFFIX_SUFFIX_EN.map((x) => 'waystone ' + x)];
const MAGIC_PT = AFFIX_PT.flatMap((a) => ['pedra-guia ' + a, a + ' pedra-guia']);

// "#" marks where the item has a number.
function plain(pattern: string): string {
  return pattern.toLowerCase().replace(/\s+/g, ' ').trim();
}

// The token cannot cross a "#" (e.g. "have 1 additional").
function segments(line: string): string[] {
  return line
    .split('#')
    .map((p) => p.trim())
    .filter(Boolean);
}

const PT_WORDS = NAME_PT.map((w) => w.toLowerCase());
const ends = (part: string) => {
  const rx = new RegExp(part + '$');
  return PT_WORDS.some((w) => rx.test(w));
};
const starts = (part: string) => {
  const rx = new RegExp('^' + part);
  return PT_WORDS.some((w) => rx.test(w));
};

// Portuguese names join two words in either order, with or without a space ("EmblemaCósmico"),
// so a snippet must not fit inside a word nor across the joint.
function hitsNamePt(tok: string): boolean {
  const rx = new RegExp(tok);
  if (!tok.includes(' ') && PT_WORDS.some((w) => rx.test(w))) return true;
  for (let i = 1; i < tok.length; i++) {
    // Glued joint: "...end" + "start...".
    if (!tok.slice(0, i).includes(' ') && !tok.slice(i).includes(' ') && ends(tok.slice(0, i)) && starts(tok.slice(i))) return true;
    // Spaced joint: the space itself, or a "." standing in for it.
    if ((tok[i] === ' ' || tok[i] === '.') && i + 1 < tok.length) {
      const left = tok.slice(0, i);
      const right = tok.slice(i + 1);
      if (!left.includes(' ') && !right.includes(' ') && ends(left) && starts(right)) return true;
    }
  }
  return false;
}

// Portuguese: accented letters become "." (the game search accepts regex); tokens of at least 4 characters.
function buildMapTokensPt(defs: MapModDef[]): Map<string, string> {
  const texts = defs.map((d) => {
    const variants = (d.ptPatterns ?? []).map((p) => p.map(plain));
    return { id: d.id, variants, lines: variants.flat() };
  });
  const out = new Map<string, string>();
  const dotted = (seg: string) => seg.replace(/[^a-z' #-]/g, '.');
  for (const { id, lines, variants } of texts) {
    if (!lines.length) continue;
    // A mod whose lines all show up inside a bigger mod may light that one too: the item really has the line.
    const banned = [...texts.filter((t) => t.id !== id && !lines.every((l) => t.lines.includes(l))).flatMap((t) => t.lines), ...COMMON_PT, ...MAGIC_PT].map((b) => b.replace(/#/g, ' '));
    const hits = (rx: RegExp, l: string) => segments(l).some((s) => rx.test(s));
    let inEach = (rx: RegExp) => lines.every((l) => hits(rx, l));
    const ok = (tok: string) => {
      if (!/^[a-z][a-z.' -]*[a-z]$/.test(tok) || (tok.match(/\./g) ?? []).length > 2) return false;
      // Snippet that crosses a space: each piece with at least 2 letters ("da d" hits too much text).
      if (tok.split(' ').some((w) => w.length === 1)) return false;
      const rx = new RegExp(tok);
      return inEach(rx) && !hitsNamePt(tok) && !banned.some((b) => rx.test(b));
    };
    let segs = segments(lines[0]);
    const pick = (allowSpace: boolean) => {
      for (let len = 4; len <= 24; len++) {
        for (const seg of segs) {
          const d = dotted(seg);
          for (let i = 0; i + len <= d.length; i++) {
            const tok = d.slice(i, i + len);
            if (!allowSpace && tok.includes(' ')) continue;
            if (ok(tok)) return tok;
          }
        }
      }
      return '';
    };
    let best = pick(false) || pick(true);
    // Multi-line modifier with no snippet common to every line: one line per variant is enough, the search sees the whole item.
    if (!best && variants.some((v) => v.length > 1)) {
      inEach = (rx) => variants.every((v) => v.some((l) => hits(rx, l)));
      segs = variants[0].flatMap(segments);
      best = pick(false) || pick(true);
    }
    if (best) out.set(id, best);
  }
  return out;
}

// Only the number tells "Rare Monsters have 1 additional Modifier" apart from the other rare-monster lines.
const EN_FIXED: Record<string, string> = { '013': 're monsters have \\d a' };

const FIRST = NAME_FIRST.map((w) => w.toLowerCase());
const SECOND = NAME_SECOND.map((w) => w.toLowerCase());
const ALL_WORDS = [...FIRST, ...SECOND];

// A rare waystone is named "<first> <second>" on its own line ("Profane Gambit").
function hitsName(tok: string): boolean {
  const sp = tok.indexOf(' ');
  if (sp < 0) return ALL_WORDS.some((w) => w.includes(tok));
  const left = tok.slice(0, sp);
  const right = tok.slice(sp + 1);
  if (right.includes(' ')) return false;
  return FIRST.some((w) => w.endsWith(left)) && SECOND.some((w) => w.startsWith(right));
}

// Mods without a unique token are left out.
export function buildMapTokens(defs: MapModDef[], lang: MapLang = 'en'): Map<string, string> {
  if (lang === 'pt') return buildMapTokensPt(defs);
  const texts = defs.map((d) => {
    const variants = d.patterns.map((p) => p.map(plain));
    return { id: d.id, variants, lines: variants.flat() };
  });
  const out = new Map<string, string>();
  for (const { id, lines, variants } of texts) {
    if (!lines.length) continue;
    if (EN_FIXED[id]) {
      out.set(id, EN_FIXED[id]);
      continue;
    }
    // A mod whose lines all show up inside a bigger mod may light that one too: the item really has the line.
    const banned = [...texts.filter((t) => t.id !== id && !lines.every((l) => t.lines.includes(l))).flatMap((t) => t.lines), ...COMMON, ...MAGIC_EN].map((b) => b.replace(/#/g, ' '));
    const has = (l: string, tok: string) => segments(l).some((s) => s.includes(tok));
    // must appear in ALL variations of the modifier (e.g. "increased" and "additional")
    let inEach = (tok: string) => lines.every((l) => has(l, tok));
    const ok = (tok: string) => /^[a-z][a-z' ]*[a-z]$/.test(tok) && !hitsName(tok) && inEach(tok) && !banned.some((b) => b.includes(tok));
    let segs = segments(lines[0]);
    const pick = (allowSpace: boolean) => {
      for (let len = 3; len <= 24; len++) {
        for (const seg of segs) {
          for (let i = 0; i + len <= seg.length; i++) {
            const tok = seg.slice(i, i + len);
            if (!allowSpace && tok.includes(' ')) continue;
            if (ok(tok)) return tok;
          }
        }
      }
      return '';
    };
    // We prefer a piece of a word ("enf"); if there is none, we accept crossing a space ("re ch").
    let best = pick(false) || pick(true);
    // Multi-line modifier with no snippet common to every line: one line per variant is enough, the search sees the whole item.
    if (!best && variants.some((v) => v.length > 1)) {
      inEach = (tok) => variants.every((v) => v.some((l) => has(l, tok)));
      segs = variants[0].flatMap(segments);
      best = pick(false) || pick(true);
    }
    if (best) out.set(id, best);
  }
  return out;
}

// Short property prefixes; ".*" then the number works because the game tests one line at a time.
export const MAP_PROPS: { key: string; label: string; prefix: string; ptPrefix: string }[] = [
  { key: 'rarity', label: 'Item Rarity', prefix: 'm rar.*', ptPrefix: 'raridade de itens: .*' },
  { key: 'quantity', label: 'Item Quantity', prefix: 'tity: .*', ptPrefix: 'quantidade de itens: .*' },
  { key: 'pack', label: 'Monster Pack Size', prefix: 'k s.*', ptPrefix: 'grupos de monstros: .*' },
  { key: 'monsterRarity', label: 'Monster Rarity', prefix: 'r rar.*', ptPrefix: 'raridade de monstros: .*' },
  { key: 'waystones', label: 'Waystone Drop Chance', prefix: 'p c.*', ptPrefix: 'o de pedra-guia: .*' },
  { key: 'effectiveness', label: 'Monster Effectiveness', prefix: 'r ef.*', ptPrefix: 'efetividade do monstro: .*' },
];

const range = (a: number, b = 9) => (a === b ? String(a) : `[${a}-${b}]`);

/** Integers >= n (1..199); the first digit is a digit so the "+" cannot stand in for one: 25 → "(2[5-9]|[3-9].|\d..)". */
export function atLeastNum(n: number, round10 = false): string {
  n = Math.max(1, Math.min(199, Math.floor(n)));
  if (round10 && n >= 10) n -= n % 10;
  if (n < 10) return `(${range(n)}|\\d..?)`;
  const t = Math.floor((n % 100) / 10);
  const u = n % 10;
  if (n < 100) {
    const parts = [u === 0 ? `${range(t)}.` : `${t}${range(u)}`];
    if (u !== 0 && t < 9) parts.push(`${range(t + 1)}.`);
    return `(${[...parts, '\\d..'].join('|')})`;
  }
  if (n === 100) return '[1-9]..';
  const head = u === 0 ? `1${range(t)}.` : t < 9 ? `1(${t}${range(u)}|${range(t + 1)}.)` : `19${range(u)}`;
  return `(${head}|[2-9]..)`;
}

/** Search for a property with a minimum: "m rar.*(5[3-9]|[6-9].|\d..)%". */
function minTerm(key: string, min: number, lang: MapLang = 'en'): string {
  const p = MAP_PROPS.find((x) => x.key === key);
  return p && min > 0 ? `"${lang === 'pt' ? p.ptPrefix : p.prefix}${atLeastNum(min)}%"` : '';
}

type FindMode = 'priority' | 'any' | 'all';

export interface MapSearchInput {
  avoid: string[];
  want: string[]; // desired ids (already filtered by "priority only", if that is the case)
  findMode: FindMode;
  mins: Record<string, number>;
  useAvoid: boolean;
  useFind: boolean;
}

export interface MapSearch {
  text: string;
  avoidUsed: string[];
  wantUsed: string[];
  // No unique token: left out of the search.
  noToken: string[];
  cut: string[];
  minsUsed: string[];
}

export function buildMapSearch(input: MapSearchInput, tokens: Map<string, string>): MapSearch {
  const res: MapSearch = { text: '', avoidUsed: [], wantUsed: [], noToken: [], cut: [], minsUsed: [] };
  const terms: string[] = [];
  const total = (extra: string[]) => [...terms, ...extra].filter(Boolean).join(' ').length;

  // Minimums first (they are short and the player chose them one by one).
  if (input.useFind) {
    for (const p of MAP_PROPS) {
      const t = minTerm(p.key, input.mins[p.key] ?? 0);
      if (!t) continue;
      if (total([t]) > SEARCH_LIMIT) continue;
      terms.push(t);
      res.minsUsed.push(p.key);
    }
  }

  if (input.useAvoid) {
    const parts: string[] = [];
    for (const id of input.avoid) {
      const tok = tokens.get(id);
      if (!tok) {
        res.noToken.push(id);
        continue;
      }
      const next = '"!' + [...parts, tok].join('|') + '"';
      if (total([next]) > SEARCH_LIMIT) {
        res.cut.push(id);
        continue;
      }
      parts.push(tok);
      res.avoidUsed.push(id);
    }
    if (parts.length) terms.push('"!' + parts.join('|') + '"');
  }

  if (input.useFind) {
    const parts: string[] = [];
    const fits = (cand: string[]) => {
      const t = input.findMode === 'all' ? cand.map((p) => `"${p}"`) : cand.length ? ['"' + joinAny(cand) + '"'] : [];
      return total(t) <= SEARCH_LIMIT;
    };
    for (const id of input.want) {
      const tok = tokens.get(id);
      if (!tok) {
        res.noToken.push(id);
        continue;
      }
      if (!fits([...parts, tok])) {
        res.cut.push(id);
        continue;
      }
      parts.push(tok);
      res.wantUsed.push(id);
    }
    if (parts.length) {
      if (input.findMode === 'all') terms.push(...parts.map((p) => `"${p}"`));
      else terms.push('"' + joinAny(parts) + '"');
    }
  }

  res.text = terms.join(' ');
  return res;
}

// "Any of" alternatives; minimums with the same number share it: "m rar.*N%|r ef.*N%" → "(m rar|r ef).*N%".
function joinAny(parts: string[]): string {
  const byNum = new Map<string, string[]>();
  const out: string[] = [];
  for (const p of parts) {
    const m = /^([^|()]+)\.\*(.+%)$/.exec(p);
    if (!m) {
      out.push(p);
      continue;
    }
    if (!byNum.has(m[2])) byNum.set(m[2], []);
    byNum.get(m[2])!.push(m[1]);
  }
  for (const [num, heads] of byNum) out.push(heads.length > 1 ? `(${heads.join('|')}).*${num}` : `${heads[0]}.*${num}`);
  return out.join('|');
}
