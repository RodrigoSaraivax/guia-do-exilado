import { Injectable, computed, inject, signal } from '@angular/core';
import { bridge, type ServiceDraft, type ServiceItem, type ServiceKind, type ServiceRequest, type ServicesMe, type ServicesReply } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { I18n } from '../i18n/i18n';
import type { SelectOption } from '../ui/select.component';
import { DEMO_LEAGUE } from './services-demo';
import { MAX_ACTIVE, type DivRates, type ServicesView } from './services-view';

export interface ServicesNote {
  key: string;
  text: string;
  bad: boolean;
}

type PerKind<T> = Record<ServiceKind, T>;
const NOTE_MS = 4000;
const TICK_MS = 30_000;
const EMPTY_LISTS: PerKind<ServiceItem[] | null> = { service: null, sell: null };

// One per open tab (provided by ServicesComponent): nothing keeps running after the tab closes.
@Injectable()
export class ServicesState {
  private cfg = inject(ConfigService);
  private i18n = inject(I18n);

  readonly view = signal<ServicesView>('services');
  readonly league = signal('');
  readonly leagues = signal<SelectOption[]>([]);
  // null = not loaded yet for this league.
  readonly lists = signal<PerKind<ServiceItem[] | null>>(EMPTY_LISTS);
  readonly errors = signal<PerKind<string>>({ service: '', sell: '' });
  readonly loading = signal<ServiceKind | ''>('');
  readonly rates = signal<DivRates | null>(null);
  readonly me = signal<ServicesMe | null>(null);
  readonly requests = signal<ServiceRequest[] | null>(null);
  readonly requestsError = signal('');
  // '' or the key of the action running (one at a time).
  readonly busy = signal('');
  readonly note = signal<ServicesNote | null>(null);
  readonly now = signal(Date.now());
  readonly creating = signal(false);

  readonly kind = computed<ServiceKind>(() => (this.view() === 'market' ? 'sell' : 'service'));
  // My listings and History show the user's own things, not the league lists.
  readonly ownView = computed(() => this.view() === 'mine' || this.view() === 'history');
  readonly loggedIn = computed(() => this.me()?.loggedIn === true);
  readonly myIds = computed(() => new Set((this.me()?.services ?? []).map((s) => s.id)));
  // Only verified characters may post.
  readonly verifiedLinks = computed(() => (this.me()?.links ?? []).filter((l) => l.verified));
  readonly activeCount = computed<PerKind<number>>(() => {
    const now = this.now();
    const live = (this.me()?.services ?? []).filter((s) => s.expiresAt > now);
    return { service: live.filter((s) => s.kind === 'service').length, sell: live.filter((s) => s.kind === 'sell').length };
  });
  readonly fullKinds = computed<PerKind<boolean>>(() => {
    const n = this.activeCount();
    return { service: n.service >= MAX_ACTIVE.service, sell: n.sell >= MAX_ACTIVE.sell };
  });

  private timer: ReturnType<typeof setInterval> | null = null;
  private noteTimer: ReturnType<typeof setTimeout> | null = null;

  async start(): Promise<void> {
    this.timer = setInterval(() => this.now.set(Date.now()), TICK_MS);
    void this.loadMe();
    const l = await bridge.price.leagues();
    const wanted = this.cfg.config().price.league;
    if (l.ok) {
      this.leagues.set(l.data.list.map((x) => ({ value: x.id, label: x.text })));
      this.league.set(wanted && l.data.list.some((x) => x.id === wanted) ? wanted : l.data.suggested);
    } else {
      this.league.set(wanted || DEMO_LEAGUE);
    }
    void this.loadRates();
    await this.ensure();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.noteTimer) clearTimeout(this.noteTimer);
  }

  setView(view: ServicesView): void {
    this.view.set(view);
    void this.ensure();
  }

  async setLeague(league: string): Promise<void> {
    if (league === this.league()) return;
    this.league.set(league);
    this.lists.set(EMPTY_LISTS);
    this.rates.set(null);
    void this.loadRates();
    await this.ensure();
  }

  async refresh(): Promise<void> {
    const own = this.ownView();
    await Promise.all([own ? null : this.loadList(this.kind(), true), this.loadMe(), this.view() === 'history' && this.loggedIn() ? this.loadRequests() : null]);
  }

  // Loads the list of the open screen once per league.
  private async ensure(): Promise<void> {
    if (this.ownView() || !this.league()) return;
    const kind = this.kind();
    if (!this.lists()[kind] && this.inFlight !== `${this.league()}|${kind}`) await this.loadList(kind, false);
  }

  // League and kind of the load in flight; a load for another league must not block this one.
  private inFlight = '';

  async loadList(kind: ServiceKind, force: boolean): Promise<void> {
    const wanted = this.league();
    if (!wanted) return;
    const key = `${wanted}|${kind}`;
    this.inFlight = key;
    this.loading.set(kind);
    try {
      const r = await bridge.services.list(wanted, kind, force);
      // A slower reply for the previous league must not land under the new one.
      if (wanted !== this.league()) return;
      if (r.ok) {
        this.lists.update((l) => ({ ...l, [kind]: r.data.services }));
        this.errors.update((e) => ({ ...e, [kind]: '' }));
      } else this.errors.update((e) => ({ ...e, [kind]: r.error }));
    } finally {
      if (this.inFlight === key) {
        this.inFlight = '';
        this.loading.set('');
      }
    }
  }

  // Divine value of each currency from the Economy prices, for "lowest price" across currencies.
  private async loadRates(): Promise<void> {
    const league = this.league();
    const r = await bridge.price.ninja(league, 'Currency', false).catch(() => null);
    if (!r?.ok || !r.data || league !== this.league()) return;
    const { lines, rates } = r.data;
    const inverse = (n: number | undefined) => (n && n > 0 ? 1 / n : undefined);
    const mirror = Object.keys(lines).find((k) => /^mirror/i.test(k));
    this.rates.set({
      divine: 1,
      exalted: lines['exalted']?.value || inverse(rates['exalted']),
      chaos: lines['chaos']?.value || inverse(rates['chaos']),
      mirror: mirror ? lines[mirror].value : undefined,
    });
  }

  private async loadMe(): Promise<void> {
    const r = await bridge.services.me();
    if (!r.ok) return;
    this.me.set(r.data);
    // History opened before the sign-in was known.
    if (this.view() === 'history' && this.loggedIn() && !this.requests()) void this.loadRequests();
  }

  async loadRequests(): Promise<void> {
    const r = await bridge.services.requests();
    if (r.ok) {
      this.requests.set(r.data);
      this.requestsError.set('');
    } else this.requestsError.set(r.error);
  }

  flash(key: string, text: string, bad: boolean): void {
    this.note.set({ key, text, bad });
    if (this.noteTimer) clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => this.note.set(null), NOTE_MS);
  }

  // Runs one action at a time; the reply's error shows next to the button that asked for it.
  private async run<T>(key: string, fn: () => Promise<ServicesReply<T>>, done?: (data: T) => void): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(key);
    try {
      const r = await fn();
      if (!r.ok) {
        this.flash(key, r.error, true);
        // The server knows better: refresh the sign-in or the listing counts.
        if (r.code === 'login' || r.code === 'full_service' || r.code === 'full_sell') void this.loadMe();
        return false;
      }
      done?.(r.data);
      return true;
    } finally {
      this.busy.set('');
    }
  }

  // Own listings changed: every list is read again when next shown.
  private changed = (me: ServicesMe) => {
    this.me.set(me);
    this.lists.set(EMPTY_LISTS);
    void this.ensure();
  };

  login(): Promise<boolean> {
    return this.run('login', () => bridge.services.login(), (me) => {
      this.me.set(me);
      void this.loadRequests();
    });
  }

  logout(): Promise<boolean> {
    // Signing out takes the user's ads down, so the lists reload too.
    return this.run('login', () => bridge.services.logout(), (me) => {
      this.changed(me);
      this.requests.set(null);
    });
  }

  addLink(character: string, account: string, league: string): Promise<boolean> {
    return this.run('link', () => bridge.services.addLink(character, account, league), this.changed);
  }

  removeLink(id: number): Promise<boolean> {
    return this.run(`link:${id}`, () => bridge.services.removeLink(id), this.changed);
  }

  async create(draft: ServiceDraft): Promise<boolean> {
    const ok = await this.run('create', () => bridge.services.create(draft), this.changed);
    if (ok) this.flash('mine', this.i18n.t('svc.created'), false);
    return ok;
  }

  remove(id: number): Promise<boolean> {
    return this.run(`mine:${id}`, () => bridge.services.remove(id), this.changed);
  }

  renew(id: number): Promise<boolean> {
    const key = `mine:${id}`;
    return this.run(key, () => bridge.services.renew(id), (me) => {
      this.changed(me);
      this.flash(key, this.i18n.t('svc.renewed'), false);
    });
  }

  request(s: ServiceItem, mode: 'whisper' | 'copy', qty?: number): Promise<boolean> {
    const key = `svc:${s.id}`;
    return this.run(key, () => bridge.services.request(s.id, mode, qty), (r) => {
      this.flash(key, this.i18n.t(r.copied ? 'svc.copied' : 'svc.sent'), false);
    });
  }

  vouch(requestId: number, stars: number, text: string): Promise<boolean> {
    return this.run(`req:${requestId}`, () => bridge.services.vouch(requestId, stars, text), (list) => {
      this.requests.set(list);
      this.flash(`req:${requestId}`, this.i18n.t('svc.vouched'), false);
    });
  }
}
