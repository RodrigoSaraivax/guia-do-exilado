import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { bridge, type Pob2Tree, type PobTreeSpec, type TreeKey, type TreePan, type TreeShow } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { ObsAppViewService } from '../background/obs-app-view.service';
import { PobService } from '../background/pob.service';
import { I18n, TPipe } from '../i18n/i18n';
import { keyLabel } from '../ui/key-label';
import { ascendancyOf, classOf, diffSpecs, startIndex, stepIndex } from './tree-diff';
import { ascendancyInNodes, ascendancyStartOf, buildScene, type Scene } from './tree-scene';
import { paintScene, type Viewport } from './tree-paint';
import { ATTRS, attrLabels } from './tree-attr';
import { TREE_OPACITY_DEFAULT, TREE_OPACITY_MIN } from './tree-settings';
import { demoSpecs, demoTree, fetchDemoTree } from './tree-demo';

type Point = { x: number; y: number };

const SCALE_MIN = 0.3;
const SCALE_MAX = 4;
const ZOOM_STEP = 1.08;
// Screen pixels (DIP).
const NUDGE = 1;
const NUDGE_FAST = 10;
// The main process saves after a short pause, so a config broadcast this recent still has the old place: ignored so the drawing does not jump back.
const LOCAL_VIEW_WINS_MS = 600;
// OBS copy of the drawing: at most this often while panning, at most this wide (OBS rarely shows the tree bigger).
const OBS_FRAME_MS = 250;
const OBS_FRAME_MAX_W = 1600;
const OBS_FRAME_QUALITY = 0.85;

const ARROWS: Partial<Record<TreeKey, Point>> = {
  up: { x: 0, y: -NUDGE },
  down: { x: 0, y: NUDGE },
  left: { x: -NUDGE, y: 0 },
  right: { x: NUDGE, y: 0 },
  upFast: { x: 0, y: -NUDGE_FAST },
  downFast: { x: 0, y: NUDGE_FAST },
  leftFast: { x: -NUDGE_FAST, y: 0 },
  rightFast: { x: NUDGE_FAST, y: 0 },
};

function messageKey(code: string | undefined): string | null {
  if (code === 'NO_BUILD') return 'pob2.noBuild';
  if (code === 'POB2_MISSING') return 'pob2.missing';
  if (code === 'APP_ONLY') return 'pob2.appOnly';
  if (code === 'POB2_NO_TREE' || code === 'POB2_READ_FAILED') return 'pob2.readFailed';
  return null;
}

// Every click passes through except on the toolbar; the player lines it up by hand. Nothing is read from the screen.
@Component({
  selector: 'app-tree-overlay',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tree-overlay.component.html',
  styleUrls: ['../tools/widgets.scss', './tree-overlay.component.scss'],
})
export class TreeOverlayComponent implements AfterViewInit, OnDestroy {
  private cfg = inject(ConfigService);
  private data = inject(DataService);
  private pob = inject(PobService);
  private i18n = inject(I18n);
  private obs = inject(ObsAppViewService);

  protected readonly keys = computed(() => {
    const hk = this.cfg.config().hotkeys;
    return {
      prev: keyLabel(hk.treePrev),
      next: keyLabel(hk.treeNext),
      zoomIn: keyLabel(hk.treeZoomIn),
      zoomOut: keyLabel(hk.treeZoomOut),
      arrows: [hk.treeUp, hk.treeDown, hk.treeLeft, hk.treeRight].map(keyLabel).join(''),
    };
  });

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('cv');
  private readonly toolbar = viewChild.required<ElementRef<HTMLElement>>('tb');

  protected readonly dots = [[2, 2], [6, 2], [10, 2], [2, 6], [6, 6], [10, 6], [2, 10], [6, 10], [10, 10]];
  private readonly demo = !bridge.isElectron && new URLSearchParams(location.hash.split('?')[1] ?? '').get('demo') === '1';

  private readonly show = signal<TreeShow>({ zoom: 1, gameHeight: 1080 });
  private readonly size = signal({ w: window.innerWidth, h: window.innerHeight });
  protected readonly ATTRS = ATTRS;
  protected readonly specs = signal<PobTreeSpec[]>([]);
  protected readonly index = signal(0);
  private readonly tree = signal<Pob2Tree | null>(null);
  protected readonly loading = signal(true);
  private readonly errorKey = signal<string | null>(null);
  private readonly errorText = signal('');
  protected readonly ascView = signal(false);
  // Offset from the window centre in DIP; null = centre.
  private readonly pos = signal<Point | null>(null);
  // DIP, this session only.
  private readonly ascPos = signal<Point>({ x: 0, y: 0 });
  protected readonly scale = signal(1);
  protected readonly opacity = signal(TREE_OPACITY_DEFAULT);
  protected readonly dragging = signal(false);
  protected readonly follow = signal(true);
  protected readonly pinned = signal(false);
  protected readonly help = signal(true);

  protected readonly opacityMin = TREE_OPACITY_MIN;
  private readonly trees = new Map<string, Pob2Tree>();
  private profileId = '';
  private loadSeq = 0;
  private drag: { x: number; y: number; from: Point } | null = null;
  private lastCfgTree = '';
  // ms; see LOCAL_VIEW_WINS_MS.
  private localViewAt = 0;
  private raf = 0;
  private rectsRaf = 0;
  private obsTimer = 0;
  private obsCanvas: HTMLCanvasElement | null = null;
  protected readonly obsFrame = signal('');
  private subs: (() => void)[] = [];
  private ro: ResizeObserver | null = null;
  private viewReady = false;

  private readonly spec = computed(() => this.specs()[this.index()] ?? null);
  private readonly prevSpec = computed(() => (this.index() > 0 ? (this.specs()[this.index() - 1] ?? null) : null));

  private readonly ascendancy = computed(() => {
    const t = this.tree();
    const s = this.spec();
    if (!t || !s) return null;
    const fromClass = ascendancyOf(t.classes, s.classId, s.ascendClassId);
    return ascendancyInNodes(t, [...s.nodes, ...(this.prevSpec()?.nodes ?? [])], fromClass);
  });
  protected readonly ascLabel = computed(() => {
    const a = this.ascendancy();
    return a ? (this.data.loaded() ? this.data.gameName(a, 'classes') : a) : '';
  });

  private readonly scene = computed<Scene | null>(() => {
    const t = this.tree();
    const s = this.spec();
    if (!t || !s) return null;
    const diff = diffSpecs(s.nodes, this.prevSpec()?.nodes ?? null);
    const asc = this.ascView() ? this.ascendancy() : null;
    if (this.ascView() && !asc) return null;
    const origin = asc ? ascendancyStartOf(t, asc) : (classOf(t.classes, s.classId)?.startNode ?? null);
    return buildScene(t, diff, asc, origin, { set1: s.set1, set2: s.set2, str: s.str, dex: s.dex, int: s.int });
  });

  protected readonly counts = computed(() => {
    const c = { added: 0, kept: 0, removed: 0, set1: 0, set2: 0, str: 0, dex: 0, int: 0 };
    for (const n of this.scene()?.nodes ?? []) {
      if (n.kind === 'start') continue;
      c[n.state]++;
      if (n.set) c[n.set === 1 ? 'set1' : 'set2']++;
      if (n.attr) c[n.attr]++;
    }
    return c;
  });

  // Attribute names follow the game language.
  protected readonly attr = computed(() => attrLabels((k) => this.data.term(k)));

  protected readonly title = computed(() => {
    const s = this.spec();
    if (!s) return this.i18n.t('treeov.title');
    return this.i18n.t('treeov.spec', { n: this.index() + 1, m: this.specs().length, title: s.title.trim() || this.i18n.t('treeov.untitled') });
  });

  protected readonly message = computed(() => {
    if (this.errorKey()) return this.i18n.t(this.errorKey()!);
    if (this.errorText()) return this.errorText();
    if (this.loading()) return this.i18n.t('treeov.loading');
    const sc = this.scene();
    if (this.ascView() && !sc?.nodes.some((n) => n.kind !== 'start')) return this.i18n.t('treeov.noAsc', { name: this.ascLabel() });
    if (sc && sc.nodes.length <= 1) return this.i18n.t('treeov.empty');
    return '';
  });

  protected readonly scalePct = computed(() => Math.round(this.scale() * 100));

  constructor() {
    document.body.classList.add('hud-mode');
    this.data.load().catch(() => undefined);
    this.subs.push(
      bridge.tree.onShow((s) => this.onShow(s)),
      bridge.tree.onKey((k) => this.onKey(k)),
      bridge.tree.onPan((p) => this.onPan(p)),
    );
    effect(() => {
      const t = this.cfg.config().tree;
      untracked(() => this.adoptConfig(t, false));
    });
    // One paint per change, never per frame.
    effect(() => {
      const vp = this.viewport();
      const sc = this.scene();
      untracked(() => this.queuePaint(sc, vp));
    });
    effect(() => {
      const on = this.obs.recording();
      untracked(() => (on ? this.queueObsFrame() : this.obsFrame.set('')));
    });
    window.addEventListener('resize', this.onResize);
  }

  private readonly viewport = computed<Viewport>(() => {
    const show = this.show();
    const off = this.ascView() ? this.ascPos() : (this.pos() ?? { x: 0, y: 0 });
    const { w, h } = this.size();
    return {
      width: w,
      height: h,
      // game height / 10000 screen px per tree unit, times the zoom, in page px.
      unit: ((show.gameHeight / 10000) * this.scale()) / show.zoom,
      x: w / 2 + off.x / show.zoom,
      y: h / 2 + off.y / show.zoom,
      dpr: window.devicePixelRatio || 1,
    };
  });

  ngAfterViewInit(): void {
    this.ro = new ResizeObserver(() => this.sendRects());
    this.ro.observe(this.toolbar().nativeElement);
    this.viewReady = true;
    this.sendRects();
  }

  ngOnDestroy(): void {
    this.subs.forEach((u) => u());
    this.ro?.disconnect();
    window.removeEventListener('resize', this.onResize);
    cancelAnimationFrame(this.raf);
    cancelAnimationFrame(this.rectsRaf);
    clearTimeout(this.obsTimer);
  }

  private readonly onResize = () => {
    this.size.set({ w: window.innerWidth, h: window.innerHeight });
    if (this.viewReady) this.sendRects();
  };

  private onShow(s: TreeShow): void {
    const zoom = Number(s?.zoom) > 0 ? Number(s.zoom) : 1;
    const gameHeight = Number(s?.gameHeight) > 0 ? Number(s.gameHeight) : window.innerHeight;
    this.show.set({ zoom, gameHeight });
    this.onResize();
    this.adoptConfig(this.cfg.config().tree, true);
    this.help.set(this.cfg.config().tree?.pos == null);
    void this.load();
  }

  private adoptConfig(t: { pos?: Point | null; scale?: number; opacity?: number; follow?: boolean; pinned?: boolean } | undefined, all: boolean): void {
    const prev = JSON.parse(this.lastCfgTree || '{}') as typeof t & object;
    this.lastCfgTree = JSON.stringify(t ?? {});
    if (!t || (this.dragging() && !all)) return;
    const changed = (k: 'pos' | 'scale' | 'opacity' | 'follow' | 'pinned') => all || JSON.stringify(prev?.[k]) !== JSON.stringify(t[k]);
    const localWins = !all && Date.now() - this.localViewAt < LOCAL_VIEW_WINS_MS;
    if (changed('pos') && !localWins) this.pos.set(t.pos ?? null);
    if (changed('scale') && !localWins) this.scale.set(t.scale ?? 1);
    if (changed('opacity')) this.opacity.set(t.opacity ?? TREE_OPACITY_DEFAULT);
    if (changed('follow')) this.follow.set(t.follow !== false);
    if (changed('pinned')) this.pinned.set(t.pinned === true);
  }

  // Every opening: the player may have changed build in the app.
  private async load(): Promise<void> {
    const seq = ++this.loadSeq;
    this.errorKey.set(null);
    this.errorText.set('');
    if (this.demo) return this.loadDemo(seq);
    const res = await this.pob.buildData();
    if (seq !== this.loadSeq) return;
    if (!res.ok) return this.fail(messageKey(res.code), res.error);
    const specs = res.data.treeSpecs;
    if (!specs.length) return this.fail('treeov.noTrees', '');
    const keep = res.data.profileId === this.profileId && specs.length === this.specs().length;
    this.profileId = res.data.profileId;
    this.specs.set(specs);
    if (!keep) this.index.set(startIndex(specs));
    await this.loadTree(seq);
  }

  private async loadDemo(seq: number): Promise<void> {
    const src = new URLSearchParams(location.hash.split('?')[1] ?? '').get('src');
    const tree = (src && (await fetchDemoTree(src))) || demoTree();
    if (seq !== this.loadSeq) return;
    this.trees.set(tree.version, tree);
    this.specs.set(demoSpecs(tree));
    this.index.set(startIndex(this.specs()));
    this.tree.set(tree);
    this.loading.set(false);
  }

  private async loadTree(seq = this.loadSeq): Promise<void> {
    const version = this.spec()?.treeVersion ?? '';
    const cached = this.trees.get(version);
    if (cached) {
      this.tree.set(cached);
      this.loading.set(false);
      return;
    }
    this.loading.set(true);
    const res = await this.pob.pob2Tree(version);
    if (seq !== this.loadSeq) return;
    if (res.ok) this.trees.set(version, res.data);
    // The player stepped to a tree of another version meanwhile: drop this late reply.
    if ((this.spec()?.treeVersion ?? '') !== version) return;
    if (!res.ok) return this.fail(messageKey(res.code), res.error);
    this.tree.set(res.data);
    this.loading.set(false);
  }

  private fail(key: string | null, text: string): void {
    this.loading.set(false);
    this.tree.set(null);
    this.errorKey.set(key);
    this.errorText.set(key ? '' : text || this.i18n.t('pob2.readFailed'));
  }

  private onKey(k: TreeKey): void {
    if (k === 'prev' || k === 'next') return this.step(k === 'prev' ? -1 : 1);
    if (k === 'zoomIn' || k === 'zoomOut') return this.zoom(k === 'zoomIn' ? 1 : -1);
    const d = ARROWS[k];
    if (d) this.moveBy(d);
  }

  protected step(dir: number): void {
    const next = stepIndex(this.index(), dir, this.specs().length);
    if (next === this.index()) return;
    this.index.set(next);
    void this.loadTree();
  }

  protected zoom(dir: number): void {
    const next = Math.max(SCALE_MIN, Math.min(SCALE_MAX, dir > 0 ? this.scale() * ZOOM_STEP : this.scale() / ZOOM_STEP));
    this.scale.set(Math.round(next * 1000) / 1000);
    this.localViewAt = Date.now();
    bridge.tree.saveView({ scale: this.scale() });
  }

  protected toggleAsc(): void {
    this.ascView.update((v) => !v);
  }

  protected setOpacity(v: string, save: boolean): void {
    this.opacity.set(Math.max(TREE_OPACITY_MIN, Math.min(1, Number(v) || TREE_OPACITY_DEFAULT)));
    if (save) bridge.tree.saveView({ opacity: this.opacity() });
  }

  protected toggleFollow(): void {
    this.follow.update((v) => !v);
    bridge.tree.saveView({ follow: this.follow() });
  }

  protected toggleHelp(): void {
    this.help.update((v) => !v);
  }

  protected togglePin(): void {
    this.pinned.update((v) => !v);
    bridge.tree.saveView({ pinned: this.pinned() });
  }

  private onPan(p: TreePan): void {
    if (this.drag) return;
    const dx = Number(p?.dx) || 0;
    const dy = Number(p?.dy) || 0;
    if (dx || dy) {
      const o = this.currentOffset();
      this.setOffset({ x: o.x + dx, y: o.y + dy }, false);
    }
    if (p?.end) this.setOffset(this.currentOffset(), true);
  }

  protected close(): void {
    bridge.tree.close();
  }

  private currentOffset(): Point {
    return this.ascView() ? this.ascPos() : (this.pos() ?? { x: 0, y: 0 });
  }

  private setOffset(p: Point, save: boolean): void {
    const q = { x: Math.round(p.x), y: Math.round(p.y) };
    if (this.ascView()) return this.ascPos.set(q);
    this.pos.set(q);
    this.localViewAt = Date.now();
    if (save) bridge.tree.saveView({ pos: q });
  }

  private moveBy(d: Point): void {
    const p = this.currentOffset();
    this.setOffset({ x: p.x + d.x, y: p.y + d.y }, true);
  }

  protected dragStart(ev: PointerEvent): void {
    if (ev.button !== 0) return;
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    this.drag = { x: ev.clientX, y: ev.clientY, from: this.currentOffset() };
    this.dragging.set(true);
  }

  protected dragMove(ev: PointerEvent): void {
    if (!this.drag) return;
    const z = this.show().zoom;
    this.setOffset({ x: this.drag.from.x + (ev.clientX - this.drag.x) * z, y: this.drag.from.y + (ev.clientY - this.drag.y) * z }, false);
  }

  protected dragEnd(ev: PointerEvent): void {
    if (!this.drag) return;
    (ev.currentTarget as HTMLElement).releasePointerCapture?.(ev.pointerId);
    this.drag = null;
    this.dragging.set(false);
    this.setOffset(this.currentOffset(), true);
  }

  private queuePaint(sc: Scene | null, vp: Viewport): void {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => {
      const cv = this.canvas().nativeElement;
      paintScene(cv, sc, vp, this.attr().letters);
      this.queueObsFrame();
    });
  }

  // OBS cannot replay a canvas: while it records, the drawing is copied into an image that only OBS shows.
  private queueObsFrame(): void {
    if (!this.obs.recording() || this.obsTimer) return;
    this.obsTimer = window.setTimeout(() => {
      this.obsTimer = 0;
      if (this.obs.recording()) this.obsFrame.set(this.obsSnapshot());
    }, OBS_FRAME_MS);
  }

  private obsSnapshot(): string {
    const cv = this.canvas().nativeElement;
    // A canvas not sized yet gives "data:,", a broken image in OBS.
    if (!cv.width || !cv.height) return '';
    const k = Math.min(1, OBS_FRAME_MAX_W / Math.max(1, cv.width));
    if (k === 1) return cv.toDataURL('image/webp', OBS_FRAME_QUALITY);
    const out = (this.obsCanvas ??= document.createElement('canvas'));
    out.width = Math.max(1, Math.round(cv.width * k));
    out.height = Math.max(1, Math.round(cv.height * k));
    out.getContext('2d')?.drawImage(cv, 0, 0, out.width, out.height);
    return out.toDataURL('image/webp', OBS_FRAME_QUALITY);
  }

  private sendRects(): void {
    cancelAnimationFrame(this.rectsRaf);
    this.rectsRaf = requestAnimationFrame(() => {
      const r = this.toolbar().nativeElement.getBoundingClientRect();
      bridge.tree.setRects([{ x: r.left, y: r.top, w: r.width, h: r.height }]);
    });
  }
}
