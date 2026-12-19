// Lines of one state go in a single path: a whole build is a handful of strokes.
import { LINE_WIDTH, NODE_RADIUS, type Segment } from './tree-geometry';
import type { NodeState } from './tree-diff';
import type { Scene } from './tree-scene';
import { paintAttrBadge, type AttrLetters } from './tree-attr';

// page px per tree unit, page px of the scene origin, canvas size in page px, device ratio
export interface Viewport {
  width: number;
  height: number;
  unit: number;
  x: number;
  y: number;
  dpr: number;
}

interface StateLook {
  line: string;
  // empty: no halo
  glow: string;
  // centre, middle and rim of the node
  node: readonly [string, string, string];
  // page px
  dash: readonly number[];
}

// Same colours as the toolbar legend (tree-overlay.component.scss).
const ADDED_GRADIENT = ['#ff7a3a', '#ff9b4a', '#ffd27a'] as const;
const LOOK: Readonly<Record<NodeState, StateLook>> = {
  added: { line: '#ff9b4a', glow: 'rgba(255, 155, 74, 0.2)', node: ['#fff1d6', '#ffb35a', '#c9642a'], dash: [] },
  kept: { line: '#9cc0f0', glow: 'rgba(156, 192, 240, 0.14)', node: ['#eef5ff', '#9cc0f0', '#4f74aa'], dash: [] },
  removed: { line: '#ec6a5a', glow: '', node: ['#1a0d0b', '#1a0d0b', '#1a0d0b'], dash: [6, 5] },
};
const START_COLOR = '#e8b04a';
// Weapon set 1 red and set 2 green, as in the game and in Path of Building (legend in tree-overlay.component.scss).
const SET_LOOK = {
  1: { line: '#e5484d', node: ['#ffe3e3', '#ef5d5d', '#9a1f24'] },
  2: { line: '#45d483', node: ['#e3ffee', '#55dd8e', '#1d7a44'] },
} as const;
const OUTLINE = 'rgba(0, 0, 0, 0.75)';
const MIN_LINE_PX = 3.2;
const MIN_NODE_PX = 3.5;
const OUTLINE_PX = 1;
// Halo as a wider translucent stroke: cheaper than shadowBlur on every repaint.
const GLOW_PX = 5;

function addSegment(ctx: CanvasRenderingContext2D, s: Segment): void {
  if (s.kind === 'line') {
    ctx.moveTo(s.x1, s.y1);
    ctx.lineTo(s.x2, s.y2);
    return;
  }
  ctx.moveTo(s.cx + s.r * Math.cos(s.start), s.cy + s.r * Math.sin(s.start));
  ctx.arc(s.cx, s.cy, s.r, s.start, s.end, s.ccw);
}

// Diagonal across the visible screen, in tree units.
function addedGradient(ctx: CanvasRenderingContext2D, scene: Scene, vp: Viewport): CanvasGradient {
  const toTree = (px: number, py: number): [number, number] => [(px - vp.x) / vp.unit + scene.origin.x, (py - vp.y) / vp.unit + scene.origin.y];
  const [x0, y0] = toTree(0, vp.height);
  const [x1, y1] = toTree(vp.width, 0);
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  ADDED_GRADIENT.forEach((c, i) => g.addColorStop(i / (ADDED_GRADIENT.length - 1), c));
  return g;
}

function paintEdges(ctx: CanvasRenderingContext2D, scene: Scene, vp: Viewport): void {
  const k = vp.unit;
  const lineW = Math.max(MIN_LINE_PX / k, LINE_WIDTH);
  const added = addedGradient(ctx, scene, vp);
  for (const state of ['removed', 'kept', 'added'] as const) {
    for (const set of [0, 1, 2] as const) {
      const edges = scene.edges.filter((e) => e.state === state && e.set === set);
      if (!edges.length) continue;
      const look = LOOK[state];
      ctx.beginPath();
      for (const e of edges) addSegment(ctx, e.seg);
      if (look.glow) {
        ctx.setLineDash([]);
        ctx.strokeStyle = look.glow;
        ctx.lineWidth = lineW + (GLOW_PX * 2) / k;
        ctx.stroke();
      }
      ctx.setLineDash(look.dash.map((d) => d / k));
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = lineW + (OUTLINE_PX * 2) / k;
      ctx.stroke();
      ctx.strokeStyle = set ? SET_LOOK[set].line : state === 'added' ? added : look.line;
      ctx.lineWidth = lineW;
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);
}

function paintNodes(ctx: CanvasRenderingContext2D, scene: Scene, k: number, letters: AttrLetters | null): void {
  for (const n of scene.nodes) {
    const r = Math.max(MIN_NODE_PX / k, NODE_RADIUS[n.kind]);
    if (n.kind === 'start') {
      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
      ctx.strokeStyle = START_COLOR;
      ctx.lineWidth = Math.max(2.5 / k, r * 0.3);
      ctx.stroke();
      continue;
    }
    const look = LOOK[n.state];
    if (look.glow) {
      ctx.beginPath();
      ctx.arc(n.x, n.y, r + GLOW_PX / k, 0, Math.PI * 2);
      ctx.fillStyle = look.glow;
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
    const fill = ctx.createRadialGradient(n.x - r * 0.3, n.y - r * 0.3, r * 0.1, n.x, n.y, r);
    // A weapon set point keeps the halo of its state (new or kept) and takes the set colour.
    const colors = n.set ? SET_LOOK[n.set].node : look.node;
    fill.addColorStop(0, colors[0]);
    fill.addColorStop(0.45, colors[1]);
    fill.addColorStop(1, colors[2]);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = n.state === 'removed' ? look.line : OUTLINE;
    ctx.lineWidth = (n.state === 'removed' ? 1.8 : 1.2) / k;
    ctx.stroke();
  }
  // Badges after every node so a neighbour never covers one.
  if (!letters) return;
  for (const n of scene.nodes) if (n.attr) paintAttrBadge(ctx, n.x, n.y, Math.max(MIN_NODE_PX / k, NODE_RADIUS[n.kind]), n.attr, letters, k);
}

export function paintScene(canvas: HTMLCanvasElement, scene: Scene | null, vp: Viewport, letters: AttrLetters | null = null): void {
  const w = Math.max(1, Math.round(vp.width * vp.dpr));
  const h = Math.max(1, Math.round(vp.height * vp.dpr));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (!scene || !(vp.unit > 0)) return;
  const k = vp.unit;
  ctx.setTransform(k * vp.dpr, 0, 0, k * vp.dpr, (vp.x - scene.origin.x * k) * vp.dpr, (vp.y - scene.origin.y * k) * vp.dpr);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  paintEdges(ctx, scene, vp);
  paintNodes(ctx, scene, k, letters);
}
