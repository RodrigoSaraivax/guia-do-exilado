'use strict';
// The followed build card (Alt+B). The main window works out the stage (only it knows the level) and publishes it here;
// nothing is read from the screen, no key is sent and the window never takes focus. Q/E are only read, never taken from the game.
const { BrowserWindow, screen, ipcMain } = require('electron');
const { foregroundInfo, isKeyDown } = require('../app/win32.cjs');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { PRELOAD } = require('../app/constants.cjs');
const { applyZoom, kindZoom } = require('./zoom.cjs');
const { placeOnGame, gameBounds } = require('./game-place.cjs');
const overlays = require('./overlays.cjs');
const overlayExclusive = require('./overlay-exclusive.cjs');
const overlayDrag = require('./overlay-drag.cjs');
const { validCardState } = require('../follow/follow-payloads.cjs');
const { overlayFocusable } = require('./overlay-show.cjs');

// Left side of the game, below the top bar (clear of the flasks, the minimap and the HUD at the bottom).
const PLACE_FX = 0.02;
const PLACE_FY = 0.1;
const MIN_SIZE = 120;
const MAX_SIZE = 1600;
const VK_CONTROL = 0x11;
const VK_ALT = 0x12;
// Content size in page pixels; the window is this times the zoom. viewed = stage on screen (Q/E move it).
const followState = { visible: false, booting: false, width: 420, height: 520, last: null, viewed: -1 };
let stopKeys = null;

function createFollowWindow() {
  overlayDrag.unpin('follow'); // a pin from a previous session does not carry over
  shared.followWin = new BrowserWindow({
    width: followState.width,
    height: followState.height,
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
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  shared.followWin.setAlwaysOnTop(true, 'screen-saver');
  // Own origin: Chromium zoom is per origin.
  shared.followWin.loadURL(overlays.overlayUrl('follow', 'follow'));
  shared.followWin.webContents.on('did-finish-load', () => {
    applyZoom(shared.followWin);
    sendState();
  });
  shared.followWin.on('closed', () => {
    shared.followWin = null;
    if (followState.visible) closeFollow();
  });
}

function stageCount() {
  const stages = followState.last?.build?.stages;
  return Array.isArray(stages) ? stages.length : 0;
}

function levelStage() {
  const n = stageCount();
  const cur = Number(followState.last?.current);
  return n && Number.isInteger(cur) && cur >= 0 && cur < n ? cur : n ? 0 : -1;
}

// The card shows `current`; Q/E only change which stage that is.
function sendState() {
  if (!followState.last) return;
  overlays.send(shared.followWin, 'follow:state', { ...followState.last, current: followState.viewed });
}

function windowSize() {
  const z = kindZoom('follow');
  return { width: Math.round(followState.width * z), height: Math.round(followState.height * z) };
}

function placeFollowWindow() {
  const size = windowSize();
  const saved = overlayDrag.savedPos('follow');
  if (saved) return shared.followWin.setBounds(overlayDrag.clampToScreen(saved.x, saved.y, size.width, size.height));
  placeOnGame(shared.followWin, { fx: PLACE_FX, fy: PLACE_FY, anchor: 'top-left', ...size });
}

const drag = overlayDrag.createWindowDrag({ getWin: () => shared.followWin, onMoved: (b) => overlayDrag.savePos('follow', b) });

function isFollowPinned() {
  return overlayDrag.isPinnedCfg('follow');
}

function cursorOverCard() {
  const win = shared.followWin;
  if (!win || win.isDestroyed()) return false;
  const p = screen.getCursorScreenPoint();
  const b = win.getBounds();
  return p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
}

// Q/E also reach the game, so they switch the stage only with the mouse on the card.
function keysActive() {
  return followState.visible && !!shared.lastFg?.poeFocused && !isKeyDown(VK_CONTROL) && !isKeyDown(VK_ALT) && cursorOverCard();
}

function onStageKey(name) {
  const n = stageCount();
  if (!n) return;
  const next = Math.max(0, Math.min(n - 1, followState.viewed + (name === 'prev' ? -1 : 1)));
  if (next === followState.viewed) return;
  followState.viewed = next;
  sendState();
  // The Minha build tab follows, and its next publish keeps this stage for Alt+T and the next Alt+B.
  overlays.send(shared.mainWin, 'follow:viewed', next);
}

async function openFollow() {
  if (followState.booting) return dlog('build seguida: tecla ignorada', { motivo: 'abrindo' });
  if (!foregroundInfo().poeFocused) return dlog('build seguida: tecla ignorada', { motivo: 'jogo sem foco' });
  overlayExclusive.closeOthers('follow');
  if (!shared.followWin || !shared.followWin.__ready) {
    followState.booting = true;
    let ok = false;
    try {
      if (!shared.followWin) createFollowWindow();
      ok = await overlays.whenOverlayReady(shared.followWin, '.fc');
    } finally {
      followState.booting = false;
    }
    if (!ok || !shared.followWin || !foregroundInfo().poeFocused) return dlog('build seguida: janela não abriu', { pronto: ok });
    if (shared.config?.follow?.enabled === false) return dlog('build seguida: janela não abriu', { motivo: 'desligado' });
  }
  overlayExclusive.closeOthers('follow');
  // Every opening starts on the stage on screen (the one picked in Minha build, else the level's).
  followState.viewed = levelStage();
  sendState();
  placeFollowWindow();
  shared.followWin.showInactive();
  followState.visible = true;
  stopKeys?.();
  stopKeys = overlayExclusive.watchKeyPresses(overlayExclusive.overlayKeys({ prev: 'Q', next: 'E' }), keysActive, onStageKey);
  dlog('build seguida: aberto', { jogo: !!gameBounds(), etapas: stageCount() });
}

function closeFollow() {
  if (!followState.visible) return;
  followState.visible = false;
  stopKeys?.();
  stopKeys = null;
  drag.cancel();
  if (shared.followWin && !shared.followWin.isDestroyed()) shared.followWin.hide();
  overlayDrag.unpin('follow');
}

function toggleFollow() {
  if (followState.visible) return closeFollow();
  openFollow().catch((err) => dlog('build seguida: erro', { msg: err.message }));
}

function isFollowOpen() {
  return followState.visible;
}

function resizeFollowWindow() {
  if (!shared.followWin || shared.followWin.isDestroyed()) return;
  applyZoom(shared.followWin);
  if (followState.visible) placeFollowWindow();
}

// Only the shape is checked here; the card renders text through Angular (never as HTML).
function onPublish(e, state) {
  if (!shared.mainWin || shared.mainWin.isDestroyed() || e.sender !== shared.mainWin.webContents) return;
  if (!validCardState(state)) return dlog('build seguida: estado recusado');
  const prev = followState.last;
  followState.last = state;
  const n = stageCount();
  // A new build or a level that moves to another stage brings the card back to the level's stage.
  const moved = !prev || prev.build?.id !== state.build?.id || prev.current !== state.current;
  if (moved || followState.viewed >= n) followState.viewed = levelStage();
  if (shared.followWin && !shared.followWin.isDestroyed()) sendState();
}

function registerFollowWindowIpc() {
  ipcMain.on('follow:publish', onPublish);
  ipcMain.on('follow:close', () => closeFollow());
  ipcMain.on('follow:drag-start', () => drag.start());
  ipcMain.on('follow:drag-end', () => drag.end());
  ipcMain.on('follow:pin', (_e, on) => overlayDrag.setPinned('follow', on));
  ipcMain.on('follow:reset-position', () => {
    overlayDrag.resetPos('follow');
    if (followState.visible) placeFollowWindow();
  });
  ipcMain.on('follow:size', (_e, width, height) => {
    followState.width = Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(Number(width) || followState.width)));
    followState.height = Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(Number(height) || followState.height)));
    if (!shared.followWin || shared.followWin.isDestroyed() || drag.isDragging()) return;
    if (followState.visible) placeFollowWindow();
    else {
      const b = shared.followWin.getBounds();
      shared.followWin.setBounds({ x: b.x, y: b.y, ...windowSize() });
    }
  });
}

overlayExclusive.registerOverlay('follow', { isOpen: isFollowOpen, close: closeFollow, isPinned: isFollowPinned });

// Stage on screen: picked in Minha build or with Q/E on the card, else the level's (Caps / Alt+T open on it).
function publishedStage() {
  const n = stageCount();
  if (n && followState.viewed >= 0 && followState.viewed < n) return followState.viewed;
  return Number.isInteger(followState.last?.current) ? followState.last.current : -1;
}

Object.assign(exports, { publishedStage, toggleFollow, closeFollow, isFollowOpen, isFollowPinned, resizeFollowWindow, registerFollowWindowIpc });
