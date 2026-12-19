import type { Castle, CastleFaction } from '../../../../ipc/types';
import { FACTIONS, castleTier } from './castles-data';

// Painted map: territories grow from each castle's block_x/block_y on a fine grid (pure, so the test runs it in Node).
const CELL = 30;
const PAD = 62;
const PAD_TOP = 78;
const STEP = 6;
// A connected area smaller than this (grid points) gets no faction name.
const LABEL_MIN_POINTS = 190;
// Label sizes in map units; the template turns them into em of a --fs-* token.
const LABEL_MIN = 13;
const LABEL_MAX = 32;
const LABEL_TILT = 26;

export interface PaintPoint {
  x: number;
  y: number;
}

interface PaintLabel {
  faction: CastleFaction;
  x: number;
  y: number;
  angle: number;
  size: number;
}

export interface PaintGeo {
  w: number;
  h: number;
  // Map position of each castle by official index.
  pos: Map<number, PaintPoint>;
  // Grid points of each faction's territory, in FACTIONS order.
  dots: PaintPoint[][];
  labels: PaintLabel[];
}

// Stable pseudo-random 0..1 per number, so territories do not jump between readings.
const hash = (n: number): number => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};

// Extra reach by castle size; by tier so a few commanders more do not repaint the map.
const TIER_REACH = [0, 0.4, 1];
const reach = (c: Castle): number => CELL * (1.55 + 0.5 * hash(c.index * 3)) + TIER_REACH[castleTier(c.commanders)] * CELL * 0.5;

export function paintGeo(castles: readonly Castle[]): PaintGeo {
  if (!castles.length) return { w: 800, h: 500, pos: new Map(), dots: FACTIONS.map(() => []), labels: [] };
  const minX = Math.min(...castles.map((c) => c.x));
  const minY = Math.min(...castles.map((c) => c.y));
  const w = (Math.max(...castles.map((c) => c.x)) - minX) * CELL + PAD * 2;
  const h = (Math.max(...castles.map((c) => c.y)) - minY) * CELL + PAD + PAD_TOP;
  const pos = new Map<number, PaintPoint>();
  const src = castles.map((c) => {
    const p = { x: (c.x - minX) * CELL + PAD, y: (c.y - minY) * CELL + PAD_TOP };
    pos.set(c.index, p);
    return { ...p, r: reach(c), f: FACTIONS.findIndex((f) => f.id === c.faction) };
  });
  const cols = Math.ceil(w / STEP);
  const rows = Math.ceil(h / STEP);
  // -1 = empty paper.
  const owner = new Int8Array(cols * rows).fill(-1);
  for (let gy = 0; gy < rows; gy++)
    for (let gx = 0; gx < cols; gx++) {
      const x = gx * STEP;
      const y = gy * STEP;
      let best = -1;
      let bd = Infinity;
      for (const s of src) {
        const dx = s.x - x;
        const dy = s.y - y;
        if (Math.abs(dx) >= s.r || Math.abs(dy) >= s.r) continue;
        const d = Math.hypot(dx, dy);
        if (d < s.r && d < bd) {
          bd = d;
          best = s.f;
        }
      }
      owner[gy * cols + gx] = best;
    }
  const dots: PaintPoint[][] = FACTIONS.map(() => []);
  for (let i = 0; i < owner.length; i++) if (owner[i] >= 0) dots[owner[i]].push({ x: (i % cols) * STEP, y: Math.floor(i / cols) * STEP });
  const labels = regionLabels(owner, cols, rows, [...pos.values()]);
  return { w, h, pos, dots, labels };
}

// Connected areas of one faction; big ones get its name along their main axis, nudged off the castles.
function regionLabels(owner: Int8Array, cols: number, rows: number, castles: PaintPoint[]): PaintLabel[] {
  const seen = new Uint8Array(owner.length);
  const out: PaintLabel[] = [];
  for (let start = 0; start < owner.length; start++) {
    if (owner[start] < 0 || seen[start]) continue;
    const f = owner[start];
    const comp: number[] = [];
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      comp.push(i);
      const gx = i % cols;
      const gy = Math.floor(i / cols);
      const next = [gx + 1 < cols ? i + 1 : -1, gx > 0 ? i - 1 : -1, gy + 1 < rows ? i + cols : -1, gy > 0 ? i - cols : -1];
      for (const n of next)
        if (n >= 0 && !seen[n] && owner[n] === f) {
          seen[n] = 1;
          stack.push(n);
        }
    }
    if (comp.length > LABEL_MIN_POINTS) out.push(labelOf(comp, cols, FACTIONS[f].id, castles));
  }
  return out;
}

function labelOf(comp: number[], cols: number, faction: CastleFaction, castles: PaintPoint[]): PaintLabel {
  const n = comp.length;
  let mx = 0;
  let my = 0;
  for (const i of comp) {
    mx += (i % cols) * STEP;
    my += Math.floor(i / cols) * STEP;
  }
  mx /= n;
  my /= n;
  let a = 0;
  let b = 0;
  let c = 0;
  for (const i of comp) {
    const dx = (i % cols) * STEP - mx;
    const dy = Math.floor(i / cols) * STEP - my;
    a += dx * dx;
    b += dy * dy;
    c += dx * dy;
  }
  const angle = Math.max(-LABEL_TILT, Math.min(LABEL_TILT, (0.5 * Math.atan2(2 * c, a - b) * 180) / Math.PI));
  const near = Math.min(...castles.map((p) => Math.hypot(p.x - mx, p.y - my)));
  if (near < 26) my += near < 12 ? 30 : 18;
  return { faction, x: mx, y: my, angle, size: Math.max(LABEL_MIN, Math.min(LABEL_MAX, Math.sqrt(n) * 0.72)) };
}

// Same filter as the approved preview: blur + alpha threshold, wobbly edge, darker rim over a light wash.
const PAINT_FILTER = `<filter id="p" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur in="SourceGraphic" stdDeviation="7"/><feColorMatrix values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 24 -11" result="g"/><feTurbulence type="fractalNoise" baseFrequency=".045" numOctaves="2" seed="3" result="n"/><feDisplacementMap in="g" in2="n" scale="9" xChannelSelector="R" yChannelSelector="G" result="d"/><feMorphology in="d" operator="erode" radius="1.6" result="in"/><feComposite in="d" in2="in" operator="out" result="rim"/><feGaussianBlur in="d" stdDeviation="5" result="soft"/><feComposite in="d" in2="soft" operator="out" result="edge"/><feComponentTransfer in="d" result="wash"><feFuncA type="linear" slope=".38"/></feComponentTransfer><feComponentTransfer in="edge" result="edgeA"><feFuncA type="linear" slope=".55"/></feComponentTransfer><feMerge><feMergeNode in="wash"/><feMergeNode in="edgeA"/><feMergeNode in="rim"/></feMerge></filter>`;

const PAPER = `<filter id="paper" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="3" seed="4"/><feColorMatrix values="0 0 0 0 .85  0 0 0 0 .72  0 0 0 0 .52  0 0 0 .09 0"/></filter><filter id="blot" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".012" numOctaves="2" seed="9"/><feColorMatrix values="0 0 0 0 .55  0 0 0 0 .38  0 0 0 0 .22  0 0 0 .22 0"/></filter>`;

const svgDoc = (w: number, h: number, body: string): string => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;

export function paperSvg(w: number, h: number): string {
  return svgDoc(w, h, `<defs>${PAPER}</defs><rect width="${w}" height="${h}" fill="#221b14"/><rect width="${w}" height="${h}" filter="url(#blot)"/><rect width="${w}" height="${h}" filter="url(#paper)"/>`);
}

export function factionSvg(w: number, h: number, dots: readonly PaintPoint[], color: string): string {
  const r = STEP * 0.8;
  const circles = dots.map((p) => `<circle cx="${p.x}" cy="${p.y}" r="${r}"/>`).join('');
  return svgDoc(w, h, `<defs>${PAINT_FILTER}</defs><g filter="url(#p)" fill="${color}">${circles}</g>`);
}

// The heavy filters run once per reading: each layer becomes a bitmap, so zoom and drag only move pictures.
// data: URLs, because the app's content policy allows data: images and not blob: ones.
export async function bakeLayer(svg: string, w: number, h: number, scale: number): Promise<string> {
  const svgUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  try {
    const img = new Image();
    img.src = svgUrl;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return svgUrl;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } catch {
    // Without a bitmap the SVG itself still shows (slower to zoom, same look).
    return svgUrl;
  }
}
