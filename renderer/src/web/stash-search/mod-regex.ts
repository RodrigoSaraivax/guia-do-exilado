// Data comes from renderer/public/data/regex/*.json; the search tokens are computed here.
import { SEARCH_LIMIT } from './regex';

export type ModLang = 'en' | 'pt';

export interface RegexBase {
  en: string;
  pt: string;
  sub: string;
}

export interface RegexModData {
  bases: RegexBase[];
  // dec: indexes of lines whose values can have decimals ("5.86%").
  mods: { gen: number; en: string[]; pt: string[]; max: number; subs: string[]; dec?: number[]; alt?: { en: string; pt: string }[] }[];
  extra: { en: string[]; pt: string[] };
  // Every base search must include it so it does not hit other items.
  word?: { en: string; pt: string };
}

// "#" marks a number.
export interface StatLine {
  key: string;
  en: string;
  pt: string;
  gen: number;
  max: number;
  // Empty = any.
  subs: string[];
  dec: boolean;
  // Other wordings of the same stat (the singular: "an additional Abyss").
  alt: { en: string; pt: string }[];
}

/** The game search works line by line, so hybrid modifiers become their individual lines. */
export function statLines(data: RegexModData): StatLine[] {
  const out = new Map<string, StatLine>();
  for (const m of data.mods) {
    m.en.forEach((en, i) => {
      const cur = out.get(en);
      const dec = !!m.dec?.includes(i);
      if (!cur) {
        out.set(en, { key: en, en, pt: m.pt[i] ?? en, gen: m.gen, max: i === 0 ? m.max : 0, subs: [...m.subs], dec, alt: i === 0 ? (m.alt ?? []) : [] });
        return;
      }
      cur.dec ||= dec;
      if (i === 0) cur.max = Math.max(cur.max, m.max);
      cur.subs = cur.subs.length && m.subs.length ? [...new Set([...cur.subs, ...m.subs])] : [];
    });
  }
  return [...out.values()];
}

/** Every equipment modifier on top of the chosen class (its own come first and keep their prefix/suffix side); bases stay the class's. */
export function mergeModData(own: RegexModData, others: readonly RegexModData[]): RegexModData {
  const uniq = (lang: ModLang) => [...new Set([own, ...others].flatMap((d) => d.extra[lang]))];
  return {
    ...own,
    mods: [...own.mods, ...others.filter((d) => d !== own).flatMap((d) => d.mods)],
    extra: { en: uniq('en'), pt: uniq('pt') },
  };
}

// Lines every item shows: a token must not hit them.
const COMMON: Record<ModLang, string[]> = {
  en: ['item class: #', 'rarity: normal', 'rarity: magic', 'rarity: rare', 'item level: #', 'requires: level #', 'quality: +#%', 'corrupted', 'unidentified', 'sockets: s', 'can be used in a map device', 'take this item to the relic altar'],
  pt: ['classe do item: #', 'raridade: normal', 'raridade: mágico', 'raridade: raro', 'nível do item: #', 'requer: nível #', 'qualidade: +#%', 'corrompido', 'não identificado', 'encaixes: s'],
};

const clean = (line: string): string => line.toLowerCase().replace(/\s+/g, ' ').trim();

/** Portuguese: accented letters become "." (the game search is a regex, so the token does not depend on accents). */
const dotted = (line: string, lang: ModLang): string => (lang === 'pt' ? line.replace(/[^a-z0-9 #%+,:'-]/g, '.') : line);

// Every regex character but "." (which stands for any character, see dotted).
const escapeRx = (piece: string): string => piece.replace(/[\\+()[\]{}*?|^$]/g, '\\$&');

function occurs(others: string, piece: string, before = '', after = ''): boolean {
  if (!piece.includes('.')) return others.includes(before + piece + after);
  return new RegExp(before + escapeRx(piece) + after).test(others);
}

const toRegex = (token: string, dec = false): string => escapeRx(token).replace(/#/g, dec ? '[\\d.]+' : '\\d+');

interface Token {
  from: number;
  to: number;
  start: boolean;
  end: boolean;
}

function render(line: string, t: Token, dec = false): string {
  return (t.start ? '^' : '') + toRegex(line.slice(t.from, t.to), dec) + (t.end ? '$' : '');
}

// `anchors` allows "^" and "$" (not for names, which share their line with affix names).
function shortestToken(line: string, others: string, min: number, anchors: boolean, must = ''): Token | null {
  const at = must ? line.indexOf(must) : -1;
  let best: Token | null = null;
  let bestCost = Infinity;
  for (let len = Math.min(min, line.length); len <= line.length && len < bestCost; len++) {
    for (let from = 0; from + len <= line.length; from++) {
      const to = from + len;
      if (at >= 0 && (from > at || to < at + must.length)) continue;
      const piece = line.slice(from, to);
      if (!/[a-z]{2}/.test(piece) || (piece.match(/\./g)?.length ?? 0) > 2) continue;
      const forms: Token[] = [];
      const edgeSpace = piece.startsWith(' ') || piece.endsWith(' ');
      if (!edgeSpace && !occurs(others, piece)) forms.push({ from, to, start: false, end: false });
      if (anchors && to === line.length && !piece.startsWith(' ') && !occurs(others, piece, '', '\n')) forms.push({ from, to, start: false, end: true });
      if (anchors && from === 0 && !piece.endsWith(' ') && !occurs(others, piece, '\n', '')) forms.push({ from, to, start: true, end: false });
      for (const f of forms) {
        // Anchored forms pay one extra so a plain piece of the same size wins.
        const cost = render(line, f).length + (f.start || f.end ? 1 : 0);
        if (cost < bestCost) {
          best = f;
          bestCost = cost;
        }
      }
    }
  }
  return best ?? (anchors ? { from: 0, to: line.length, start: true, end: true } : null);
}

const wrap = (lines: string[]) => '\n' + lines.join('\n') + '\n';

export interface ModTokens {
  // With a minimum, the number goes before or after the token, as on the item.
  term(key: string, min?: number): string;
  base(en: string): string;
}

// The only "#", or the only "#%" (the Portuguese client sometimes writes "a" as a number).
function valueSlot(line: string): number {
  const first = line.indexOf('#');
  if (first === line.lastIndexOf('#')) return first;
  const percent = line.indexOf('#%');
  return percent === line.lastIndexOf('#%') ? percent : -1;
}

export function modTokens(data: RegexModData, lang: ModLang): ModTokens {
  const lines = statLines(data);
  const text = (l: StatLine) => clean(lang === 'pt' ? l.pt : l.en);
  const extra = [...data.extra[lang], ...COMMON[lang]].map(clean);
  const names = data.bases.map((b) => clean(lang === 'pt' ? b.pt : b.en));
  const forms = (l: StatLine) => [text(l), ...l.alt.map((a) => clean(a[lang]))];
  const all = lines.flatMap(forms);
  const cache = new Map<string, { line: string; token: Token } | null>();
  const find = (raw: string, own: string[]) => {
    if (!cache.has(raw)) {
      const line = dotted(raw, lang);
      const others = wrap([...all.filter((o) => !own.includes(o)), ...extra.filter((o) => !own.includes(o)), ...names]);
      const token = shortestToken(line, others, lang === 'pt' ? 4 : 3, true);
      cache.set(raw, token ? { line, token } : null);
    }
    return cache.get(raw) ?? null;
  };
  // "dec": the digits after the point must not count as a number of their own.
  const withMin = ({ line, token }: { line: string; token: Token }, min: number, dec: boolean) => {
    const base = render(line, token, dec);
    const hash = valueSlot(line);
    if (min <= 0 || hash < 0) return base;
    const num = numberAtLeast(min);
    const whole = '(^|[^.\\d])';
    if (hash >= token.from && hash < token.to) {
      const before = toRegex(line.slice(token.from, hash), dec);
      const lead = dec && !before && !token.start ? whole : '';
      const fraction = dec ? '(\\.\\d+)?' : '';
      return (token.start ? '^' : '') + before + lead + num + fraction + toRegex(line.slice(hash + 1, token.to), dec) + (token.end ? '$' : '');
    }
    if (hash < token.from) return `${dec ? whole : ''}${num}.*${base}`;
    if (!dec) return `${base}.*${num}`;
    return hash === token.to ? base + num : `${base}.*[^.\\d]${num}`;
  };
  return {
    term(key, min = 0) {
      const l = lines.find((x) => x.key === key);
      if (!l) return '';
      const own = forms(l);
      // A minimum above 1 leaves the singular out: it always means one.
      if (min > 1) {
        const hit = find(own[0], own);
        return hit ? withMin(hit, min, l.dec) : '';
      }
      const terms: string[] = [];
      for (const raw of own) {
        // One token often covers both wordings.
        if (terms.some((t) => new RegExp(t, 'i').test(raw.replace(/#/g, '7')))) continue;
        const hit = find(raw, own);
        if (hit) terms.push(render(hit.line, hit.token, l.dec));
      }
      return terms.join('|');
    },
    base(en) {
      const i = data.bases.findIndex((b) => b.en === en);
      if (i < 0) return '';
      const name = dotted(names[i], lang);
      const others = wrap([...names.filter((_, j) => j !== i), ...all, ...extra]);
      const token = shortestToken(name, others, 4, false, data.word?.[lang]);
      return token ? render(name, token) : toRegex(name);
    },
  };
}

/** Regex for integers >= n, any number of digits: 45 → "(4[5-9]|[5-9]\d|\d{3,})". */
export function numberAtLeast(n: number): string {
  n = Math.max(0, Math.min(99999, Math.floor(n)));
  if (n <= 0) return '\\d+';
  const s = String(n);
  const len = s.length;
  const digits = (k: number) => (k === 0 ? '' : k === 1 ? '\\d' : `\\d{${k}}`);
  const range = (a: number) => (a === 9 ? '9' : `[${a}-9]`);
  const parts: string[] = [s.slice(0, len - 1) + range(Number(s[len - 1]))];
  for (let i = len - 2; i >= 0; i--) {
    const d = Number(s[i]);
    if (d < 9) parts.push(s.slice(0, i) + range(d + 1) + digits(len - 1 - i));
  }
  parts.push(`\\d{${len + 1},}`);
  return `(${parts.join('|')})`;
}

// Exactly one whole number on the line.
export const hasMin = (l: StatLine): boolean => l.en.split('#').length === 2 && l.max >= 2;

export type ModMode = 'any' | 'all' | 'affix' | 'atleast';

export interface ModSearchInput {
  // Each already an "a|b" group.
  required: string[];
  picked: { key: string; gen: number; min: number }[];
  mode: ModMode;
  // Keys the item must not have.
  avoid?: string[];
}

export interface ModSearch {
  text: string;
  // Even the required terms pass the game limit.
  over: boolean;
  // Wanted or avoided keys left out (no token, or past the limit).
  cut: string[];
}

const quote = (terms: string[]) =>
  terms
    .filter(Boolean)
    .map((t) => `"${t}"`)
    .join(' ');

// Over the limit: required terms stay, then wanted mods in pick order, then avoided ones; whatever does not fit goes to `cut`.
export function buildModSearch(input: ModSearchInput, tokens: ModTokens): ModSearch {
  const required = input.required.filter(Boolean);
  const cut: string[] = [];
  const tokenOf = (key: string, min = 0) => {
    const t = tokens.term(key, min);
    if (!t) cut.push(key);
    return t;
  };
  const want = input.picked.map((p) => ({ gen: p.gen, key: p.key, t: tokenOf(p.key, p.min) })).filter((p) => p.t);
  // Not yet confirmed in game: "!" before a term hides items that match it (one term per avoided mod).
  const avoid = (input.avoid ?? []).filter((k) => !input.picked.some((p) => p.key === k)).map((key) => ({ key, t: tokenOf(key) })).filter((a) => a.t);
  const wantTerms = (list: typeof want): string[] => {
    if (input.mode === 'all') return list.map((w) => w.t);
    if (input.mode === 'affix') return [1, 2].map((g) => list.filter((w) => w.gen === g).map((w) => w.t).join('|'));
    return [list.map((w) => w.t).join('|')];
  };
  const compose = (w: typeof want, a: typeof avoid) => quote([...required, ...wantTerms(w), ...a.map((x) => '!' + x.t)]);
  const base = quote(required);
  if (base.length > SEARCH_LIMIT) return { text: base, over: true, cut: [...cut, ...want.map((w) => w.key), ...avoid.map((a) => a.key)] };
  const kept: typeof want = [];
  for (const w of want) {
    if (compose([...kept, w], []).length > SEARCH_LIMIT) cut.push(w.key);
    else kept.push(w);
  }
  const keptAvoid: typeof avoid = [];
  for (const a of avoid) {
    if (compose(kept, [...keptAvoid, a]).length > SEARCH_LIMIT) cut.push(a.key);
    else keptAvoid.push(a);
  }
  return { text: compose(kept, keptAvoid), over: false, cut };
}
