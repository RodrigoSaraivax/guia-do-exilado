'use strict';
// Each window records its own page (rrweb) and OBS replays it; any window loading the app's page shows up by itself.
const os = require('node:os');
const { app, BrowserWindow, screen, ipcMain } = require('electron');
const { isKeyDown, windowZOrder } = require('../app/win32.cjs');
const { ObsServer } = require('./obs-server.cjs');
const { obsFocusAllows } = require('./obs-focus.cjs');
const shared = require('../app/shared.cjs');
const { DRAG_MS, RENDERER_DIR, DEV_URL } = require('../app/constants.cjs');
const { dlog } = require('../app/debug-log.cjs');
const overlays = require('../windowing/overlays.cjs');
const widgets = require('../windowing/widgets.cjs');

const TICK_MS = 200;
/** A window that was told to record but sent nothing yet is asked again (its page may not have been listening). */
const ASK_AGAIN_MS = 1000;
/** Windows 11 (build 22000+) rounds the corners of normal windows; OBS draws the app with the same corners. */
const WIN11_CORNER = 8;
const ROUNDED_WINDOWS = process.platform === 'win32' && Number(os.release().split('.')[2]) >= 22000;

function syncObsServer(prev) {
  const c = shared.config?.obs;
  const want = !!(c?.enabled && c?.key);
  // A hand-edited port out of range would make listen() throw and stop the config from reaching the other windows.
  const raw = Number(c?.port);
  const port = Number.isInteger(raw) && raw >= 1024 && raw <= 65535 ? raw : 47631;
  if (!shared.obs) return;
  if (!want) {
    shared.obs.stop();
    stopObsMirror();
    return;
  }
  if (!shared.obs.running || shared.obs.port !== port || prev?.obs?.key !== c.key || shared.obs.error) shared.obs.start(port);
  startObsMirror();
}

let obsTimer = null;

// got: first full frame arrived (OBS keeps the layer hidden until then, no flash of an old screen).
const recs = new Map();
const hooked = new WeakSet();

function stateOf(win) {
  let st = recs.get(win.id);
  if (!st) {
    st = { name: win === shared.mainWin ? 'main' : 'w' + win.id, on: false, got: false, sent: '', z: 1, askedAt: 0, pushAt: 0 };
    recs.set(win.id, st);
  }
  return st;
}

// Never a website (trade login) or the splash.
function isAppPage(win) {
  let u;
  try {
    u = new URL(win.webContents.getURL());
  } catch {
    return false;
  }
  if (u.protocol === 'gde:') return true;
  if (u.protocol === 'file:') {
    const file = decodeURIComponent(u.pathname).replace(/^\//, '').toLowerCase();
    return file.startsWith(RENDERER_DIR.replace(/\\/g, '/').toLowerCase() + '/');
  }
  if (!DEV_URL) return false;
  const dev = new URL(DEV_URL);
  return u.protocol === dev.protocol && u.port === dev.port && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
}

// HUD shows in OBS whenever it is on (focus is checked apart, in focusAllows).
function hudWanted() {
  const h = shared.config?.hud || {};
  if (h.enabled === false) return false;
  return !(h.hideOutsideCampaign !== false && shared.game.hasArea && !shared.game.campaign);
}

function widgetKind(win) {
  for (const [kind, w] of Object.entries(shared.widgetWins)) if (w === win) return kind;
  return '';
}

// Electron reports a transparent window as "#000000", so the color alone cannot tell.
function solidBackground(win) {
  return win === shared.mainWin ? String(win.getBackgroundColor() || '') : '';
}

// HUD, timer and notes show whenever on; other windows only while on screen. Focus is checked apart (focusAllows).
function obsPlace(win) {
  if (!win || win.isDestroyed() || !isAppPage(win)) return null;
  const kind = widgetKind(win);
  if (win === shared.hudWin) {
    if (!hudWanted()) return null;
  } else if (kind) {
    if (!widgets.widgetHasContent(kind)) return null;
  } else if (!win.isVisible() || win.isMinimized()) return null;
  // The main window stops recording while not shown (a page that keeps changing); overlays keep it for a quick return.
  if (win === shared.mainWin && !focusAllows(win)) return null;
  const round = win === shared.mainWin && ROUNDED_WINDOWS && !win.isMaximized() && !win.isFullScreen() ? WIN11_CORNER : 0;
  return { bounds: win.getBounds(), round, bg: solidBackground(win) };
}

// Overlays only with the game in front, the main window only while active: another program in front shows nothing.
function focusAllows(win) {
  const fg = shared.lastFg || {};
  const main = shared.mainWin && !shared.mainWin.isDestroyed() ? shared.mainWin : null;
  const focused = BrowserWindow.getFocusedWindow();
  return obsFocusAllows({
    isMain: win === main,
    detection: !!fg.available,
    gameInFront: !!fg.poeFocused,
    mainFocused: !!main && main.isFocused(),
    overlayFocused: !!focused && focused !== main && !focused.isDestroyed() && isAppPage(focused),
    dragging: !!shared.dragTimer,
  });
}

function sendLayer(st, { bounds: b, round, bg }, z, d) {
  const rect = { x: b.x - d.x, y: b.y - d.y, w: b.width, h: b.height };
  const key = JSON.stringify(rect) + '|' + z + '|' + round + '|' + bg;
  st.z = z;
  if (st.sent === key) return;
  shared.obs.setLayer(st.name, rect, z, { round, bg });
  st.sent = key;
}

// Dragged/resized window: OBS follows at ~60 fps, not every 200 ms.
function obsPushWindow(win) {
  if (!shared.obs?.running || !shared.obs.hasClients || win.isDestroyed()) return;
  const st = recs.get(win.id);
  const place = st?.got && obsPlace(win);
  if (!place || !focusAllows(win)) return;
  const now = Date.now();
  if (now - st.pushAt < DRAG_MS) return;
  st.pushAt = now;
  sendLayer(st, place, st.z, screen.getPrimaryDisplay().bounds);
}

function hook(win) {
  if (hooked.has(win)) return;
  hooked.add(win);
  const push = () => obsPushWindow(win);
  win.on('move', push);
  win.on('resize', push);
  win.on('show', () => obsMirrorTick());
  if (win === shared.mainWin) {
    win.on('focus', () => obsMirrorTick());
    win.on('blur', () => obsMirrorTick());
  }
  // A reloaded page stopped recording: the next check asks it again.
  win.webContents.on('did-finish-load', () => {
    const st = recs.get(win.id);
    if (st) Object.assign(st, { on: false, got: false });
  });
}

// Real mouse position (not the recorded one), only while the app is open.
let obsCursorTimer = null;

let obsCursorLast = '';

function obsCursorTick() {
  const main = shared.mainWin;
  if (!shared.obs?.running || !shared.obs.hasClients || !main || main.isDestroyed() || !recs.get(main.id)?.on) return;
  const p = screen.getCursorScreenPoint();
  const b = main.getBounds();
  const inside = p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
  const down = inside && isKeyDown(0x01);
  const fx = Math.round(((p.x - b.x) / b.width) * 10000) / 10000;
  const fy = Math.round(((p.y - b.y) / b.height) * 10000) / 10000;
  const key = inside + '|' + fx + '|' + fy + '|' + down;
  if (key === obsCursorLast) return;
  obsCursorLast = key;
  shared.obs.publishCursor({ i: inside, x: fx, y: fy, d: down });
}

function obsCursor(on) {
  if (on && !obsCursorTimer) obsCursorTimer = setInterval(obsCursorTick, DRAG_MS);
  else if (!on && obsCursorTimer) {
    clearInterval(obsCursorTimer);
    obsCursorTimer = null;
    obsCursorLast = '';
  }
}

// Asked this many times with no frame: written once to debug.log (the window is not recording).
const ASKS_LOGGED = 3;

function setRec(win, st, on) {
  const now = Date.now();
  if (st.on === on) {
    if (on && !st.got && now - st.askedAt > ASK_AGAIN_MS) {
      st.askedAt = now;
      st.asks = (st.asks || 0) + 1;
      if (st.asks === ASKS_LOGGED) dlog('obs: janela sem quadro', { w: st.name, url: pageName(win) });
      overlays.send(win, 'obs:app-view', true);
    }
    return;
  }
  Object.assign(st, { on, got: false, askedAt: now, asks: 0, errLogged: false });
  if (win === shared.mainWin) {
    obsCursor(on);
    dlog('obs-app', { ligado: on });
  } else if (on) dlog('obs-janela', { w: st.name, url: pageName(win) });
  overlays.send(win, 'obs:app-view', on);
}

// Only the route (price, live...), never a full address.
function pageName(win) {
  try {
    return new URL(win.webContents.getURL()).hash.replace(/^#\/?/, '').split(/[?/]/)[0].slice(0, 30);
  } catch {
    return '';
  }
}

function startObs() {
  // Local server on 127.0.0.1 only, off by default.
  shared.obs = new ObsServer(() => shared.config, dlog);
  shared.obs.rendererDir = RENDERER_DIR;
  // New OBS client: every recording window sends a full frame of its page (later events are only changes).
  shared.obs.onConnect = () => {
    for (const [id, st] of recs) if (st.on) overlays.send(BrowserWindow.fromId(id), 'obs:app-snapshot', null);
  };
  app.on('browser-window-created', (_e, win) => hook(win));
  syncObsServer(null);
}

function startObsMirror() {
  if (!obsTimer) obsTimer = setInterval(obsMirrorTick, TICK_MS);
}

function stopObsMirror() {
  obsCursor(false);
  for (const [id, st] of recs) if (st.on) overlays.send(BrowserWindow.fromId(id), 'obs:app-view', false);
  recs.clear();
  if (obsTimer) clearInterval(obsTimer);
  obsTimer = null;
}

function layerOrder(wins) {
  const rank = windowZOrder(wins.map((w) => w.getNativeWindowHandle()));
  return wins.map((w, i) => {
    if (rank && rank[i] >= 0) return wins.length - rank[i];
    return w === shared.mainWin ? 1 : 2 + i;
  });
}

function obsMirrorTick() {
  if (!shared.obs?.running) return;
  try {
    const d = screen.getPrimaryDisplay().bounds;
    const connected = shared.obs.hasClients;
    if (connected) shared.obs.setScreen(d.width, d.height);
    const wins = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && isAppPage(w));
    const order = connected ? layerOrder(wins) : [];
    const seen = new Set();
    wins.forEach((win, i) => {
      hook(win);
      seen.add(win.id);
      const st = stateOf(win);
      const place = obsPlace(win);
      setRec(win, st, !!place && connected);
      // Hidden until the first frame of the new recording: otherwise OBS flashes the screen from the last time.
      if (!place || !st.got || !focusAllows(win)) {
        shared.obs.hideLayer(st.name);
        st.sent = '';
        return;
      }
      if (connected) sendLayer(st, place, order[i], d);
    });
    for (const [id, st] of recs) {
      if (seen.has(id)) continue;
      shared.obs.removeLayer(st.name);
      recs.delete(id);
    }
  } catch (err) {
    dlog('obs-mirror', { error: String(err?.message || err).slice(0, 120) });
  }
}

function registerObsIpc() {
  ipcMain.on('obs:app-event', (e, payload) => {
    if (!shared.obs?.running || !payload || typeof payload !== 'object') return;
    const win = BrowserWindow.fromWebContents(e.sender);
    const st = win && recs.get(win.id);
    if (!st?.on) return;
    // Re-asked every second while it fails: written once per recording.
    if (typeof payload.error === 'string') {
      if (!st.errLogged) dlog('obs: gravação falhou', { w: st.name, msg: payload.error.slice(0, 160) });
      st.errLogged = true;
      return;
    }
    shared.obs.publishApp(st.name, String(payload.base || ''), payload.event);
    if (payload.event?.type === 2 && !st.got) {
      st.got = true;
      if (win !== shared.mainWin) dlog('obs: primeiro quadro', { w: st.name });
      obsMirrorTick();
    }
  });
  ipcMain.handle('obs:status', () => ({ running: !!shared.obs?.running, port: shared.obs?.port || 0, error: shared.obs?.error || '' }));
}

Object.assign(exports, { startObs, stopObsMirror, syncObsServer, registerObsIpc });
