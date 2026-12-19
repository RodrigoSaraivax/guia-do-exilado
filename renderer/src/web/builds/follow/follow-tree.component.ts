import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterRenderEffect, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import type { FollowTree } from '../../../../../ipc/models';
import { bridge, type Pob2Tree } from '../../background/bridge';
import { PobService } from '../../background/pob.service';
import { TPipe } from '../../i18n/i18n';
import { IconComponent } from '../../ui/icon.component';
import { demoTree } from '../../passive-tree/tree-demo';
import { ATTRS, attrLabels, attrMap } from '../../passive-tree/tree-attr';
import { DataService } from '../../background/data.service';
import { ascendancyOf, diffSpecs, stateMap, type NodeState } from '../../passive-tree/tree-diff';
import { ascendancyInNodes, ascendancyStartOf } from '../../passive-tree/tree-scene';
import { nodeAt, paintStageTree, stagePoints, type TreeFrame, type TreeView } from './follow-tree-paint';

type TreeState = { kind: 'loading' } | { kind: 'ready'; tree: Pob2Tree } | { kind: 'none' };

// Node under the mouse; left/top = where the tooltip goes (viewport px).
interface HoverTip {
  id: number;
  left: number;
  top: number;
  // Mouse point, to flip or clamp the tooltip once its size is known.
  x: number;
  y: number;
}

const STATE_KEY: Readonly<Record<NodeState, string>> = { added: 'follow.tree.tip.added', kept: 'follow.tree.tip.kept', removed: 'follow.tree.tip.removed' };
const TIP_GAP = 14;
const SCREEN_MARGIN = 8;
// Below the corner buttons, so the fitted view does not hide points under them.
const BAR_GAP = 4;

const DEMO_VERSION = 'demo';

@Component({
  selector: 'app-follow-tree',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bx-h">
      <h3>{{ 'follow.tree.title' | t }}</h3>
      <span>{{ (total() === 1 ? 'follow.tree.total.one' : 'follow.tree.total') | t: { n: total() } }}</span>
    </div>
    @if (state().kind === 'ready') {
      <div
        class="canvas"
        #box
        [class.grab]="!!view()"
        [class.dragging]="dragging()"
        (wheel)="onWheel($event)"
        (pointerdown)="onDown($event)"
        (pointermove)="onMove($event)"
        (pointerup)="onUp($event)"
        (pointercancel)="onUp($event)"
        (pointerleave)="hideTip()"
        (dblclick)="onDouble($event)"
      >
        <canvas #cv [attr.aria-label]="'follow.tree.title' | t" role="img"></canvas>
        @if (ascLabel()) {
          <button
            type="button"
            class="asc"
            [class.on]="ascView()"
            [attr.aria-pressed]="ascView()"
            [title]="ascView() ? ('treeov.ascHide' | t) : ('treeov.ascShow' | t: { name: ascLabel() })"
            [attr.aria-label]="ascView() ? ('treeov.ascHide' | t) : ('treeov.ascShow' | t: { name: ascLabel() })"
            (click)="toggleAsc()"
          >
            {{ ascLabel() }}
          </button>
        }
        <div class="zoom" #bar>
          <button type="button" (click)="zoomBy(ZOOM_STEP)" [title]="'follow.tree.zoomIn' | t" [attr.aria-label]="'follow.tree.zoomIn' | t">
            <app-icon name="plus" [size]="14" />
          </button>
          <button type="button" (click)="zoomBy(1 / ZOOM_STEP)" [title]="'follow.tree.zoomOut' | t" [attr.aria-label]="'follow.tree.zoomOut' | t">
            <app-icon name="minus" [size]="14" />
          </button>
          <button type="button" class="fit" [disabled]="!view()" (click)="fit()" [title]="'follow.tree.fit' | t">{{ 'follow.tree.fitShort' | t }}</button>
        </div>
      </div>
    }
    <div class="stats">
      @if (prevTree()) {
        <span class="big"><b>+{{ added() }}</b> {{ (added() === 1 ? 'follow.tree.added.one' : 'follow.tree.added') | t }}</span>
      } @else {
        <span class="big"><b>{{ total() }}</b> {{ (total() === 1 ? 'follow.tree.points.one' : 'follow.tree.points') | t }}</span>
      }
      @if (asc()) {
        <span class="muted">{{ (asc() === 1 ? 'follow.tree.asc.one' : 'follow.tree.asc') | t: { n: asc() } }}</span>
      }
      @if (state().kind === 'ready') {
        <span class="legend">
          <i class="dot kept"></i>{{ 'follow.tree.kept' | t }} <i class="dot new"></i>{{ 'follow.tree.new' | t }}
          @if (set1().size) {
            <i class="dot set1"></i>{{ 'follow.tree.set1' | t }}
          }
          @if (set2().size) {
            <i class="dot set2"></i>{{ 'follow.tree.set2' | t }}
          }
          @for (a of usedAttrs(); track a) {
            <i class="badge {{ a }}" aria-hidden="true" [title]="'treeov.attr' | t">{{ attr().letters[a] }}</i>{{ attr().names[a] }}
          }
        </span>
      }
    </div>
    @if (tipInfo(); as ti) {
      <div #tipEl class="node-tip" role="tooltip" popover="manual" [style.left.px]="hover()?.left" [style.top.px]="hover()?.top">
        <strong>{{ ti.name }}</strong>
        @for (line of ti.stats; track $index) {
          <span class="stat">{{ line }}</span>
        }
        @if (ti.attr) {
          <span class="attr {{ ti.attr }}">{{ 'follow.tree.tip.attr' | t: { attr: attr().names[ti.attr] } }}</span>
        }
        @if (ti.state || ti.set) {
          <span class="state">
            @if (ti.state) {
              <i class="dot {{ ti.state === 'added' ? 'new' : ti.state }}"></i>{{ STATE_KEY[ti.state] | t }}
            }
            @if (ti.set) {
              <i class="dot set{{ ti.set }}"></i>{{ (ti.set === 1 ? 'follow.tree.set1' : 'follow.tree.set2') | t }}
            }
          </span>
        }
      </div>
    }
    @if (ascView() && ascLabel() && !asc()) {
      <p class="hint">{{ 'treeov.noAsc' | t: { name: ascLabel() } }}</p>
    }
    @if (state().kind === 'loading') {
      <p class="hint">{{ 'follow.tree.loading' | t }}</p>
    } @else if (state().kind === 'none') {
      <p class="hint">{{ 'follow.tree.noPob' | t }}</p>
    }
  `,
  styleUrls: ['./follow-box.scss', './follow-tree.component.scss'],
})
export class FollowTreeComponent {
  private readonly pob = inject(PobService);
  private readonly data = inject(DataService);
  readonly tree = input.required<FollowTree>();
  readonly prevTree = input<FollowTree | null>(null);

  private readonly box = viewChild<ElementRef<HTMLElement>>('box');
  private readonly cv = viewChild<ElementRef<HTMLCanvasElement>>('cv');
  private readonly bar = viewChild<ElementRef<HTMLElement>>('bar');
  private readonly tipEl = viewChild<ElementRef<HTMLElement>>('tipEl');
  private readonly width = signal(0);
  protected readonly ZOOM_STEP = 1.25;
  protected readonly STATE_KEY = STATE_KEY;
  // null = fit the stage's points; once zoomed, the same view stays when the stage changes.
  protected readonly view = signal<TreeView | null>(null);
  protected readonly dragging = signal(false);
  protected readonly ascView = signal(false);
  protected readonly hover = signal<HoverTip | null>(null);
  private frame: TreeFrame | null = null;
  private drag: { id: number; x: number; y: number } | null = null;
  protected readonly state = signal<TreeState>({ kind: 'loading' });
  private static readonly cache = new Map<string, Promise<Pob2Tree | null>>();

  private readonly nodes = computed(() => new Set(this.tree().nodes));
  private readonly before = computed(() => new Set(this.prevTree()?.nodes ?? []));
  protected readonly set1 = computed(() => new Set(this.tree().set1 ?? []));
  protected readonly set2 = computed(() => new Set(this.tree().set2 ?? []));
  private readonly attrs = computed(() => {
    const own = this.nodes();
    const all = attrMap(this.tree());
    return new Map([...all].filter(([id]) => own.has(id)));
  });
  protected readonly usedAttrs = computed(() => ATTRS.filter((a) => [...this.attrs().values()].includes(a)));
  protected readonly attr = computed(() => attrLabels((k) => this.data.term(k)));
  private readonly loaded = computed(() => {
    const s = this.state();
    return s.kind === 'ready' ? s.tree : null;
  });
  // With the tree file the class start and ascendancy points are left out of the count.
  private readonly points = computed(() => {
    const t = this.loaded();
    return t ? stagePoints(t, this.nodes()) : { main: this.nodes().size, ascendancy: 0 };
  });
  protected readonly total = computed(() => this.points().main);
  protected readonly asc = computed(() => this.points().ascendancy);
  // Same choice as the Alt+T overlay: the ascendancy with the most points, else the class one.
  private readonly ascendancy = computed(() => {
    const t = this.loaded();
    const tr = this.tree();
    if (!t) return null;
    const fromClass = ascendancyOf(t.classes, tr.classId ?? -1, tr.ascendClassId ?? 0);
    return ascendancyInNodes(t, [...tr.nodes, ...(this.prevTree()?.nodes ?? [])], fromClass);
  });
  protected readonly ascLabel = computed(() => {
    const a = this.ascendancy();
    return a ? (this.data.loaded() ? this.data.gameName(a, 'classes') : a) : '';
  });
  private readonly shownAsc = computed(() => (this.ascView() ? this.ascendancy() : null));
  private readonly states = computed(() => stateMap(diffSpecs(this.tree().nodes, this.prevTree()?.nodes ?? [])));
  protected readonly tipInfo = computed(() => {
    const id = this.hover()?.id;
    const n = id != null ? this.loaded()?.nodes[String(id)] : undefined;
    if (id == null || !n || (!n.name && !n.stats?.length)) return null;
    const state = this.states().get(id) ?? null;
    const set = state === 'removed' ? 0 : this.set1().has(id) ? 1 : this.set2().has(id) ? 2 : 0;
    return { name: n.name, stats: n.stats ?? [], state, set, attr: state === 'removed' ? undefined : this.attrs().get(id) };
  });
  protected readonly added = computed(() => {
    const t = this.loaded();
    const fresh = new Set([...this.nodes()].filter((id) => !this.before().has(id)));
    return t ? stagePoints(t, fresh).main : fresh.size;
  });

  // Another stage hands a new tree object with the same version: no reload (no loading flash).
  private readonly version = computed(() => this.tree().version);

  constructor() {
    effect(() => {
      const version = this.version();
      untracked(() => void this.load(version));
    });
    const ro = new ResizeObserver((e) => this.width.set(Math.round(e[0]?.contentRect.width ?? 0)));
    inject(DestroyRef).onDestroy(() => ro.disconnect());
    afterRenderEffect(() => {
      const box = this.box()?.nativeElement;
      const cv = this.cv()?.nativeElement;
      const tree = this.loaded();
      if (!box || !cv || !tree) return;
      ro.disconnect();
      ro.observe(box);
      const w = this.width() || box.clientWidth;
      const t = this.tree();
      const asc = this.shownAsc();
      const startNode = asc ? ascendancyStartOf(tree, asc) : (tree.classes.find((c) => c.id === t.classId)?.startNode ?? null);
      const bar = this.bar()?.nativeElement;
      const inset = bar ? bar.offsetTop + bar.offsetHeight + BAR_GAP : 0;
      const paint = { tree, nodes: this.nodes(), before: this.before(), startNode, set1: this.set1(), set2: this.set2(), attrs: this.attrs(), letters: this.attr().letters, ascendancy: asc };
      this.frame = paintStageTree(cv, w, box.clientHeight, paint, this.view(), inset);
    });
    // Once drawn its size is known: beside the mouse and inside the window.
    afterRenderEffect(() => {
      const h = this.hover();
      const el = this.tipEl()?.nativeElement;
      if (!h || !el) return;
      if (!el.matches(':popover-open')) el.showPopover();
      const { width, height } = el.getBoundingClientRect();
      const roomRight = window.innerWidth - h.x - TIP_GAP - SCREEN_MARGIN;
      const left = width <= roomRight ? h.x + TIP_GAP : Math.max(SCREEN_MARGIN, h.x - TIP_GAP - width);
      const top = Math.max(SCREEN_MARGIN, Math.min(h.y + TIP_GAP, window.innerHeight - height - SCREEN_MARGIN));
      if (left !== h.left || top !== h.top) this.hover.set({ ...h, left, top });
    });
  }

  protected toggleAsc(): void {
    this.ascView.update((v) => !v);
    this.view.set(null);
    this.hideTip();
  }

  protected hideTip(): void {
    if (this.hover()) this.hover.set(null);
  }

  // The tooltip stays where it opened until the mouse reaches another point.
  private hoverAt(e: PointerEvent): void {
    const f = this.frame;
    const box = e.currentTarget as HTMLElement;
    if (!f || (e.target as HTMLElement).closest('.zoom, .asc')) return this.hideTip();
    const r = box.getBoundingClientRect();
    const id = nodeAt(f, box.clientWidth, box.clientHeight, e.clientX - r.left, e.clientY - r.top);
    if (id == null) return this.hideTip();
    if (this.hover()?.id === id) return;
    this.hover.set({ id, x: e.clientX, y: e.clientY, left: e.clientX + TIP_GAP, top: e.clientY + TIP_GAP });
  }

  protected onDouble(e: MouseEvent): void {
    if (!(e.target as HTMLElement).closest('.zoom, .asc')) this.fit();
  }

  protected fit(): void {
    this.hideTip();
    this.view.set(null);
  }

  // The view now (also between a change and the next paint).
  private current(f: TreeFrame): TreeView {
    return this.view() ?? { scale: f.scale, cx: f.cx, cy: f.cy };
  }

  // Zooms around a point of the box (the mouse), or its centre for the buttons.
  protected zoomBy(factor: number, at?: { x: number; y: number }): void {
    const f = this.frame;
    const box = this.box()?.nativeElement;
    if (!f || !box) return;
    const cur = this.current(f);
    const scale = Math.min(f.maxScale, Math.max(f.minScale, cur.scale * factor));
    if (scale === cur.scale) return;
    this.hideTip();
    const w = box.clientWidth;
    const h = box.clientHeight;
    const mx = (at?.x ?? w / 2) - w / 2;
    const my = (at?.y ?? h / 2) - h / 2;
    // The tree point under the mouse stays under it.
    const px = cur.cx + mx / (f.base * cur.scale);
    const py = cur.cy + my / (f.base * cur.scale);
    const unit = f.base * scale;
    this.view.set({ scale, cx: px - mx / unit, cy: py - my / unit });
  }

  protected onWheel(e: WheelEvent): void {
    e.preventDefault();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    this.zoomBy(e.deltaY < 0 ? this.ZOOM_STEP : 1 / this.ZOOM_STEP, { x: e.clientX - r.left, y: e.clientY - r.top });
  }

  protected onDown(e: PointerEvent): void {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.zoom, .asc')) return;
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  protected onMove(e: PointerEvent): void {
    const d = this.drag;
    const f = this.frame;
    if (!d) return this.hoverAt(e);
    if (d.id !== e.pointerId || !f) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!this.dragging() && Math.hypot(dx, dy) < 3) return;
    this.dragging.set(true);
    this.hideTip();
    this.drag = { ...d, x: e.clientX, y: e.clientY };
    const cur = this.current(f);
    const unit = f.base * cur.scale;
    this.view.set({ scale: cur.scale, cx: cur.cx - dx / unit, cy: cur.cy - dy / unit });
  }

  protected onUp(e: PointerEvent): void {
    if (this.drag?.id !== e.pointerId) return;
    this.drag = null;
    this.dragging.set(false);
  }

  private async load(version: string): Promise<void> {
    this.state.set({ kind: 'loading' });
    const key = version || 'latest';
    let job = FollowTreeComponent.cache.get(key);
    if (!job) {
      // The browser test has no Path of Building: the sample build uses the sample tree.
      job =
        !bridge.isElectron && version === DEMO_VERSION
          ? Promise.resolve(demoTree())
          : this.pob.pob2Tree(version || undefined).then((r) => (r.ok ? r.data : null), () => null);
      FollowTreeComponent.cache.set(key, job);
    }
    const tree = await job;
    if (!tree) FollowTreeComponent.cache.delete(key);
    if (this.tree().version !== version) return;
    this.state.set(tree ? { kind: 'ready', tree } : { kind: 'none' });
  }
}
