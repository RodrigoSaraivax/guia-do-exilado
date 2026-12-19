// Loads the real campaign services (GuideEngine, TimerService, LogWatcherService, DataService) outside Angular's build.
// Shared by test-guide-engine.mjs and test-timer-flow.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');
const webDir = path.join(root, 'renderer', 'src', 'web');
const dataDir = path.join(root, 'renderer', 'public', 'data');

// Modules that touch window/Electron or pull half the app are swapped for tokens; the tests provide the instances.
const STUBS = {
  'background/bridge.ts': 'export const bridge = globalThis.__gdeBridge;',
  'background/config.service.ts': 'export class ConfigService {}',
  'i18n/i18n.ts': 'export class I18n {}',
};
const stubFor = (url) => {
  if (!url.startsWith('file:')) return null;
  const rel = path.relative(webDir, fileURLToPath(url)).replace(/\\/g, '/');
  return STUBS[rel] ?? null;
};

registerHooks({
  // The app imports TypeScript files without extension ("./config.service" has a dot, so extname is not enough).
  resolve: (spec, ctx, next) =>
    /^\.\.?\//.test(spec) && !/\.(ts|m?js|json)$/.test(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx),
  // Node only strips types; Angular's decorators need a real transpile.
  load: (url, ctx, next) => {
    if (!url.endsWith('.ts')) return next(url, ctx);
    const stub = stubFor(url);
    if (stub != null) return { format: 'module', source: stub, shortCircuit: true };
    const src = fs.readFileSync(fileURLToPath(url), 'utf8');
    const out = ts.transpileModule(src, {
      fileName: fileURLToPath(url),
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, experimentalDecorators: true, useDefineForClassFields: false, importHelpers: false, verbatimModuleSyntax: false },
    });
    return { format: 'module', source: out.outputText, shortCircuit: true };
  },
});

// Fake clock: Date.now() and new Date() both follow it, so run start times and ticks agree.
const RealDate = Date;
export const clock = { now: RealDate.now() };
class FakeDate extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [clock.now]));
  }
  static now() {
    return clock.now;
  }
}
globalThis.Date = FakeDate;

const memory = new Map();
globalThis.localStorage ??= {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => memory.set(k, String(v)),
  removeItem: (k) => memory.delete(k),
};
globalThis.addEventListener ??= () => undefined;

export const bridgeCalls = { stateSets: [], exports: [], exportFails: false };
globalThis.__gdeBridge = {
  isElectron: true,
  state: { get: async () => null, set: async (s) => (bridgeCalls.stateSets.push(structuredClone(s)), true) },
  files: {
    saveExport: async (name, text) => {
      if (bridgeCalls.exportFails) throw Object.assign(new Error('EBUSY: file open in Excel'), { code: 'EBUSY' });
      bridgeCalls.exports.push({ name, text });
      return 'C:/exports/' + name;
    },
  },
  log: { onEvent: () => () => undefined, restart: async () => ({ file: null }) },
  env: { onUpdate: () => () => undefined },
};

await import('@angular/compiler');
const ng = await import('@angular/core');
const imp = (rel) => import(pathToFileURL(path.join(webDir, rel)).href);
const { ConfigService } = await imp('background/config.service.ts');
const { I18n } = await imp('i18n/i18n.ts');
const { DataService } = await imp('background/data.service.ts');
const { LogWatcherService } = await imp('background/log-watcher.service.ts');
const { PersistedStateService } = await imp('leveling/persisted-state.service.ts');
const { GuideEngine } = await imp('leveling/guide-engine.service.ts');
const timerMod = await imp('leveling/timer.service.ts');
export const { TimerService, formatSeconds, TIMER_ACTS } = timerMod;

export const realAreas = JSON.parse(fs.readFileSync(path.join(dataDir, 'areas.json'), 'utf8')).areas;
export const realGuide = JSON.parse(fs.readFileSync(path.join(dataDir, 'guide.json'), 'utf8'));

export function defaultConfig(over = {}) {
  return {
    ui: { lang: 'pt', gameNames: 'en' },
    log: { file: null, character: '' },
    guide: { style: 'complete', autoAdvance: true, ...(over.guide ?? {}) },
    timer: { enabled: true, autoStart: true, ...(over.timer ?? {}) },
  };
}

// Builds one app "session": real services wired through Angular DI with a fake config, i18n and bridge.
// `intervals` collects what the services schedule, so tests drive ticks by hand.
export function createApp({ config = defaultConfig(), areas = realAreas, guide = realGuide, saved = null } = {}) {
  const cfg = { config: ng.signal(config) };
  const i18n = { t: (k) => k, actLabel: (n) => `Ato ${n}`, locale: () => 'pt-BR' };
  const injector = ng.Injector.create({
    providers: [
      { provide: ConfigService, useValue: cfg },
      { provide: I18n, useValue: i18n },
      { provide: DataService, useFactory: () => new DataService(), deps: [] },
      { provide: LogWatcherService, useFactory: () => new LogWatcherService(), deps: [] },
      { provide: PersistedStateService, useFactory: () => new PersistedStateService(), deps: [] },
      { provide: GuideEngine, useFactory: () => new GuideEngine(), deps: [] },
      { provide: TimerService, useFactory: () => new TimerService(), deps: [] },
    ],
  });
  const data = injector.get(DataService);
  if (areas) data.areas.set(areas);
  if (guide) data.guidePt.set(structuredClone(guide));
  const state = injector.get(PersistedStateService);
  if (saved) state.data = structuredClone(saved);
  const log = injector.get(LogWatcherService);
  const intervals = [];
  const realSetInterval = globalThis.setInterval;
  const withFakeIntervals = (fn) => {
    globalThis.setInterval = (cb, ms) => (intervals.push({ cb, ms }), 0);
    try {
      return fn();
    } finally {
      globalThis.setInterval = realSetInterval;
    }
  };
  return {
    injector,
    cfg,
    data,
    log,
    state,
    intervals,
    engine: () => injector.get(GuideEngine),
    timer: () => injector.get(TimerService),
    withFakeIntervals,
    // Feeds an event exactly as main sends it over IPC.
    emit: (ev) => log.handle(ev),
    area: (areaId, initial = false) => log.handle({ type: 'area', areaId, areaLevel: 1, seed: null, time: null, initial }),
    level: (character, level, initial = false) => log.handle({ type: 'level', character, className: 'Monk', level, time: null, initial }),
    death: (character, initial = false) => log.handle({ type: 'death', character, time: null, initial }),
    login: (initial = false) => log.handle({ type: 'login', time: null, initial }),
    setConfig: (fn) => cfg.config.update((c) => {
      const n = structuredClone(c);
      fn(n);
      return n;
    }),
  };
}
