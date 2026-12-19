import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, signal, untracked } from '@angular/core';
import type { Castle, CastleFaction } from '../../../../ipc/types';
import { I18n, TPipe } from '../i18n/i18n';
import { CastlesShieldComponent, PIP_FILL, PIP_STROKE, SHIELD_VIEW_H, SHIELD_VIEW_W, pipXs, shieldParts } from './castles-shield';
import { DAY_MS, FACTIONS, type CastleTier, castleTier, factionInfo, findCastles, isFollowed, sameAccount, takenWithin } from './castles-data';
import { bakeLayer, factionSvg, paintGeo, paperSvg } from './castles-paint';
import { CastlesService } from './castles.service';
import { parseTime, span } from './castles-time';

const MIN_W = 360;
const FOCUS_W = 620;
const PICK_PAD = 120;
const ZOOM_IN = 1.25;
const WHEEL_IN = 1.15;
const TIP_W = 250;
const TIP_H = 190;
// A press that moved more than this is a drag, not a click on a castle.
const CLICK_SLOP = 4;
// Bitmap resolution of the painted layers (map units to pixels).
const BAKE_SCALE = 2;
// Pixel budget of one baked layer; a huge map gets a lower scale instead of a giant canvas.
const MAX_BAKE_PX = 12_000_000;
const WEAK_STRENGTH = 0.4;
// Faction names on the map are sized in em of the --fs-sm token (about 15 px).
const LABEL_EM_BASE = 15.2;
// Every castle is the same shield on the map; the tier shows as pips under it.
const SHIELD_W = 30;
const SHIELD_H = (SHIELD_W * SHIELD_VIEW_H) / SHIELD_VIEW_W;
const NODE_R = SHIELD_H / 2;
const PIP_GAP = 5;
// Roads stop a little before the shield and bow slightly so crossing lines stay apart.
const ROAD_GAP = NODE_R + 3;
const ROAD_BEND = 0.08;
// Attack and blood moon tags: height in map units and the smallest height on screen.
const TAG_H = 20;
const TAG_MIN_PX = 19;
// Tags near the right edge open to the left so they are not cut.
const TAG_ROOM = 150;

export type MapLayer = 'all' | 'fac' | 'new' | 'weak';
const MAP_LAYERS: readonly MapLayer[] = ['all', 'fac', 'new', 'weak'];

export type MapTag = 'attack' | 'moon';

interface MapNode {
  c: Castle;
  x: number;
  y: number;
  pips: number[];
  symbol: string;
  tag: MapTag | null;
  mine: boolean;
  friend: boolean;
  lit: boolean;
  match: boolean;
}

interface Road {
  a: Castle;
  b: Castle;
  d: string;
}

interface RoadLine {
  key: string;
  d: string;
  color: string;
  dim: boolean;
}

interface Baked {
  paper: string;
  layers: string[];
}

@Component({
  selector: 'app-castles-map',
  imports: [TPipe, CastlesShieldComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './castles-map.component.html',
  styleUrl: './castles-map.component.scss',
})
export class CastlesMapComponent {
  protected readonly svc = inject(CastlesService);
  private i18n = inject(I18n);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private destroyRef = inject(DestroyRef);

  protected readonly factions = FACTIONS;
  protected readonly layersList = MAP_LAYERS;
  protected readonly tiers: readonly CastleTier[] = [0, 1, 2];
  protected readonly layer = signal<MapLayer>('all');
  protected readonly hover = signal<{ n: MapNode; left: number; top: number } | null>(null);
  protected readonly shield = { w: SHIELD_W, h: SHIELD_H, r: NODE_R, pipY: SHIELD_H / 2 + 4 };
  protected readonly pipFill = PIP_FILL;
  protected readonly pipStroke = PIP_STROKE;
  protected readonly tagH = TAG_H;
  // Best target reticle and routes; the toolbar turns them off for this visit.
  protected readonly showTarget = signal(true);

  // One shield per faction, defined once and reused by every castle on the map.
  protected readonly symbols = FACTIONS.map((f) => ({ id: `cw-s-${f.id}`, parts: shieldParts(f.id) }));

  // Only a change in places, owners or size redraws the territories; a reading with the same map keeps them.
  private readonly geoKey = computed(() =>
    this.svc
      .castles()
      .map((c) => `${c.index}:${c.faction}:${c.x}:${c.y}:${castleTier(c.commanders)}`)
      .join('|'),
  );
  protected readonly geo = computed(() => {
    this.geoKey();
    return paintGeo(untracked(() => this.svc.castles()));
  });
  protected readonly baked = signal<Baked | null>(null);
  private bakeRun = 0;

  protected readonly labels = computed(() =>
    this.geo().labels.map((l) => ({ ...l, name: l.faction.toUpperCase(), em: l.size / LABEL_EM_BASE, faction: l.faction })),
  );

  private readonly matches = computed(() => new Set(findCastles(this.svc.castles(), this.svc.query()).map((c) => c.index)));
  protected readonly matchCount = computed(() => (this.svc.query().trim() ? this.matches().size : -1));

  protected readonly nodes = computed<MapNode[]>(() => {
    const { pos } = this.geo();
    const acc = this.svc.account();
    const friends = this.svc.followed();
    const myFac = this.svc.myFaction();
    const layer = this.layer();
    const now = this.svc.now();
    const matches = this.matches();
    const searching = this.matchCount() >= 0;
    const out: MapNode[] = [];
    for (const c of this.svc.castles()) {
      const p = pos.get(c.index);
      if (!p) continue;
      const tier = castleTier(c.commanders);
      const match = matches.has(c.index);
      out.push({
        c,
        x: p.x,
        y: p.y,
        pips: pipXs(tier, PIP_GAP),
        symbol: `#cw-s-${c.faction}`,
        tag: c.underAttack ? 'attack' : c.bloodMoon ? 'moon' : null,
        mine: sameAccount(c.account, acc),
        friend: !!c.account && isFollowed(friends, c.account),
        lit: (searching ? match : true) && this.inLayer(c, layer, myFac, now),
        match,
      });
    }
    return out.sort((a, b) => a.y - b.y);
  });

  protected readonly tagged = computed(() => this.nodes().filter((n) => n.tag));

  protected readonly best = computed(() => (this.showTarget() ? (this.svc.targets()[0] ?? null) : null));

  // Every pair of neighbours once (official indexes), drawn once per reading.
  private readonly roadGeo = computed<Road[]>(() => {
    const { pos } = this.geo();
    const byIndex = this.svc.byIndex();
    const seen = new Set<string>();
    const out: Road[] = [];
    for (const a of this.svc.castles()) {
      const pa = pos.get(a.index);
      if (!pa) continue;
      for (const i of a.adjacent) {
        const b = byIndex.get(i);
        const pb = pos.get(i);
        const key = a.index < i ? `${a.index}-${i}` : `${i}-${a.index}`;
        if (!b || !pb || i === a.index || seen.has(key)) continue;
        seen.add(key);
        out.push({ a, b, d: roadPath(pa.x, pa.y, pb.x, pb.y) });
      }
    }
    return out;
  });

  // Roads grouped into a few paths: same faction, front, the picked castle's and the best target's routes.
  protected readonly roads = computed(() => {
    const myFac = this.myFaction();
    const fading = this.layer() === 'fac';
    const picked = this.svc.selected();
    const target = this.best()?.castle.index ?? null;
    const groups = new Map<string, RoadLine>();
    let hot = '';
    let route = '';
    for (const { a, b, d } of this.roadGeo()) {
      if (target !== null && ((a.index === target && b.faction === myFac) || (b.index === target && a.faction === myFac))) {
        route += d;
        continue;
      }
      if (picked !== null && (a.index === picked || b.index === picked)) {
        hot += d;
        continue;
      }
      const dim = fading && a.faction !== myFac && b.faction !== myFac;
      const kind = a.faction === b.faction ? a.faction : 'front';
      const key = `${kind}${dim ? '-dim' : ''}`;
      const cur = groups.get(key);
      groups.set(key, cur ? { ...cur, d: cur.d + d } : { key, d, dim, color: kind === 'front' ? '' : factionInfo(a.faction).light });
    }
    const lines = [...groups.values()];
    return { same: lines.filter((l) => l.color), front: lines.filter((l) => !l.color), hot, route };
  });

  protected readonly myFaction = computed(() => this.svc.myFaction());

  // Screen pixels per map unit, so tags keep a readable size when the whole map is shown.
  private readonly svgPx = signal(0);
  protected readonly tagScale = computed(() => {
    const [, , w] = this.current();
    const perUnit = this.svgPx() / w;
    return perUnit > 0 ? Math.max(1, TAG_MIN_PX / (TAG_H * perUnit)) : 1;
  });

  protected tagLeft(n: MapNode): boolean {
    return n.x + SHIELD_W / 2 + TAG_ROOM * this.tagScale() > this.geo().w;
  }

  constructor() {
    afterNextRender(() => {
      const svg = this.host.nativeElement.querySelector('svg.war');
      if (!svg) return;
      const ro = new ResizeObserver(() => this.svgPx.set(svg.getBoundingClientRect().width));
      ro.observe(svg);
      this.destroyRef.onDestroy(() => ro.disconnect());
    });
    effect(() => {
      const g = this.geo();
      untracked(() => void this.bake(g));
    });
    effect(() => {
      const f = this.svc.focusOn();
      if (f) untracked(() => this.focus(f.index));
    });
    // A new search moves the view to what it found; a reading every few minutes does not.
    effect(() => {
      const q = this.svc.query();
      if (q.trim()) untracked(() => this.showMatches());
    });
    // A map that changed size would leave a zoomed view over a stale area: fit it back inside.
    let size = '';
    effect(() => {
      const { w, h } = this.geo();
      const next = `${w}x${h}`;
      if (next === size) return;
      size = next;
      untracked(() => this.refit(w, h));
    });
    this.destroyRef.onDestroy(() => {
      this.bakeRun++;
      this.unlisten();
    });
  }

  private inLayer(c: Castle, layer: MapLayer, myFac: CastleFaction, now: number): boolean {
    if (layer === 'fac') return c.faction === myFac;
    if (layer === 'new') return takenWithin(c, now, DAY_MS);
    if (layer === 'weak') return c.strength < WEAK_STRENGTH && c.faction !== myFac;
    return true;
  }

  protected paintFaded(f: CastleFaction): boolean {
    return this.layer() === 'fac' && f !== this.myFaction();
  }

  private async bake(g: ReturnType<typeof paintGeo>): Promise<void> {
    const run = ++this.bakeRun;
    const scale = Math.min(BAKE_SCALE, Math.sqrt(MAX_BAKE_PX / Math.max(1, g.w * g.h)));
    const paper = await bakeLayer(paperSvg(g.w, g.h), g.w, g.h, scale);
    const layers: string[] = [];
    for (let i = 0; i < FACTIONS.length; i++) {
      // A newer reading started its own bake: stop painting layers nobody will see.
      if (run !== this.bakeRun) return;
      layers.push(await bakeLayer(factionSvg(g.w, g.h, g.dots[i], FACTIONS[i].paint), g.w, g.h, scale));
    }
    if (run === this.bakeRun) this.baked.set({ paper, layers });
  }

  // --- view: zoom and drag ---

  private readonly view = signal<[number, number, number, number] | null>(null);
  protected readonly viewBox = computed(() => {
    const { w, h } = this.geo();
    return (this.view() ?? [0, 0, w, h]).join(' ');
  });

  private dragFrom: { x: number; y: number; vx: number; vy: number } | null = null;
  // Window listeners only while a drag is on, so mouse moves elsewhere in the app cost nothing.
  private readonly onMove = (e: MouseEvent): void => this.drag(e);
  private readonly onUp = (): void => this.dragEnd();
  private moved = false;
  protected readonly dragging = signal(false);

  private current(): [number, number, number, number] {
    const { w, h } = this.geo();
    return this.view() ?? [0, 0, w, h];
  }

  private zoomBy(k: number, px?: number, py?: number): void {
    const { w: fullW, h: fullH } = this.geo();
    const [x, y, w, h] = this.current();
    const cx = px ?? x + w / 2;
    const cy = py ?? y + h / 2;
    const nw = Math.min(fullW, Math.max(MIN_W, w / k));
    const nh = nw * (fullH / fullW);
    this.setView(cx - ((cx - x) * nw) / w, cy - ((cy - y) * nh) / h, nw, nh);
  }

  // Keeps the view over the map: dragging or zooming at an edge never leaves only empty space.
  private setView(x: number, y: number, w: number, h: number): void {
    const { w: fullW, h: fullH } = this.geo();
    const clamp = (v: number, max: number) => Math.min(Math.max(v, 0), Math.max(0, max));
    this.view.set([clamp(x, fullW - w), clamp(y, fullH - h), w, h]);
  }

  private refit(fullW: number, fullH: number): void {
    const v = this.view();
    if (!v) return;
    const nw = Math.min(fullW, Math.max(MIN_W, v[2]));
    this.setView(v[0], v[1], nw, nw * (fullH / fullW));
  }

  protected zoomIn(): void {
    this.zoomBy(ZOOM_IN);
  }

  protected zoomOut(): void {
    this.zoomBy(1 / ZOOM_IN);
  }

  protected fit(): void {
    this.view.set(null);
  }

  private scrollIntoView(): void {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.host.nativeElement.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'nearest' });
  }

  focus(index: number): void {
    const p = this.geo().pos.get(index);
    if (!p) return;
    const { w, h } = this.geo();
    const fw = Math.min(FOCUS_W, w);
    const fh = fw * (h / w);
    this.setView(p.x - fw / 2, p.y - fh / 2, fw, fh);
    this.scrollIntoView();
  }

  protected showMatches(): void {
    const { pos, w: fullW, h: fullH } = this.geo();
    const pts = [...this.matches()].map((i) => pos.get(i)).filter((p) => !!p);
    if (!pts.length) return;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const ratio = fullH / fullW;
    const boxW = Math.max(...xs) - Math.min(...xs) + 2 * PICK_PAD;
    const boxH = Math.max(...ys) - Math.min(...ys) + 2 * PICK_PAD;
    const w = Math.min(fullW, Math.max(MIN_W, boxW, boxH / ratio));
    const h = w * ratio;
    this.setView((Math.max(...xs) + Math.min(...xs)) / 2 - w / 2, (Math.max(...ys) + Math.min(...ys)) / 2 - h / 2, w, h);
  }

  protected wheel(e: WheelEvent, svg: Element): void {
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    const [x, y, w, h] = this.current();
    this.zoomBy(e.deltaY < 0 ? WHEEL_IN : 1 / WHEEL_IN, x + ((e.clientX - r.left) / r.width) * w, y + ((e.clientY - r.top) / r.height) * h);
  }

  protected dragStart(e: MouseEvent): void {
    if (e.button !== 0) return;
    const [x, y] = this.current();
    this.dragFrom = { x: e.clientX, y: e.clientY, vx: x, vy: y };
    this.moved = false;
    this.dragging.set(true);
    window.addEventListener('mousemove', this.onMove);
    window.addEventListener('mouseup', this.onUp);
  }

  private unlisten(): void {
    window.removeEventListener('mousemove', this.onMove);
    window.removeEventListener('mouseup', this.onUp);
  }

  protected drag(e: MouseEvent): void {
    if (!this.dragFrom) return;
    const svg = this.host.nativeElement.querySelector('svg.war');
    if (!svg) return;
    if (Math.hypot(e.clientX - this.dragFrom.x, e.clientY - this.dragFrom.y) > CLICK_SLOP) this.moved = true;
    const r = svg.getBoundingClientRect();
    const [, , w, h] = this.current();
    this.setView(this.dragFrom.vx - ((e.clientX - this.dragFrom.x) / r.width) * w, this.dragFrom.vy - ((e.clientY - this.dragFrom.y) / r.height) * h, w, h);
  }

  protected dragEnd(): void {
    this.unlisten();
    this.dragFrom = null;
    this.dragging.set(false);
  }

  protected pick(n: MapNode): void {
    if (!this.moved) this.svc.select(n.c.index);
  }

  protected pickKey(n: MapNode, e: Event): void {
    e.preventDefault();
    this.svc.select(n.c.index);
  }

  protected showTipAt(n: MapNode, el: Element, box: HTMLElement): void {
    const r = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    let left = r.right - b.left + 8;
    let top = r.top - b.top;
    if (left > b.width - TIP_W) left = r.left - b.left - TIP_W - 8;
    if (top > b.height - TIP_H) top = b.height - TIP_H;
    this.hover.set({ n, left: Math.max(0, left), top: Math.max(0, top) });
  }

  protected showTip(n: MapNode, e: MouseEvent, box: HTMLElement): void {
    if (this.dragFrom) return;
    const r = box.getBoundingClientRect();
    let left = e.clientX - r.left + 16;
    let top = e.clientY - r.top + 16;
    if (left > r.width - TIP_W) left -= TIP_W + 30;
    if (top > r.height - TIP_H) top -= TIP_H + 20;
    this.hover.set({ n, left: Math.max(0, left), top: Math.max(0, top) });
  }

  // --- text helpers ---

  protected setQuery(v: string): void {
    this.svc.query.set(v);
  }

  protected color(f: CastleFaction): string {
    return factionInfo(f).light;
  }

  protected tagText(tag: MapTag): string {
    return this.i18n.t('castles.map.tag.' + tag);
  }

  protected name(c: Castle): string {
    return this.i18n.t('castles.named', { t: this.i18n.t('castles.tier.' + castleTier(c.commanders)), n: c.index });
  }

  protected pct(s: number): number {
    return Math.round(s * 100);
  }

  protected num(n: number): string {
    return n.toLocaleString(this.i18n.locale());
  }

  protected taken(c: Castle): string {
    const at = parseTime(c.captured);
    return at ? this.i18n.t('castles.ago', { t: span(this.i18n, this.svc.now() - at) }) : '—';
  }
}

// Slightly curved road between two castles, cut short at both shields.
function roadPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = (dx / len) * ROAD_GAP;
  const uy = (dy / len) * ROAD_GAP;
  const ax = x1 + ux;
  const ay = y1 + uy;
  const bx = x2 - ux;
  const by = y2 - uy;
  const mx = (ax + bx) / 2 + (by - ay) * ROAD_BEND;
  const my = (ay + by) / 2 - (bx - ax) * ROAD_BEND;
  const f = (v: number): string => v.toFixed(1);
  return `M${f(ax)} ${f(ay)}Q${f(mx)} ${f(my)} ${f(bx)} ${f(by)}`;
}
