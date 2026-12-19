'use strict';
// Live search card over the game: new listings, the 2 min pause warning and (F8) the list of searches.
// Nothing is read from the screen, no key is sent and the window never takes focus; it shows only while PoE2 is in front.
const { BrowserWindow, ipcMain } = require('electron');
const { foregroundInfo } = require('../app/win32.cjs');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { PRELOAD } = require('../app/constants.cjs');
const { applyZoom, kindZoom } = require('./zoom.cjs');
const { placeOnGame } = require('./game-place.cjs');
const overlays = require('./overlays.cjs');
const overlayExclusive = require('./overlay-exclusive.cjs');
const overlayDrag = require('./overlay-drag.cjs');
const { overlayFocusable } = require('./overlay-show.cjs');

const KIND = 'live';
// Right side of the game, below the minimap.
const PLACE_FX = 0.985;
const PLACE_FY = 0.32;
const MIN_SIZE = 120;
const MAX_SIZE = 1400;
// Content size in page pixels; the window is this times the zoom. awayHidden = hidden only because the game lost focus.
const liveState = { visible: false, booting: false, awayHidden: false, width: 380, height: 220, panel: false, payload: null, pendingDing: false };

function createLiveWindow() {
  overlayDrag.unpin(KIND); // a pin from a previous session does not carry over
  shared.liveWin = new BrowserWindow({
    width: liveState.width,
    height: liveState.height,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    focusable: overlayFocusable(),
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    fullscreenable: false,
    backgroundColor: '#00000000',
    // The alert sound plays before the player ever clicks this window.
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true, autoplayPolicy: 'no-user-gesture-required' },
  });
  shared.liveWin.setAlwaysOnTop(true, 'screen-saver');
  // Own origin: Chromium zoom is per origin.
  shared.liveWin.loadURL(overlays.overlayUrl('live-card', 'live'));
  shared.liveWin.webContents.on('did-finish-load', () => {
    applyZoom(shared.liveWin);
    sendState(false);
  });
  shared.liveWin.on('closed', () => {
    shared.liveWin = null;
    liveState.visible = false;
    liveState.awayHidden = false;
  });
}

function sendState(ding) {
  if (!liveState.payload) return;
  overlays.send(shared.liveWin, 'live:card', { ...liveState.payload, panel: liveState.panel, ding: !!ding });
}

function hasContent() {
  const p = liveState.payload;
  return liveState.panel || !!(p && (p.rows.length || p.warnings.length));
}

function windowSize() {
  const z = kindZoom(KIND);
  return { width: Math.round(liveState.width * z), height: Math.round(liveState.height * z) };
}

function placeLiveWindow() {
  const size = windowSize();
  const saved = overlayDrag.savedPos(KIND);
  if (saved) return shared.liveWin.setBounds(overlayDrag.clampToScreen(saved.x, saved.y, size.width, size.height));
  placeOnGame(shared.liveWin, { fx: PLACE_FX, fy: PLACE_FY, anchor: 'top-right', ...size });
}

const drag = overlayDrag.createWindowDrag({ getWin: () => shared.liveWin, onMoved: (b) => overlayDrag.savePos(KIND, b) });

function isLivePinned() {
  return overlayDrag.isPinnedCfg(KIND);
}

function isLiveOpen() {
  return liveState.visible;
}

// auto = a new listing or warning: shown on top of what is open, never closing it. Only with the game in front.
async function openLive({ auto, ding }) {
  // A listing that arrives while the window is still being made keeps its sound for when it shows.
  if (ding && foregroundInfo().poeFocused) liveState.pendingDing = true;
  if (liveState.booting) return;
  if (!foregroundInfo().poeFocused) return void (liveState.awayHidden = hasContent());
  if (!auto) overlayExclusive.closeOthers(KIND);
  if (!shared.liveWin || !shared.liveWin.__ready) {
    liveState.booting = true;
    let ok = false;
    try {
      if (!shared.liveWin) createLiveWindow();
      ok = await overlays.whenOverlayReady(shared.liveWin, '.lc');
    } finally {
      liveState.booting = false;
    }
    if (!ok || !shared.liveWin || shared.liveWin.isDestroyed() || !foregroundInfo().poeFocused) {
      liveState.pendingDing = false;
      return dlog('busca ao vivo: card não abriu', { pronto: ok });
    }
  }
  if (!hasContent()) return;
  sendState(liveState.pendingDing);
  liveState.pendingDing = false;
  if (!liveState.visible) {
    placeLiveWindow();
    shared.liveWin.showInactive();
    liveState.visible = true;
    liveState.shownAt = Date.now();
  }
  liveState.awayHidden = false;
}

function closeLive() {
  liveState.panel = false;
  liveState.awayHidden = false;
  if (!liveState.visible) return;
  liveState.visible = false;
  drag.cancel();
  // Lazy: price-tip.cjs loads the price window, which is not needed to close the card.
  require('./price-tip.cjs').hideLiveTip();
  if (shared.liveWin && !shared.liveWin.isDestroyed()) shared.liveWin.hide();
  overlayDrag.unpin(KIND);
}

// payload: { searches, rows, warnings, sound, volume }. show = a new listing or warning worth putting on screen.
function updateLive(payload, { show = false, ding = false } = {}) {
  liveState.payload = payload;
  if (show) return void openLive({ auto: true, ding }).catch((err) => dlog('busca ao vivo: card falhou', { msg: err.message }));
  if (!liveState.visible) return;
  if (!hasContent()) return closeLive();
  sendState(false);
}

// F8: the list of searches; pressed again (or Esc) closes it.
function toggleLivePanel() {
  if (liveState.visible && liveState.panel) return closeLive();
  liveState.panel = true;
  openLive({ auto: false, ding: false }).catch((err) => dlog('busca ao vivo: lista falhou', { msg: err.message }));
}

// Called on every focus poll: the card hides with the game and comes back with it.
function setLiveGameFocus(focused) {
  if (!focused && liveState.visible) {
    liveState.visible = false;
    liveState.awayHidden = true;
    drag.cancel();
    require('./price-tip.cjs').hideLiveTip();
    if (shared.liveWin && !shared.liveWin.isDestroyed()) shared.liveWin.hide();
  } else if (focused && liveState.awayHidden && hasContent()) {
    openLive({ auto: true, ding: false }).catch((err) => dlog('busca ao vivo: card falhou', { msg: err.message }));
  }
}

function resizeLiveWindow() {
  if (!shared.liveWin || shared.liveWin.isDestroyed()) return;
  applyZoom(shared.liveWin);
  if (liveState.visible) placeLiveWindow();
}

function registerLiveWindowIpc({ onClose }) {
  ipcMain.on('live:card-close', () => {
    closeLive();
    onClose();
  });
  ipcMain.on('live:card-drag-start', () => drag.start());
  ipcMain.on('live:card-drag-end', () => drag.end());
  ipcMain.on('live:card-pin', (_e, on) => overlayDrag.setPinned(KIND, on));
  ipcMain.on('live:card-size', (_e, width, height) => {
    liveState.width = Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(Number(width) || liveState.width)));
    liveState.height = Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(Number(height) || liveState.height)));
    if (!shared.liveWin || shared.liveWin.isDestroyed() || drag.isDragging()) return;
    if (liveState.visible) placeLiveWindow();
    else {
      const b = shared.liveWin.getBounds();
      shared.liveWin.setBounds({ x: b.x, y: b.y, ...windowSize() });
    }
  });
}

overlayExclusive.registerOverlay(KIND, { isOpen: isLiveOpen, close: closeLive, isPinned: isLivePinned });

// When the card last appeared: a click right after it may have been meant for the game.
function liveShownAt() {
  return liveState.shownAt || 0;
}

Object.assign(exports, { liveShownAt, updateLive, toggleLivePanel, closeLive, isLiveOpen, isLivePinned, setLiveGameFocus, resizeLiveWindow, registerLiveWindowIpc });
