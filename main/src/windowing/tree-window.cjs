'use strict';
// Nothing is read from the screen; the toolbar keys are only read, never taken from the game (a skill on Q still fires).
// The game's mouse-wheel zoom cannot be followed (no wheel hook).
const { BrowserWindow, screen, ipcMain } = require('electron');
const { foregroundInfo, isKeyDown } = require('../app/win32.cjs');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { PRELOAD } = require('../app/constants.cjs');
const { applyZoom } = require('./zoom.cjs');
const { gameBounds } = require('./game-place.cjs');
const overlays = require('./overlays.cjs');
const overlayExclusive = require('./overlay-exclusive.cjs');
const { PAN_IDLE, panStep } = require('./tree-pan.cjs');
const { overlayFocusable } = require('./overlay-show.cjs');

// away: pinned tree hidden while the game is not in front.
const treeState = { visible: false, away: false, booting: false, rects: [], hit: false, hitTimer: null, saveTimer: null, lastGame: '', boundsAt: 0, stopKeys: null, pan: PAN_IDLE };

const NUMPAD_ZOOM = { zoomInNum: 0x6b, zoomOutNum: 0x6d };
const PAN_ACTIONS = new Set(['up', 'down', 'left', 'right']);

function treeKeys() {
  const hk = shared.config?.hotkeys || {};
  const chosen = overlayExclusive.overlayKeys({
    prev: hk.treePrev ?? 'Q',
    next: hk.treeNext ?? 'E',
    zoomIn: hk.treeZoomIn ?? '=',
    zoomOut: hk.treeZoomOut ?? '-',
    up: hk.treeUp ?? 'Up',
    down: hk.treeDown ?? 'Down',
    left: hk.treeLeft ?? 'Left',
    right: hk.treeRight ?? 'Right',
  });
  // Only when no chosen action already uses them (one key = one action).
  const used = new Set(Object.values(chosen));
  const extra = Object.fromEntries(Object.entries(NUMPAD_ZOOM).filter(([, vk]) => !used.has(vk)));
  return { ...chosen, ...extra };
}
const VK_SHIFT = 0x10;
const VK_CONTROL = 0x11;
const VK_ALT = 0x12;
const VK_LBUTTON = 0x01;
const VK_RBUTTON = 0x02;
const BOUNDS_MS = 500;
const MAX_RECTS = 20;
// Released a bit before reaching the buttons, so the first click counts.
const HIT_MARGIN = 12;
const HIT_NEAR_MS = 10;
const HIT_FAR_MS = 50;
const NEAR = 200;
// About one frame at 60 Hz.
const PAN_MS = 16;
const SAVE_MS = 400;
const SCALE_MIN = 0.3;
const SCALE_MAX = 4;
const OPACITY_MIN = 0.3;
const MAX_OFFSET = 20000;

function createTreeWindow() {
  shared.treeWin = new BrowserWindow({
    width: 800,
    height: 600,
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
  shared.treeWin.setAlwaysOnTop(true, 'screen-saver');
  shared.treeWin.setIgnoreMouseEvents(true);
  // Own origin: Chromium zoom is per origin.
  shared.treeWin.loadURL(overlays.overlayUrl('tree', 'tree'));
  shared.treeWin.webContents.on('did-finish-load', () => applyZoom(shared.treeWin));
  shared.treeWin.on('closed', () => {
    shared.treeWin = null;
    treeState.visible = false;
    treeState.away = false;
    stopTreeKeys();
  });
}

function treeBounds() {
  const game = gameBounds();
  if (game && game.width > 0 && game.height > 0) return game;
  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds;
}

function showPayload() {
  const win = shared.treeWin;
  return { zoom: win.webContents.getZoomFactor(), gameHeight: win.getBounds().height };
}

function treeKeysActive() {
  return treeState.visible && treeState.hit && !!shared.lastFg?.poeFocused && !isKeyDown(VK_CONTROL) && !isKeyDown(VK_ALT);
}

function onTreeKey(name) {
  const base = name === 'zoomInNum' ? 'zoomIn' : name === 'zoomOutNum' ? 'zoomOut' : name;
  const key = PAN_ACTIONS.has(base) && isKeyDown(VK_SHIFT) ? `${base}Fast` : base;
  overlays.send(shared.treeWin, 'tree:key', key);
}

function startTreeKeys() {
  if (treeState.stopKeys) return;
  treeState.stopKeys = overlayExclusive.watchKeyPresses(treeKeys(), treeKeysActive, onTreeKey);
}

function stopTreeKeys() {
  treeState.stopKeys?.();
  treeState.stopKeys = null;
}

function fitToGame(force) {
  const b = treeBounds();
  const key = [b.x, b.y, b.width, b.height].map((n) => Math.round(n)).join(',');
  if (!force && key === treeState.lastGame) return false;
  treeState.lastGame = key;
  shared.treeWin.setBounds(b);
  return true;
}

async function openTree() {
  if (treeState.booting) return dlog('árvore: tecla ignorada', { motivo: 'abrindo' });
  if (!foregroundInfo().poeFocused) return dlog('árvore: tecla ignorada', { motivo: 'jogo sem foco' });
  if (!shared.treeWin || !shared.treeWin.__ready) {
    treeState.booting = true;
    let ok = false;
    try {
      if (!shared.treeWin) createTreeWindow();
      ok = await overlays.whenOverlayReady(shared.treeWin, '.tree-root');
    } finally {
      treeState.booting = false;
    }
    if (!ok || !shared.treeWin || !foregroundInfo().poeFocused) return dlog('árvore: janela não abriu', { pronto: ok });
    if (shared.config?.tree?.enabled === false) return dlog('árvore: janela não abriu', { motivo: 'desligado' });
  }
  overlayExclusive.closeOthers('tree');
  fitToGame(true);
  treeState.boundsAt = Date.now();
  shared.treeWin.setIgnoreMouseEvents(true);
  treeState.hit = false;
  overlays.send(shared.treeWin, 'tree:show', showPayload());
  shared.treeWin.showInactive();
  treeState.visible = true;
  // A press already held when the tree opens never pans.
  treeState.pan = { ...PAN_IDLE, down: isKeyDown(VK_LBUTTON) || isKeyDown(VK_RBUTTON) };
  startTreeKeys();
  startHitTest();
  dlog('árvore: aberta');
}

function closeTree() {
  if (!treeState.visible) return;
  treeState.visible = false;
  treeState.away = false;
  stopTreeKeys();
  stopHitTest();
  endPan();
  shared.treeWin?.hide();
}

function isTreePinned() {
  return shared.config?.tree?.pinned === true;
}

// Pinned: hidden while the game is away (never drawn over another program).
function setTreeGameFocus(focused) {
  if (!treeState.visible) return;
  if (!isTreePinned()) {
    if (!focused) closeTree();
    return;
  }
  const win = shared.treeWin;
  if (!win || win.isDestroyed()) return;
  if (!focused && !treeState.away) {
    treeState.away = true;
    stopHitTest();
    endPan();
    win.hide();
  } else if (focused && treeState.away) {
    treeState.away = false;
    const before = win.getBounds().height;
    fitToGame(true);
    if (win.getBounds().height !== before) overlays.send(win, 'tree:show', showPayload());
    win.setIgnoreMouseEvents(true);
    treeState.pan = { ...PAN_IDLE, down: isKeyDown(VK_LBUTTON) || isKeyDown(VK_RBUTTON) };
    win.showInactive();
    startHitTest();
  }
}

function toggleTree() {
  if (treeState.visible) return closeTree();
  openTree().catch((err) => dlog('árvore: erro', { msg: err.message }));
}

function isTreeOpen() {
  return treeState.visible;
}

function startHitTest() {
  if (treeState.hitTimer) return;
  const loop = () => {
    if (!treeState.visible) return void (treeState.hitTimer = null);
    treeState.hitTimer = setTimeout(loop, hitTick());
  };
  loop();
}

function stopHitTest() {
  if (treeState.hitTimer) clearTimeout(treeState.hitTimer);
  treeState.hitTimer = null;
  treeState.hit = false;
  if (shared.treeWin && !shared.treeWin.isDestroyed()) shared.treeWin.setIgnoreMouseEvents(true);
}

function followGame() {
  const now = Date.now();
  if (now - treeState.boundsAt < BOUNDS_MS) return;
  treeState.boundsAt = now;
  const game = gameBounds();
  if (!game || game.width <= 0 || game.height <= 0) return;
  const before = shared.treeWin.getBounds().height;
  // A new height changes the tree's scale on the page; a move alone needs nothing from it.
  if (fitToGame(false) && shared.treeWin.getBounds().height !== before) overlays.send(shared.treeWin, 'tree:show', showPayload());
}

function followActive() {
  return treeState.visible && shared.config?.tree?.follow !== false && !!shared.lastFg?.poeFocused;
}

// The right-button drag works even with follow off.
function gameHere() {
  return treeState.visible && !!shared.lastFg?.poeFocused;
}

// Left button pans only with follow on; right button always, so the player can align the drawing by hand.
function panTick(win, p, b, left, right, onToolbar) {
  const inGame = p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
  const active = right ? gameHere() : followActive();
  const step = panStep(treeState.pan, { down: left || right, x: p.x, y: p.y, active, canStart: inGame && !onToolbar && !treeState.hit });
  treeState.pan = step.state;
  if (step.dx || step.dy || step.end) overlays.send(win, 'tree:pan', { dx: step.dx, dy: step.dy, end: step.end });
}

function endPan() {
  if (treeState.pan.panning && treeState.pan.moved) overlays.send(shared.treeWin, 'tree:pan', { dx: 0, dy: 0, end: true });
  treeState.pan = PAN_IDLE;
}

function hitTick() {
  const win = shared.treeWin;
  if (!win || win.isDestroyed() || !win.isVisible()) return HIT_FAR_MS;
  followGame();
  const p = screen.getCursorScreenPoint();
  const b = win.getBounds();
  // The zoom the page really has (rectangles are in its CSS px).
  const z = win.webContents.getZoomFactor();
  const box = (r, m) => ({ x1: b.x + r.x * z - m, y1: b.y + r.y * z - m, x2: b.x + (r.x + r.w) * z + m, y2: b.y + (r.y + r.h) * z + m });
  const inBox = (q) => p.x >= q.x1 && p.x <= q.x2 && p.y >= q.y1 && p.y <= q.y2;
  const near = treeState.rects.some((r) => inBox(box(r, NEAR)));
  const inside = treeState.rects.some((r) => inBox(box(r, HIT_MARGIN)));
  const down = isKeyDown(VK_LBUTTON);
  panTick(win, p, b, down, isKeyDown(VK_RBUTTON), inside);
  const idleMs = treeState.pan.panning || gameHere() ? PAN_MS : HIT_FAR_MS;
  // A game drag that crosses the toolbar keeps the mouse with the game until the button is let go.
  if (!treeState.rects.length || treeState.pan.panning) return idleMs;
  // While the button is held the mouse stays released (dragging the tree or the opacity slider leaves the toolbar).
  if (!inside && treeState.hit && down) return HIT_NEAR_MS;
  if (inside !== treeState.hit) {
    treeState.hit = inside;
    win.setIgnoreMouseEvents(!inside);
  }
  return near ? HIT_NEAR_MS : idleMs;
}

function clampNumber(v, min, max, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function cleanView(v, cur) {
  const out = { ...cur };
  if (!v || typeof v !== 'object') return out;
  if (v.pos === null) out.pos = null;
  else if (v.pos && typeof v.pos === 'object') {
    out.pos = { x: Math.round(clampNumber(v.pos.x, -MAX_OFFSET, MAX_OFFSET, 0)), y: Math.round(clampNumber(v.pos.y, -MAX_OFFSET, MAX_OFFSET, 0)) };
  }
  if (v.scale !== undefined) out.scale = clampNumber(v.scale, SCALE_MIN, SCALE_MAX, 1);
  if (v.opacity !== undefined) out.opacity = clampNumber(v.opacity, OPACITY_MIN, 1, 0.8);
  if (v.follow !== undefined) out.follow = v.follow !== false;
  if (v.pinned !== undefined) out.pinned = v.pinned === true;
  return out;
}

// The file and other windows hear it once the player stops (drag, arrows held).
function scheduleSave() {
  if (treeState.saveTimer) clearTimeout(treeState.saveTimer);
  treeState.saveTimer = setTimeout(() => {
    treeState.saveTimer = null;
    shared.configStore.write(shared.config);
    overlays.broadcastConfig();
  }, SAVE_MS);
}

function registerTreeIpc() {
  ipcMain.on('tree:close', () => closeTree());
  ipcMain.on('tree:rects', (_e, rects) => {
    treeState.rects = (Array.isArray(rects) ? rects : [])
      .slice(0, MAX_RECTS)
      .map((r) => ({ x: Number(r?.x) || 0, y: Number(r?.y) || 0, w: Math.max(0, Number(r?.w) || 0), h: Math.max(0, Number(r?.h) || 0) }));
  });
  ipcMain.on('tree:view', (_e, v) => {
    shared.config.tree = cleanView(v, shared.config.tree || { enabled: true });
    scheduleSave();
  });
  ipcMain.on('tree:reset-position', () => {
    shared.config.tree = { ...(shared.config.tree || { enabled: true }), pos: null, scale: 1 };
    if (treeState.saveTimer) clearTimeout(treeState.saveTimer);
    treeState.saveTimer = null;
    shared.configStore.write(shared.config);
    overlays.broadcastConfig();
  });
}

function resizeTreeWindow() {
  if (!shared.treeWin || shared.treeWin.isDestroyed()) return;
  applyZoom(shared.treeWin);
  if (treeState.visible) overlays.send(shared.treeWin, 'tree:show', showPayload());
}

overlayExclusive.registerOverlay('tree', { isOpen: isTreeOpen, close: closeTree, isPinned: isTreePinned });

Object.assign(exports, { toggleTree, closeTree, isTreeOpen, setTreeGameFocus, resizeTreeWindow, registerTreeIpc });
