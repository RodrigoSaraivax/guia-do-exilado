'use strict';
// Anti-cheat: reads only Client.txt and the foreground window; no memory reads, injection or screen capture.
// Keys and clipboard reads only come from ONE player action with PoE2 focused.
const { app, protocol, globalShortcut } = require('electron');
// Ozone is chosen before this file runs: replace the process so the real argv carries --ozone-platform=x11.
require('./app/linux-ozone.cjs').relaunchWithX11(app);
// First: every IPC channel registered after this only answers the app's own pages.
require('./app/ipc-guard.cjs').install();
const path = require('node:path');
const fs = require('node:fs');
const { JsonStore } = require('./host-files/store.cjs');
const storeProblem = require('./host-files/store-problem.cjs');
const { foregroundInfo, watchForeground } = require('./app/win32.cjs');
const { TradeClient } = require('./trade/trade.cjs');
const { Updater } = require('./app/updater.cjs');
const { ChannelWatcher } = require('./app/channel.cjs');
const shared = require('./app/shared.cjs');
const { dlog, logUrl } = require('./app/debug-log.cjs');
const security = require('./app/security.cjs');
const tradeCheck = require('./trade/trade-check-window.cjs');
const { RENDERER_DIR } = require('./app/constants.cjs');
const appIpc = require('./app/ipc.cjs');
const snapshot = require('./app/snapshot.cjs');
const logSession = require('./host-files/log-session.cjs');
const obsMirror = require('./server/obs-mirror.cjs');
const clipboardWatch = require('./shortcuts/clipboard-watch.cjs');
const gameFocus = require('./shortcuts/game-focus.cjs');
const hotkeys = require('./shortcuts/hotkeys.cjs');
const pobIpc = require('./pob/pob-ipc.cjs');
const lootfilterIpc = require('./lootfilter/lootfilter-ipc.cjs');
const authorWindow = require('./lootfilter/author-window.cjs');
const tradeIpc = require('./trade/trade-ipc.cjs');
const tradeAuth = require('./trade/trade-auth.cjs');
const compareWindow = require('./windowing/compare-window.cjs');
const hudWindow = require('./windowing/hud-window.cjs');
const itemWindow = require('./windowing/item-window.cjs');
const macroMenu = require('./windowing/macro-menu.cjs');
const mainWindow = require('./windowing/main-window.cjs');
const overlays = require('./windowing/overlays.cjs');
const { startLinuxOverlayFocus } = require('./windowing/linux-overlay-focus.cjs');
const priceTipWindow = require('./windowing/price-tip.cjs');
const priceWindow = require('./windowing/price-window.cjs');
const regexMenu = require('./windowing/regex-menu.cjs');
const layoutWindow = require('./windowing/layout-window.cjs');
const splashWindow = require('./windowing/splash-window.cjs');
const trayMenu = require('./windowing/tray.cjs');
const widgets = require('./windowing/widgets.cjs');

// Keep the blank lines between slots.
// --- slot: anoints ---
const anointsIpc = require('./anoints/anoints-ipc.cjs');

// --- slot: gems ---
const gemsWindow = require('./windowing/gems-window.cjs');

// --- slot: tree ---
const treeWindow = require('./windowing/tree-window.cjs');

// --- slot: stash ---
const stashWindow = require('./windowing/stash-window.cjs');

// --- slot: runes ---
const runesWindow = require('./windowing/runes-window.cjs');

// --- slot: follow ---
const followWindow = require('./windowing/follow-window.cjs');
const noticeWindow = require('./windowing/notice-window.cjs');
const followIpc = require('./follow/follow-ipc.cjs');
const characterIpc = require('./character/character-ipc.cjs');
const followPages = require('./follow/page-window.cjs');

// --- slot: live ---
const tradeLiveIpc = require('./trade/trade-live-ipc.cjs');

// --- slot: castles ---
const castlesIpc = require('./castles/castles-ipc.cjs');

// --- slot: services ---
const servicesIpc = require('./services/services-ipc.cjs');

// --- slot: patrimony ---
const patrimonyIpc = require('./patrimony/patrimony-ipc.cjs');

// Test-only switches that loosen the focus and clipboard checks never apply to a release build.
if (app.isPackaged) security.stripTestEnv(process.env);

// Development/tests: separate data folder (does not touch the real settings).
if (process.env.GDE_USER_DATA) app.setPath('userData', process.env.GDE_USER_DATA);

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let updateTimer = null;
let envTimer = null;
let focusTimer = null;

// With the game maxing out the GPU, a large app window competing for it froze both.
try {
  const cfgFile = path.join(app.getPath('userData'), 'config.json');
  if (fs.existsSync(cfgFile) && JSON.parse(fs.readFileSync(cfgFile, 'utf8'))?.window?.disableGpu === true) app.disableHardwareAcceleration();
} catch {
  /* no config yet: keep using the graphics card */
}

// One process fewer (~55 MB).
app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2');

protocol.registerSchemesAsPrivileged([{ scheme: 'gde', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

function registerIpc() {
  appIpc.registerAppIpc();
  logSession.registerLogIpc();
  itemWindow.registerItemIpc();
  compareWindow.registerCompareIpc();
  pobIpc.registerPobIpc();
  lootfilterIpc.registerLootfilterIpc();
  priceWindow.registerPriceIpc();
  priceTipWindow.registerPriceTipIpc();
  tradeIpc.registerTradeIpc();
  macroMenu.registerMacroIpc();
  regexMenu.registerRegexIpc();
  layoutWindow.registerLayoutIpc();
  widgets.registerWidgetIpc();
  hudWindow.registerHudIpc();
  obsMirror.registerObsIpc();
  // --- slot: anoints ---
  anointsIpc.registerAnointsIpc();

  // --- slot: gems ---
  gemsWindow.registerGemsIpc();
  // Omnikey on a gem or an uncut gem: only taken with the feature on and a PoB2 build added (else the item popup opens).
  clipboardWatch.registerItemRoute('gem', gemsWindow.onGemCopied, gemsWindow.routeEnabled);
  clipboardWatch.registerItemRoute('uncutGem', gemsWindow.onUncutCopied, gemsWindow.routeEnabled);

  // --- slot: tree ---
  treeWindow.registerTreeIpc();

  // --- slot: stash ---
  stashWindow.registerStashIpc();

  // --- slot: runes ---
  runesWindow.registerRunesIpc();

  // --- slot: follow ---
  followIpc.registerFollowIpc();
  characterIpc.registerCharacterIpc();
  followWindow.registerFollowWindowIpc();
  noticeWindow.registerNoticeIpc();

  // --- slot: live ---
  tradeLiveIpc.registerTradeLiveIpc();

  // --- slot: castles ---
  castlesIpc.registerCastlesIpc();

  // --- slot: services ---
  servicesIpc.registerServicesIpc();

  // --- slot: patrimony ---
  patrimonyIpc.registerPatrimonyIpc();
}

app.on('second-instance', () => mainWindow.showMain());

// No app window may leave the app's pages or open windows; the trade login window has its own rules.
const navRules = { packaged: app.isPackaged, rendererDir: RENDERER_DIR };
app.on('web-contents-created', (_e, wc) => {
  const guard = (ev, url) => {
    // These load outside sites, have no preload and keep their own navigation rules.
    if (tradeAuth.isLoginContents(wc) || tradeCheck.isCheckContents(wc) || followPages.isPageContents(wc) || authorWindow.isAuthorContents(wc) || servicesIpc.isLoginContents(wc)) return;
    if (security.isAllowedNavigation(url, navRules)) return;
    ev.preventDefault();
    dlog('navegação bloqueada', { url: logUrl(url) });
  };
  wc.on('will-navigate', guard);
  wc.on('will-redirect', guard);
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
});

app.on('before-quit', () => {
  shared.quitting = true;
  void pobIpc.shutdownPobWorker();
});

const loggedTickErrors = new Set();
/** Messages that change on every tick (with a number in them) stop being logged after this many. */
const MAX_TICK_ERRORS = 50;
function safeTick(name, fn) {
  return () => {
    try {
      fn();
    } catch (err) {
      const msg = String(err?.message || err);
      if (loggedTickErrors.has(name + msg) || loggedTickErrors.size >= MAX_TICK_ERRORS) return;
      loggedTickErrors.add(name + msg);
      dlog('erro no timer', { timer: name, msg, at: String(err?.stack || '').split(/\r?\n/)[1]?.trim() || '' });
    }
  };
}

// Last net for errors outside any try: logged (Electron would otherwise show an error dialog over the game).
process.on('uncaughtException', (err) => dlog('erro não tratado', { msg: String(err?.message || err), at: String(err?.stack || '').split(/\r?\n/)[1]?.trim() || '' }));
process.on('unhandledRejection', (err) => dlog('promessa rejeitada sem tratamento', { msg: String(err?.message || err) }));

app.whenReady().then(() => {
  splashWindow.showSplash();
  const dataDir = app.getPath('userData');
  shared.configStore = new JsonStore(dataDir, 'config', storeProblem.report);
  shared.stateStore = new JsonStore(dataDir, 'state', storeProblem.report);
  widgets.loadWidgetPositions(dataDir);
  shared.config = security.sanitizeStoredConfig(shared.configStore.read());
  trayMenu.applyLang();
  storeProblem.ready();
  const ozone = process.argv.find((a) => a.startsWith('--ozone-platform')) || app.commandLine.getSwitchValue('ozone-platform') || '';
  dlog('inicio', { version: app.getVersion(), focus: foregroundInfo().available, plataforma: process.platform, sessao: process.env.XDG_SESSION_TYPE || '', ozone });
  const forcedX11 = ozone === 'x11' || ozone === '--ozone-platform=x11' || process.argv.some((a, i) => a === '--ozone-platform=x11' || (a === '--ozone-platform' && process.argv[i + 1] === 'x11'));
  if (process.platform === 'linux' && (process.env.WAYLAND_DISPLAY || process.env.XDG_SESSION_TYPE === 'wayland') && !forcedX11) {
    dlog('linux: no Wayland os atalhos globais podem não disparar com o jogo em foco. Rode com --ozone-platform=x11');
  }

  logSession.createWatcher();

  registerIpc();
  startLinuxOverlayFocus();
  overlays.registerOverlayProtocol();
  mainWindow.createMainWindow();
  trayMenu.createTray();
  hudWindow.createHudWindow();
  pobIpc.initPobWorker();
  shared.trade = new TradeClient(dlog);
  if (shared.config?.price?.enabled !== false) setTimeout(() => shared.trade.warmUp(shared.config?.price?.league || '', shared.config?.ui?.gameNames === 'pt').catch((err) => dlog('preço: aquecimento falhou', { msg: err.message, url: err.url || '', code: err.code || '', timeout: !!err.timeout })), 4000);
  hotkeys.registerHotkeys();
  // --- slot: castles ---
  castlesIpc.startCastles();

  shared.updater = new Updater((st) => overlays.send(shared.mainWin, 'update:status', st), dlog);
  const autoCheck = () => {
    if (shared.config?.updates?.autoCheck !== false) void shared.updater.check();
  };
  setTimeout(autoCheck, 8000);
  updateTimer = setInterval(autoCheck, 6 * 60 * 60 * 1000);
  shared.channel = new ChannelWatcher((st) => overlays.send(shared.mainWin, 'channel:status', st), dlog, () => true);
  shared.channel.start();
  obsMirror.startObs();
  clipboardWatch.startClipboardWatch();

  // Log reading starts when the UI calls `log:restart` (ready to receive events).
  envTimer = setInterval(safeTick('pollEnv', () => gameFocus.pollEnv()), 1000);
  focusTimer = setInterval(safeTick('syncHotkeys', () => gameFocus.syncHotkeys()), 250);
  // Instant foreground-change notice; the two timers above stay as a fallback.
  dlog('aviso de troca de janela', { ativo: watchForeground(safeTick('foreground', () => gameFocus.syncHotkeys())) });

  if (process.env.GDE_SNAPSHOT_DIR) snapshot.runSnapshot();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (envTimer) clearInterval(envTimer);
  if (focusTimer) clearInterval(focusTimer);
  clipboardWatch.stopClipboardWatch();
  if (updateTimer) clearInterval(updateTimer);
  shared.channel?.stop();
  shared.obs?.stop();
  obsMirror.stopObsMirror();
  tradeLiveIpc.stopTradeLive();
  castlesIpc.stopCastles();
  logSession.stopWatcher();
});

app.on('window-all-closed', () => app.quit());
