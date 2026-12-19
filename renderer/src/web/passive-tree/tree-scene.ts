// Only the nodes taken now or before are drawn; the game shows the rest under the overlay. Pure (scripts/test-tree-geometry.mjs).
import { connector, nodeKind, nodePosition, visibleIn, type GeoNode, type GeoTree, type NodeKind, type Point, type Segment } from './tree-geometry';
import { edgeState, stateMap, type NodeState, type TreeDiff } from './tree-diff';
import { attrMap, type Attr, type AttrLists } from './tree-attr';

// 1 or 2 = the point only counts with that weapon set; 0 = always.
type WeaponSet = 0 | 1 | 2;

interface SceneNode {
  id: number;
  x: number;
  y: number;
  kind: NodeKind;
  state: NodeState;
  set: WeaponSet;
  // Attribute picked on an attribute point (Path of Building only).
  attr?: Attr;
}

interface SceneEdge {
  seg: Segment;
  state: NodeState;
  set: WeaponSet;
}

export interface WeaponSets extends AttrLists {
  set1?: readonly number[];
  set2?: readonly number[];
}

export interface Scene {
  // Removed lines first so new and kept ones stay on top.
  edges: SceneEdge[];
  nodes: SceneNode[];
  origin: Point;
}

const STATE_ORDER: Record<NodeState, number> = { removed: 0, kept: 1, added: 2 };

// originNode missing = middle of the drawn nodes.
export function buildScene(tree: GeoTree, diff: TreeDiff, ascendancy: string | null, originNode: number | null, sets: WeaponSets = {}): Scene {
  const states = stateMap(diff);
  const set1 = new Set(sets.set1 ?? []);
  const set2 = new Set(sets.set2 ?? []);
  // A removed point is drawn as removed, whatever set it had.
  const setOf = (id: number): WeaponSet => (states.get(id) === 'removed' ? 0 : set1.has(id) ? 1 : set2.has(id) ? 2 : 0);
  const attrs = attrMap(sets);
  const nodes: SceneNode[] = [];
  for (const [id, state] of states) {
    const n = tree.nodes[String(id)];
    if (!n || !visibleIn(n, ascendancy)) continue;
    const p = nodePosition(tree, n);
    const attr = state === 'removed' ? undefined : attrs.get(id);
    if (p) nodes.push({ id, x: p.x, y: p.y, kind: nodeKind(n), state, set: setOf(id), ...(attr ? { attr } : {}) });
  }
  const startNode = originNode != null ? tree.nodes[String(originNode)] : undefined;
  const startPos = nodePosition(tree, startNode);
  if (startNode && startPos && !states.has(startNode.id)) {
    nodes.push({ id: startNode.id, x: startPos.x, y: startPos.y, kind: 'start', state: 'kept', set: 0 });
    states.set(startNode.id, 'kept');
  }
  const drawn = new Set(nodes.map((n) => n.id));
  // Only the drawn start keeps its lines: without them it floats apart from the first point of the build.
  const otherStart = (n: GeoNode) => !!n.classesStart?.length && n.id !== startNode?.id;
  const edges: SceneEdge[] = [];
  for (const id of drawn) {
    const from = tree.nodes[String(id)];
    for (const c of from.connections) {
      const to = tree.nodes[String(c.id)];
      if (!to || !drawn.has(c.id) || otherStart(from) || otherStart(to)) continue;
      const seg = connector(tree, from, to, c.orbit);
      if (!seg) continue;
      const state = edgeState(states.get(id)!, states.get(c.id)!);
      edges.push({ seg, state, set: state === 'removed' ? 0 : setOf(id) || setOf(c.id) });
    }
  }
  edges.sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state]);
  nodes.sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state]);
  return { edges, nodes, origin: startPos ?? middleOf(nodes) };
}

function middleOf(nodes: readonly Point[]): Point {
  if (!nodes.length) return { x: 0, y: 0 };
  const sx = nodes.reduce((s, n) => s + n.x, 0);
  const sy = nodes.reduce((s, n) => s + n.y, 0);
  return { x: sx / nodes.length, y: sy / nodes.length };
}

// A variant like Abyssal Lich has no nodes of its own in tree.json and uses Lich's.
export function ascendancyInNodes(tree: GeoTree, ids: readonly number[], fallback: string | null): string | null {
  const count = new Map<string, number>();
  for (const id of ids) {
    const a = tree.nodes[String(id)]?.ascendancy;
    if (a) count.set(a, (count.get(a) ?? 0) + 1);
  }
  let best = fallback;
  let most = 0;
  for (const [a, n] of count) if (n > most) [best, most] = [a, n];
  return best;
}

export function ascendancyStartOf(tree: GeoTree, ascendancy: string): number | null {
  for (const n of Object.values(tree.nodes)) if (n.ascendancyStart && n.ascendancy === ascendancy) return n.id;
  return null;
}
