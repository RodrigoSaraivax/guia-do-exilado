'use strict';
// Nothing is read from the screen and no key is sent: the player compares the drawings with the minimap.
const { BrowserWindow, screen, ipcMain } = require('electron');
const { foregroundInfo } = require('../app/win32.cjs');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { PRELOAD } = require('../app/constants.cjs');
const { applyZoom, kindZoom } = require('./zoom.cjs');
const overlays = require('./overlays.cjs');
const overlayExclusive = require('./overlay-exclusive.cjs');
const overlayDrag = require('./overlay-drag.cjs');
const { overlayFocusable } = require('./overlay-show.cjs');

// Content size in page pixels; the window is this times the zoom.
const layoutState = { visible: false, booting: false, width: 320, height: 130 };
const MIN_SIZE = 60;
const MAX_SIZE = 1800;
const EDGE = 24;

function createLayoutWindow() {
  overlayDrag.unpin('layouts'); // a pin saved by an older version or a previous session does not carry over
  shared.layoutWin = new BrowserWindow({
    width: layoutState.width,
    height: layoutState.height,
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
  shared.layoutWin.setAlwaysOnTop(true, 'screen-saver');
  // Own origin: Chromium zoom is per origin.
  shared.layoutWin.loadURL(overlays.overlayUrl('layouts', 'layouts'));
  shared.layoutWin.webContents.on('did-finish-load', () => applyZoom(shared.layoutWin));
  shared.layoutWin.on('closed', () => {
    shared.layoutWin = null;
    layoutState.visible = false;
  });
}

function windowSize() {
  const z = kindZoom('layouts');
  return { width: Math.round(layoutState.width * z), height: Math.round(layoutState.height * z) };
}

function placeLayoutWindow() {
  const { width, height } = windowSize();
  const saved = overlayDrag.savedPos('layouts');
  if (saved) return shared.layoutWin.setBounds(overlayDrag.clampToScreen(saved.x, saved.y, width, height));
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  shared.layoutWin.setBounds(overlayDrag.clampToScreen(workArea.x + workArea.width - width - EDGE, workArea.y + EDGE * 4, width, height));
}

function currentArea() {
  const a = shared.game?.area;
  return a ? { areaId: a.areaId, seed: a.seed || '' } : null;
}

async function openLayouts() {
  // The HUD button reaches here too, even with the Alt+L key turned off.
  if (shared.config?.layouts?.enabled === false) return dlog('layouts: não abriu', { motivo: 'desligado' });
  if (layoutState.booting) return dlog('layouts: tecla ignorada', { motivo: 'abrindo' });
  if (!foregroundInfo().poeFocused) return dlog('layouts: tecla ignorada', { motivo: 'jogo sem foco' });
  if (!shared.layoutWin || !shared.layoutWin.__ready) {
    layoutState.booting = true;
    let ok = false;
    try {
      if (!shared.layoutWin) createLayoutWindow();
      ok = await overlays.whenOverlayReady(shared.layoutWin, '.zl');
    } finally {
      layoutState.booting = false;
    }
    if (!ok || !shared.layoutWin || !foregroundInfo().poeFocused) return dlog('layouts: janela não abriu', { pronto: ok });
    if (shared.config?.layouts?.enabled === false) return dlog('layouts: janela não abriu', { motivo: 'desligado' });
  }
  overlayExclusive.closeOthers('layouts');
  overlays.send(shared.layoutWin, 'layouts:show', currentArea());
  placeLayoutWindow();
  shared.layoutWin.showInactive();
  layoutState.visible = true;
  dlog('layouts: aberto', { area: currentArea()?.areaId || '-' });
}

function closeLayouts() {
  if (!layoutState.visible) return;
  layoutState.visible = false;
  drag.cancel();
  shared.layoutWin?.hide();
  overlayDrag.unpin('layouts');
}

function toggleLayouts() {
  if (layoutState.visible) return closeLayouts();
  openLayouts().catch((err) => dlog('layouts: erro', { msg: err.message }));
}

function onAreaChanged() {
  if (layoutState.visible) overlays.send(shared.layoutWin, 'layouts:area', currentArea());
}

const drag = overlayDrag.createWindowDrag({ getWin: () => shared.layoutWin, onMoved: (b) => overlayDrag.savePos('layouts', b) });

// Pinned: only × or the key close it.
function isLayoutsPinned() {
  return overlayDrag.isPinnedCfg('layouts');
}

function registerLayoutIpc() {
  ipcMain.on('layouts:close', () => closeLayouts());
  ipcMain.on('layouts:size', (_e, width, height) => {
    layoutState.width = Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(Number(width) || layoutState.width)));
    layoutState.height = Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(Number(height) || layoutState.height)));
    if (!shared.layoutWin || shared.layoutWin.isDestroyed() || drag.isDragging()) return;
    if (layoutState.visible) placeLayoutWindow();
    else {
      const b = shared.layoutWin.getBounds();
      shared.layoutWin.setBounds({ x: b.x, y: b.y, ...windowSize() });
    }
  });
  ipcMain.on('layouts:drag-start', () => drag.start());
  ipcMain.on('layouts:drag-end', () => drag.end());
  ipcMain.on('layouts:pin', (_e, on) => overlayDrag.setPinned('layouts', on));
  ipcMain.on('layouts:reset-position', () => {
    overlayDrag.resetPos('layouts');
    if (layoutState.visible) placeLayoutWindow();
  });
}

function resizeLayoutWindow() {
  if (!shared.layoutWin || shared.layoutWin.isDestroyed()) return;
  applyZoom(shared.layoutWin);
  const b = shared.layoutWin.getBounds();
  shared.layoutWin.setBounds({ x: b.x, y: b.y, ...windowSize() });
}

function isLayoutsOpen() {
  return layoutState.visible;
}

overlayExclusive.registerOverlay('layouts', { isOpen: isLayoutsOpen, close: closeLayouts, isPinned: isLayoutsPinned });

Object.assign(exports, { toggleLayouts, closeLayouts, onAreaChanged, isLayoutsOpen, isLayoutsPinned, resizeLayoutWindow, registerLayoutIpc });
