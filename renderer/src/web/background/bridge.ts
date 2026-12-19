// Access to window.exilado, with a fallback for running in a plain browser. Types: ipc/types.ts.
import type { ExiladoBridge, PatrimonyProgress } from '../../../../ipc/types';
import type { AppConfig } from './models';
import type { FollowBuild } from '../../../../ipc/models';
import { demoFollowBuild } from '../builds/follow/follow-demo';
import { demoLiveCard, demoLiveState } from '../live-search/live-demo';
import { demoCastlesCard, demoCastlesState } from '../castles/castles-demo';
import { demoAuthorFilters } from '../lootfilter/lootfilter-author-demo';
import { demoMe, demoRequests, demoServices } from '../services/services-demo';
import { demoPatrimonyProgress, demoPatrimonyState } from '../patrimony/patrimony-demo';

export type * from '../../../../ipc/types';

function browserFallback(): ExiladoBridge {
  const noop = () => () => {};
  const read = <T>(k: string): T | null => {
    try {
      return JSON.parse(localStorage.getItem(k) || 'null') as T;
    } catch {
      return null;
    }
  };
  const write = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v));
  // HUD preview in the browser: the main tab sends its snapshot to a #/hud tab of the same site (dev only).
  const hudChan = typeof BroadcastChannel === 'function' ? new BroadcastChannel('gde-hud') : null;
  const hudOn = (type: string, cb: (data: never) => void) => {
    const fn = (e: MessageEvent) => e.data?.type === type && cb(e.data.data as never);
    hudChan?.addEventListener('message', fn);
    return () => hudChan?.removeEventListener('message', fn);
  };
  const hudPost = (type: string, data: unknown = null) => hudChan?.postMessage({ type, data });
  const appOnly = () =>
    (read<AppConfig>('gde-config')?.ui?.lang ?? navigator.language).startsWith('en')
      ? 'Only available in the app.'
      : 'Disponível só no aplicativo.';
  return {
    isElectron: false,
    config: {
      get: async () => read('gde-config'),
      set: async (c) => (write('gde-config', c), true),
      onChanged: noop,
    },
    state: {
      get: async () => read('gde-state'),
      set: async (s) => (write('gde-state', s), true),
    },
    log: {
      onEvent: noop,
      status: async () => ({ file: null }),
      restart: async () => ({ file: null }),
      candidates: async () => [],
      pick: async () => null,
    },
    env: { onUpdate: noop, keyCapture: () => undefined },
    clipboard: { write: async (t) => (await navigator.clipboard?.writeText(t), true) },
    files: {
      saveExport: async (name) => name,
      openExports: async () => '',
      openItemLog: async () => false,
      openExternal: async (url) => (window.open(url, '_blank'), true),
    },
    channel: { get: async () => null, refresh: async () => null, onStatus: noop },
    obs: {
      status: async () => ({ running: false, port: 0, error: '' }),
      onAppView: noop,
      onAppSnapshot: noop,
      appEvent: () => {},
    },
    update: {
      get: async () => null,
      check: async () => ({ state: 'none', current: '0.0.0', kind: 'dev' }),
      install: async () => {},
      onStatus: noop,
    },
    macros: { onShow: noop, run: () => {}, close: () => {}, size: () => {} },
    // Browser test only: #/layouts?area=g1_5 shows that area (in the app the area comes from Client.txt).
    layouts: {
      onShow: (cb) => {
        const m = /[?&]area=([^&]+)/.exec(location.hash);
        if (m) setTimeout(() => cb({ areaId: decodeURIComponent(m[1]), seed: 'browser' }), 0);
        return () => {};
      },
      onArea: noop,
      size: () => {},
      close: () => {},
      dragStart: () => {},
      dragEnd: () => {},
      pin: () => {},
      resetPosition: () => {},
    },
    regex: { onShow: noop, onKey: noop, pick: () => {}, close: () => {}, size: () => {} },
    item: {
      onShow: noop,
      size: () => {},
      hide: () => {},
      interactive: () => {},
      craftOfExile: () => {},
      openInSimulator: () => {},
      onOpenInSimulator: noop,
    },
    compare: { onState: noop, size: () => {}, close: () => {}, pin: () => {}, dragStart: () => {}, dragEnd: () => {}, openFromItem: () => {}, translated: () => {} },
    pob: {
      status: async () => ({ state: 'idle', running: false, pid: null, pobPath: '', buildPath: '', lastError: '' }),
      onStatus: noop,
      discover: async () => ({ ok: false, error: appOnly() }),
      validate: async () => ({ ok: false, error: appOnly() }),
      pickFolder: async () => null,
      pickXml: async () => null,
      importCode: async () => ({ ok: false, error: appOnly() }),
      loadBuild: async () => ({ ok: false, error: appOnly() }),
      listPresets: async () => ({ ok: false, error: appOnly() }),
      setPreset: async () => ({ ok: false, error: appOnly() }),
      evaluate: async () => ({ ok: false, error: appOnly() }),
      deleteXml: async () => false,
      buildData: async () => ({ ok: false, error: appOnly(), code: 'APP_ONLY' }),
    },
    pob2: {
      tree: async () => ({ ok: false, error: appOnly(), code: 'APP_ONLY' }),
      anoints: async () => ({ ok: false, error: appOnly(), code: 'APP_ONLY' }),
      gems: async () => ({ ok: false, error: appOnly(), code: 'APP_ONLY' }),
    },

    // --- slot: anoints ---
    anoints: {
      searchInGame: async () => ({ ok: false, reason: 'app-only' as const }),
    },

    // --- slot: gems ---
    // Browser test: #/gems?demo=1 or #/gems?demo=1&mode=uncut&type=spirit.
    gems: {
      onShow: (cb) => {
        const q = new URLSearchParams(location.hash.split('?')[1] || '');
        if (q.get('demo') !== '1') return () => {};
        const type = (['skill', 'support', 'spirit'] as const).find((t) => t === q.get('type')) ?? 'skill';
        const payload =
          q.get('mode') === 'uncut'
            ? { mode: 'uncut' as const, uncut: { type, level: 18, lang: 'en' as const }, token: 1 }
            : { mode: 'gem' as const, gem: { name: q.get('gem') || 'Rapid Attacks II', support: true, level: 5, lang: 'en' as const }, token: 1 };
        setTimeout(() => cb(payload), 0);
        return () => {};
      },
      onKey: noop,
      size: () => {},
      pick: (search) => void navigator.clipboard?.writeText(search).catch(() => undefined),
      close: () => {},
      dragStart: () => {},
      dragEnd: () => {},
      pin: () => {},
      resetPosition: () => {},
    },

    // --- slot: tree ---
    // Browser test: #/tree?demo=1.
    tree: {
      onShow: (cb) => {
        const fire = () => cb({ zoom: 1, gameHeight: window.innerHeight });
        const t = setTimeout(fire, 0);
        window.addEventListener('resize', fire);
        return () => (clearTimeout(t), window.removeEventListener('resize', fire));
      },
      onKey: (cb) => {
        const keys: Record<string, import('../../../../ipc/types').TreeKey> = { q: 'prev', e: 'next', '=': 'zoomIn', '+': 'zoomIn', '-': 'zoomOut', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
        const fn = (ev: KeyboardEvent) => {
          const k = keys[ev.key.length === 1 ? ev.key.toLowerCase() : ev.key];
          if (k) cb(ev.shiftKey && /^(up|down|left|right)$/.test(k) ? (`${k}Fast` as import('../../../../ipc/types').TreeKey) : k);
        };
        window.addEventListener('keydown', fn);
        return () => window.removeEventListener('keydown', fn);
      },
      onPan: () => () => {},
      setRects: () => {},
      saveView: () => {},
      close: () => {},
      resetPosition: () => {},
    },

    // --- slot: stash ---
    // Browser test: #/stash-prices?demo=1 draws sample prices over a 1920x1080 frame.
    stash: {
      onShow: (cb) => {
        if (/[?&]demo=1/.test(location.hash)) setTimeout(() => cb({ clientW: 1920, clientH: 1080, game: false }), 0);
        return () => {};
      },
      rects: () => {},
      setTab: () => {},
    },

    // --- slot: runes ---
    // Browser test: #/runes?demo=1 uses sample prices.
    runes: {
      onShow: (cb) => {
        setTimeout(() => cb(null), 0);
        return () => {};
      },
      size: () => {},
      close: () => {},
      dragStart: () => {},
      dragEnd: () => {},
      pin: () => {},
      resetPosition: () => {},
      focus: async () => true,
      blur: () => {},
    },

    // --- slot: character ---
    character: {
      import: async (input) => (input.trim() ? { ok: false, code: 'fetch' } : { ok: false, code: 'empty' }),
    },

    // --- slot: follow ---
    // Browser test: #/follow?demo=1 and #/notice?demo=1 use sample data (follow-demo.ts).
    // Minha build follows the sample build until "Stop following"; any import brings it back, one starting with "error" fails.
    follow: ((): ExiladoBridge['follow'] => {
      const OFF = 'gde-follow-demo-off';
      const en = () => (read<AppConfig>('gde-config')?.ui?.lang ?? navigator.language).startsWith('en');
      // A real imported build saved in 'gde-follow-demo-build' replaces the sample (checking site imports in the browser).
      const sample = () => read<FollowBuild>('gde-follow-demo-build') ?? demoFollowBuild(en());
      let build: FollowBuild | null = read<boolean>(OFF) ? null : sample();
      const IMPORT_DELAY_MS = 700;
      return {
        import: async (input) => {
          await new Promise((r) => setTimeout(r, IMPORT_DELAY_MS));
          if (/^erro/i.test(input.trim())) return { ok: false as const, code: 'not-found' as const, error: 'browser' };
          localStorage.removeItem(OFF);
          build = sample();
          return { ok: true as const, data: build };
        },
        active: async () => ({ ok: true as const, data: build }),
        refresh: async () => {
          await new Promise((r) => setTimeout(r, IMPORT_DELAY_MS));
          if (!build) return { ok: false as const, code: 'not-found' as const, error: 'browser' };
          return { ok: true as const, data: { build, changed: false } };
        },
        setStageLevel: async (stageId, level) => {
          if (!build) return { ok: false as const, code: 'unsupported' as const, error: 'browser' };
          build = { ...build, stages: build.stages.map((st) => (st.id === stageId ? { ...st, userLevel: level } : st)) };
          return { ok: true as const, data: build };
        },
        setStageSkip: async (stageId, skipped) => {
          if (!build) return { ok: false as const, code: 'unsupported' as const, error: 'browser' };
          build = { ...build, stages: build.stages.map((st) => (st.id === stageId ? { ...st, skipped } : st)) };
          return { ok: true as const, data: build };
        },
        fromProfile: async () => ({ ok: false as const, code: 'unsupported' as const, error: 'browser' }),
        stop: async () => {
          build = null;
          write(OFF, true);
        },
        onChanged: () => () => {},
        publish: () => {},
        notify: () => {},
        onViewed: () => () => {},
        onState: () => () => {},
        size: () => {},
        close: () => {},
        dragStart: () => {},
        dragEnd: () => {},
        pin: () => {},
        resetPosition: () => {},
        onNotice: () => () => {},
        noticeSize: () => {},
      };
    })(),

    // --- slot: live ---
    // Browser test: #/ferramentas?tab=live&demo=1 and #/live-card?demo=1 (add &panel=1 for the list) use sample data (live-demo.ts).
    live: ((): ExiladoBridge['live'] => {
      const demo = () => /[?&]demo=1/.test(location.hash);
      const empty = { searches: [], found: [], max: 10, maxSaved: 30, runMs: 60 * 60 * 1000, warnMs: 2 * 60 * 1000 };
      const state = async () => ({ ok: true as const, data: demo() ? demoLiveState() : empty });
      const fail = async () => ({ ok: false as const, error: appOnly() });
      return {
        state,
        addLink: fail,
        addQuery: fail,
        renew: state,
        start: fail,
        startAll: fail,
        remove: state,
        clearFound: state,
        travel: fail,
        whisper: fail,
        dismiss: () => {},
        openTab: () => {},
        onState: noop,
        onCard: (cb) => {
          if (demo()) setTimeout(() => cb(demoLiveCard(/[?&]panel=1/.test(location.hash))), 0);
          return () => {};
        },
        size: () => {},
        close: () => {},
        dragStart: () => {},
        dragEnd: () => {},
        pin: () => {},
        tip: () => {},
      };
    })(),

    // --- slot: castles ---
    // Browser test: #/castelos?demo=1 and #/castles-card?demo=1 use sample data (castles-demo.ts).
    castles: ((): ExiladoBridge['castles'] => {
      const demo = () => /[?&]demo=1/.test(location.hash);
      const none = { status: 'no-war' as const, league: '', leagues: [], updatedAt: '', fetchedAt: 0, nextAt: 0, castles: [], events: [], dayStart: null, account: '' };
      const state = async () => (demo() ? demoCastlesState() : none);
      return {
        state,
        refresh: state,
        setLeague: async (league) => ({ ...(await state()), league }),
        watch: () => {},
        onState: noop,
        onCard: (cb) => {
          if (demo()) setTimeout(() => cb(demoCastlesCard()), 0);
          return () => {};
        },
        size: () => {},
        close: () => {},
        dragStart: () => {},
        dragEnd: () => {},
        pin: () => {},
        openTab: () => {},
      };
    })(),

    // --- slot: services ---
    // Browser test: #/servicos?demo=1 uses sample data (services-demo.ts).
    services: ((): ExiladoBridge['services'] => {
      // Sticky for the browser tab, so the top bar links (which drop ?demo=1) keep the sample data.
      const demo = () => {
        if (/[?&]demo=1/.test(location.hash)) sessionStorage.setItem('gde-svc-demo', '1');
        return sessionStorage.getItem('gde-svc-demo') === '1';
      };
      const ok = <T>(data: T) => ({ ok: true as const, data });
      const fail = async () => ({ ok: false as const, code: 'offline' as const, error: appOnly() });
      const out = { loggedIn: false, user: null, links: [], services: [], rep: null, verifyUrl: null };
      const me = async () => ok(demo() ? demoMe() : out);
      const requests = async () => (demo() ? ok(demoRequests()) : fail());
      return {
        list: async (_league, kind) => (demo() ? ok({ services: demoServices(kind), at: Date.now() }) : fail()),
        me,
        login: fail,
        logout: async () => ok(out),
        addLink: fail,
        removeLink: me,
        create: fail,
        remove: me,
        renew: me,
        request: fail,
        requests,
        vouch: requests,
      };
    })(),

    // --- slot: patrimony ---
    // Browser test: #/patrimonio?demo=1 (Update simulates a reading, then locks for 30 min; &reading=1 opens in the middle of one, &lock=1 locked).
    patrimony: ((): ExiladoBridge['patrimony'] => {
      const demo = () => /[?&]demo=1/.test(location.hash);
      const listeners = new Set<(p: PatrimonyProgress) => void>();
      const none = { account: '', league: '', reading: false, progress: null, saved: null, readyAt: 0 };
      const COOLDOWN_MS = 30 * 60 * 1000;
      let off: string[] | null = null;
      let lockAt = 0;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let finish: ((cancelled: boolean) => void) | null = null;
      const state = () => {
        if (!demo()) return none;
        if (!lockAt && /[?&]lock=1/.test(location.hash)) lockAt = Date.now() - 18 * 60 * 1000;
        const readyAt = lockAt && lockAt + COOLDOWN_MS > Date.now() ? lockAt + COOLDOWN_MS : 0;
        const s = demoPatrimonyState(/[?&]reading=1/.test(location.hash) && !off && !lockAt, readyAt, /[?&]first=1/.test(location.hash));
        return s.saved && off ? { ...s, saved: { ...s.saved, off } } : s;
      };
      return {
        state: async () => state(),
        refresh: () =>
          new Promise((resolve) => {
            if (!demo()) return resolve({ ok: false, code: 'offline', error: appOnly(), data: none });
            const left = state().readyAt - Date.now();
            if (left > 0) return resolve({ ok: false, code: 'cooldown', error: 'cooldown', retry: Math.ceil(left / 1000), data: state() });
            let step = 0;
            finish = (cancelled) => {
              if (timer) clearTimeout(timer);
              finish = null;
              if (!cancelled) lockAt = Date.now();
              resolve(cancelled ? { ok: false, code: 'cancelled', error: 'cancelled', data: state() } : { ok: true, data: state() });
            };
            const tick = () => {
              if (step > 12) return finish?.(false);
              listeners.forEach((cb) => cb(demoPatrimonyProgress(step++)));
              timer = setTimeout(tick, 450);
            };
            tick();
          }),
        cancel: () => finish?.(true),
        setTabs: async (list) => {
          off = [...list];
          return state();
        },
        onProgress: (cb) => {
          listeners.add(cb);
          return () => listeners.delete(cb);
        },
      };
    })(),

    lootfilter: {
      status: async () => ({ error: 'no-game-folder' as const }),
      pickFolder: async () => ({ error: 'no-game-folder' as const }),
      select: async () => ({ error: 'no-game-folder' as const }),
      view: async () => ({ error: 'no-game-folder' as const }),
      edit: async () => ({ error: 'no-game-folder' as const }),
      undo: async () => ({ error: 'no-game-folder' as const }),
      resetLook: async () => ({ error: 'no-game-folder' as const }),
      reset: async () => ({ error: 'no-game-folder' as const }),
      apply: async () => ({ error: 'no-game-folder' as const }),
      fetchUpdate: async () => ({ error: 'no-game-folder' as const }),
      sounds: async () => ({ game: false, custom: [] }),
      sound: async () => ({ error: 'no-game-sounds' as const }),
      authorList: async () => demoAuthorFilters(/[?&]demo=1/.test(location.hash)),
      authorCheck: async () => demoAuthorFilters(/[?&]demo=1/.test(location.hash)),
      authorOpen: async () => demoAuthorFilters(/[?&]demo=1/.test(location.hash)),
      onUpdate: noop,
    },
    pobTrader: {
      getMeta: async () => ({ ok: false, error: appOnly() }),
      detectSlot: async () => ({ ok: false, error: appOnly() }),
      listSlotMods: async () => ({ ok: false, error: appOnly() }),
      searchUpgrades: async () => ({ ok: false, error: appOnly() }),
      evaluateUrl: async () => ({ ok: false, error: appOnly() }),
      onProgress: noop,
      openFromItem: () => {},
      onOpenFromItem: noop,
    },
    price: {
      onShow: noop,
      size: () => {},
      ready: () => {},
      close: () => {},
      pin: () => {},
      dragStart: () => {},
      dragEnd: () => {},
      tip: () => {},
      onTip: noop,
      tipSize: () => {},
      focus: () => {},
      blur: () => {},
      leagues: async () => ({ ok: false, error: appOnly() }),
      data: async () => ({ ok: false, error: appOnly() }),
      statsPt: async () => ({ ok: false, error: appOnly() }),
      openCheck: () => {},
      search: async () => ({ ok: false, error: appOnly() }),
      fetch: async () => ({ ok: false, error: appOnly() }),
      exchange: async () => ({ ok: false, error: appOnly() }),
      ninja: async () => ({ ok: false, error: appOnly() }),
      authStatus: async () => ({ ok: true, data: { loggedIn: false, account: '' } }),
      login: async () => ({ ok: false, error: appOnly() }),
      logout: async () => ({ ok: false, error: appOnly() }),
      whisper: () => {},
      travel: async () => ({ ok: false, error: appOnly() }),
      logUnmatched: (list) => console.warn('trade: lines with no site id', list),
    },
    widgets: {
      sendState: () => {},
      onState: noop,
      ready: () => {},
      onRequestState: noop,
      command: () => {},
      onCommand: noop,
      size: () => {},
      dragStart: () => {},
      dragEnd: () => {},
      resetPosition: () => {},
    },
    hud: {
      sendState: (s) => hudPost('state', s),
      onState: (cb) => hudOn('state', cb),
      ready: () => hudPost('ready'),
      onRequestState: (cb) => hudOn('ready', cb),
      command: (c) => hudPost('command', c),
      onCommand: (cb) => hudOn('command', cb),
      setRects: () => {},
      dragStart: () => {},
      dragEnd: () => {},
      resetPosition: () => {},
    },
  };
}

declare global {
  interface Window {
    exilado?: ExiladoBridge;
  }
}

export const bridge: ExiladoBridge = window.exilado ?? browserFallback();
