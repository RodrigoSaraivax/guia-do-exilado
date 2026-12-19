import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { PatrimonyItem, PatrimonyProgress, PatrimonyResult, PatrimonyState } from '../../../../ipc/types';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { IconsService } from '../background/icons.service';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { ACCOUNT_RE, UNPRICED, activeKind, chips, itemTotal, kindGroup, sparkPoints, tabRows } from './patrimony-view';

const MAX_ROWS = 400;
const MINUTE_MS = 60_000;

// Net worth tab: reads the public stash tabs only when the player clicks Update. Browser test: #/patrimonio?demo=1.
@Component({
  selector: 'app-patrimony',
  imports: [TPipe, IconComponent, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './patrimony.component.html',
  styleUrl: './patrimony.component.scss',
})
export class PatrimonyComponent {
  private i18n = inject(I18n);
  private cfg = inject(ConfigService);
  private game = inject(DataService);
  private icons = inject(IconsService);

  protected readonly state = signal<PatrimonyState | null>(null);
  protected readonly progress = signal<PatrimonyProgress | null>(null);
  protected readonly reading = signal(false);
  protected readonly error = signal('');
  protected readonly query = signal('');
  protected readonly showUnpriced = signal(false);
  protected readonly kind = signal('');
  protected readonly UNPRICED = UNPRICED;
  protected readonly accountDraft = signal('');
  protected readonly editAccount = signal(false);
  protected readonly accountBad = signal(false);
  protected readonly saving = signal(false);
  private readonly now = signal(Date.now());
  private clock: ReturnType<typeof setTimeout> | undefined;
  private tabSeq = 0;

  // Minutes until Update unlocks (0 = free); the main process enforces it too.
  protected readonly waitMin = computed(() => {
    const left = (this.state()?.readyAt ?? 0) - this.now();
    return left > 0 ? Math.ceil(left / 60_000) : 0;
  });

  private readonly saved = computed(() => this.state()?.saved ?? null);
  protected readonly account = computed(() => this.state()?.account || '');
  protected readonly league = computed(() => this.saved()?.league || this.state()?.league || '');
  private readonly off = computed(() => this.saved()?.off ?? []);
  protected readonly tabs = computed(() => tabRows(this.saved()?.items ?? [], this.off(), (it) => this.icon(it)));
  protected readonly checked = computed(() => this.tabs().filter((t) => t.on).length);
  protected readonly sums = computed(() => chips(this.saved()?.items ?? [], this.off()));
  protected readonly activeKind = computed(() => activeKind(this.kind(), this.sums()));
  protected readonly exTotal = computed(() => this.sums().total * (this.saved()?.exPerDiv ?? 0));

  protected readonly delta = computed(() => {
    const h = this.saved()?.history ?? [];
    if (h.length < 2) return null;
    const last = h[h.length - 1];
    const prev = h[h.length - 2];
    return { div: last.div - prev.div, at: prev.at };
  });

  protected readonly spark = computed(() => sparkPoints((this.saved()?.history ?? []).map((p) => p.div)));

  protected readonly rows = computed(() => {
    const off = new Set(this.off());
    const q = this.query().trim().toLowerCase();
    const k = this.activeKind();
    const all = (this.saved()?.items ?? []).filter((it) => !off.has(it.tab) && (this.showUnpriced() || k === UNPRICED || it.price != null) && (!k || kindGroup(it) === k) && (!q || this.label(it).toLowerCase().includes(q) || it.tab.toLowerCase().includes(q)));
    return all.sort((a, b) => itemTotal(b) - itemTotal(a) || (a.price == null ? 1 : 0) - (b.price == null ? 1 : 0) || a.name.localeCompare(b.name)).slice(0, MAX_ROWS);
  });

  protected readonly bar = computed(() => {
    const p = this.progress();
    if (!p || !p.steps) return 4;
    return p.stage === 'search' ? Math.round((p.step / p.steps) * 20) : 20 + Math.round(((p.step - 1) / p.steps) * 80);
  });

  constructor() {
    void this.icons.load();
    const stop = bridge.patrimony.onProgress((p) => {
      if (p.stage === 'done') {
        this.reading.set(false);
        this.progress.set(null);
        void this.load();
        return;
      }
      this.progress.set(p);
      this.reading.set(true);
    });
    effect(() => this.scheduleClock(this.state()?.readyAt ?? 0));
    inject(DestroyRef).onDestroy(() => {
      stop();
      clearTimeout(this.clock);
    });
    void this.load();
  }

  // Wakes exactly when the 'in N min' label changes and when the lock ends, so Update unlocks on time.
  private scheduleClock(readyAt: number): void {
    clearTimeout(this.clock);
    const left = readyAt - Date.now();
    if (left <= 0) return;
    this.clock = setTimeout(() => {
      this.now.set(Date.now());
      this.scheduleClock(readyAt);
    }, left % MINUTE_MS || MINUTE_MS);
  }

  private async load(): Promise<void> {
    try {
      const s = await bridge.patrimony.state();
      this.now.set(Date.now());
      this.state.set(s);
      this.reading.set(s.reading);
      if (s.reading) this.progress.set(s.progress);
    } catch {
      this.error.set(this.i18n.t('pat.err.failed'));
    }
  }

  protected async update(): Promise<void> {
    if (this.reading()) {
      bridge.patrimony.cancel();
      return;
    }
    this.error.set('');
    this.reading.set(true);
    try {
      const r = await bridge.patrimony.refresh();
      this.now.set(Date.now());
      this.state.set(r.data);
      if (!r.ok) this.error.set(this.errorText(r));
    } catch {
      this.error.set(this.i18n.t('pat.err.failed'));
    } finally {
      this.reading.set(false);
      this.progress.set(null);
    }
  }

  // Short notice when the last reading stopped early on a site error.
  protected readonly partialText = computed(() => {
    const p = this.saved()?.partial;
    if (!p) return '';
    if (p.code === 'wait') return this.i18n.t('pat.partial.wait', { s: p.retry });
    return this.i18n.t('pat.partial.' + p.code);
  });

  private errorText(r: Extract<PatrimonyResult, { ok: false }>): string {
    if (r.code === 'wait') return this.i18n.t('pat.err.wait', { s: r.retry ?? 0 });
    if (r.code === 'cancelled') return this.i18n.t('pat.err.cancelled');
    if (r.code === 'account') return this.i18n.t('pat.err.account');
    if (r.code === 'busy') return this.i18n.t('pat.err.busy');
    if (r.code === 'cooldown') return this.i18n.t('pat.err.cooldown', { n: Math.max(1, Math.ceil((r.retry ?? 0) / 60)) });
    if (r.code === 'prices') return this.i18n.t('pat.err.prices');
    return r.error;
  }

  protected async toggleTab(name: string): Promise<void> {
    const s = this.state();
    if (!s?.saved) return;
    const off = new Set(s.saved.off);
    if (off.has(name)) off.delete(name);
    else off.add(name);
    const list = [...off];
    // Shown at once, so a quick second click starts from this list and not from the reply still on its way.
    this.state.set({ ...s, saved: { ...s.saved, off: list } });
    const seq = ++this.tabSeq;
    try {
      const next = await bridge.patrimony.setTabs(list);
      if (seq === this.tabSeq) this.state.set(next);
    } catch {
      this.error.set(this.i18n.t('pat.err.failed'));
      if (seq === this.tabSeq) await this.load();
    }
  }

  protected startEdit(): void {
    this.accountDraft.set(this.account());
    this.accountBad.set(false);
    this.editAccount.set(true);
  }

  protected async saveAccount(): Promise<void> {
    const name = this.accountDraft().trim();
    if (!ACCOUNT_RE.test(name)) {
      this.accountBad.set(true);
      return;
    }
    this.accountBad.set(false);
    this.saving.set(true);
    try {
      // The main process must have the new name before Update can be clicked; its state also hides another account's items.
      if (!(await this.cfg.patch('price', { accountName: name }))) throw new Error('save');
      this.editAccount.set(false);
      await this.load();
    } catch {
      this.error.set(this.i18n.t('pat.err.failed'));
    } finally {
      this.saving.set(false);
    }
  }

  protected pickKind(id: string): void {
    this.kind.set(this.activeKind() === id ? '' : id);
  }

  protected label(it: PatrimonyItem): string {
    return this.game.gameName(it.name);
  }

  protected icon(it: PatrimonyItem): string {
    return (!it.unique && this.icons.get(it.name)) || it.icon;
  }

  protected kindLabel(id: string): string {
    return id === 'unique' ? this.i18n.t('pat.kind.unique') : this.i18n.t('eco.kind.' + id);
  }

  protected progressTitle(): string {
    const p = this.progress();
    if (!p || p.stage === 'prices') return this.i18n.t('pat.prog.prices');
    if (p.stage === 'search') return this.i18n.t('pat.prog.search', { cat: this.i18n.t('pat.cat.' + p.cat) });
    return this.i18n.t('pat.prog.fetch');
  }

  protected num(v: number, digits = 1): string {
    return v.toLocaleString(this.i18n.locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  protected int(v: number): string {
    return Math.round(v).toLocaleString(this.i18n.locale());
  }

  // Under 1 Divine the unit price reads better in Exalted.
  protected unit(it: PatrimonyItem): string {
    if (it.price == null) return this.i18n.t('pat.noPrice');
    const ex = this.saved()?.exPerDiv ?? 0;
    if (it.price >= 1 || !ex) return `${this.num(it.price, it.price >= 10 ? 0 : 1)} div`;
    const v = it.price * ex;
    return `${this.num(v, v >= 10 ? 0 : 1)} ex`;
  }

  protected when(at: number): string {
    if (!at) return '';
    const d = new Date(at);
    const today = new Date().toDateString() === d.toDateString();
    const time = d.toLocaleTimeString(this.i18n.locale(), { hour: '2-digit', minute: '2-digit' });
    return today ? this.i18n.t('pat.today', { time }) : `${d.toLocaleDateString(this.i18n.locale(), { day: '2-digit', month: '2-digit' })}, ${time}`;
  }
}
