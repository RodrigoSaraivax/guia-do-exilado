// Letter badge for the attribute picked on an attribute point: a letter, so it is not read as a state or weapon set colour.
export type Attr = 'str' | 'dex' | 'int';
export const ATTRS: readonly Attr[] = ['str', 'dex', 'int'];

export interface AttrLists {
  str?: readonly number[];
  dex?: readonly number[];
  int?: readonly number[];
}

// First letter of each attribute in the game language (S/D/I or F/D/I).
export type AttrLetters = Readonly<Record<Attr, string>>;

const ATTR_TERM: Readonly<Record<Attr, string>> = { str: 'attr.strength', dex: 'attr.dexterity', int: 'attr.intelligence' };
// Classic attribute colours; same as --attr-* in styles.scss (legends).
const ATTR_COLOR: Readonly<Record<Attr, string>> = { str: '#ff8a78', dex: '#8fe39c', int: '#8ab8ff' };
const PLATE = '#120e0b';
// Screen px.
const BADGE_PX = 6.5;

export interface AttrLabels {
  names: Readonly<Record<Attr, string>>;
  letters: AttrLetters;
}

// term = DataService.term, so names and letters follow the game language.
export function attrLabels(term: (key: string) => string): AttrLabels {
  const names = { str: term(ATTR_TERM.str), dex: term(ATTR_TERM.dex), int: term(ATTR_TERM.int) };
  return { names, letters: { str: names.str.charAt(0), dex: names.dex.charAt(0), int: names.int.charAt(0) } };
}

export function attrMap(lists: AttrLists): Map<number, Attr> {
  const out = new Map<number, Attr>();
  for (const k of ['str', 'dex', 'int'] as const) for (const id of lists[k] ?? []) out.set(id, k);
  return out;
}

// k = screen px per tree unit; the badge sits on the node's upper right.
export function paintAttrBadge(ctx: CanvasRenderingContext2D, x: number, y: number, nodeR: number, attr: Attr, letters: AttrLetters, k: number): void {
  const r = BADGE_PX / k;
  const bx = x + nodeR * 0.8;
  const by = y - nodeR * 0.8;
  ctx.beginPath();
  ctx.arc(bx, by, r, 0, Math.PI * 2);
  ctx.fillStyle = PLATE;
  ctx.fill();
  ctx.strokeStyle = ATTR_COLOR[attr];
  ctx.lineWidth = 1 / k;
  ctx.stroke();
  ctx.fillStyle = ATTR_COLOR[attr];
  ctx.font = `700 ${r * 1.45}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(letters[attr], bx, by + r * 0.08);
}
