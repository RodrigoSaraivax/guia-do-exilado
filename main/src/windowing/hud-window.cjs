'use strict';
const { screen, BrowserWindow, ipcMain } = require('electron');
const { isKeyDown } = require('../app/win32.cjs');
const shared = require('../app/shared.cjs');
const { DRAG_MS, PRELOAD } = require('../app/constants.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { hudSize, savedHudWidth, applyZoom } = require('./zoom.cjs');
const layoutWindow = require('./layout-window.cjs');
const overlays = require('./overlays.cjs');
const { overlayFocusable } = require('./overlay-show.cjs');

function defaultHudPosition() {
  const { bounds } = screen.getPrimaryDisplay();
  return {
    x: Math.round(bounds.x + (bounds.width - hudSize().width) / 2),
    y: Math.round(bounds.y + bounds.height - hudSize().height),
  };
}

function clampHudX(x, width, near) {
  const area = screen.getDisplayMatching(near).workArea;
  return Math.max(area.x, Math.min(x, area.x + area.width - width));
}

function saveHudPosition() {
  if (!shared.hudWin) return;
  const [x, y] = shared.hudWin.getPosition();
  shared.config.hud = { ...(shared.config.hud || {}), pos: { x, y }, posH: hudSize().height, posW: hudSize().width, posV: 3 };
  shared.configStore.write(shared.config);
}

function createHudWindow() {
  let pos = shared.config?.hud?.posV === 3 && shared.config?.hud?.pos ? shared.config.hud.pos : defaultHudPosition();
  if (shared.config?.hud?.posV === 3 && shared.config?.hud?.pos) {
    const savedH = shared.config.hud.posH || 134;
    if (savedH !== hudSize().height) pos = { x: pos.x, y: pos.y - (hudSize().height - savedH) };
    // Keeps the center when the width changed (new bar width).
    const savedW = savedHudWidth(shared.config.hud);
    if (savedW !== hudSize().width) pos = { x: pos.x + Math.round((savedW - hudSize().width) / 2), y: pos.y };
    pos = { x: clampHudX(pos.x, hudSize().width, { ...pos, ...hudSize() }), y: pos.y };
  }
  shared.hudWin = new BrowserWindow({
    ...hudSize(),
    x: pos.x,
    y: pos.y,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    focusable: overlayFocusable(), // Windows: clicking the HUD does not take focus from the game
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    fullscreenable: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Not throttled: OBS shows the HUD even while hidden. Turned on again right before each show (overlay-show.cjs), or clicks stop working.
      backgroundThrottling: false,
    },
  });
  shared.hudWin.setAlwaysOnTop(true, 'screen-saver');
  shared.hudWin.setVisibleOnAllWorkspaces(true);
  applyHudLock();
  shared.hudWin.loadURL(overlays.overlayUrl('hud'));
  shared.hudWin.webContents.on('did-finish-load', () => applyZoom(shared.hudWin));
  shared.hudWin.on('closed', () => (shared.hudWin = null));
  shared.hudWin.on('resize', () => {
    const b = shared.hudWin.getBounds();
    if (b.width !== hudSize().width || b.height !== hudSize().height) shared.hudWin.setBounds({ x: b.x, y: b.y, ...hudSize() });
  });
  shared.lastEnvKey = '';
}

function applyHudLock() {
  if (!shared.hudWin) return;
  // Clicks pass through; the mouse is released only over buttons (startHudHitTest).
  // No "forward": forwarding mouse movement through the transparent window made the game stutter.
  shared.hudWin.setIgnoreMouseEvents(true);
  hudHit = false;
  startHudHitTest();
}

let hudRects = [];
let hudHit = false;
let hudHitTimer = null;

function startHudHitTest() {
  if (hudHitTimer) return;
  hudHitTimer = true;
  const loop = () => {
    // 50 ms far away, 10 ms within 200 px: with 100/25 ms a quick flick and click (under ~100 ms) went through to the game.
    const next = hudHitNear ? 10 : 50;
    setTimeout(loop, next);
    hudHitNear = false;
    hudHitTick();
  };
  loop();
}

let hudHitNear = false;

function hudHitTick() {
  if (!shared.hudWin || shared.hudWin.isDestroyed() || shared.dragTimer || !shared.hudWin.isVisible()) return;
  const p = screen.getCursorScreenPoint();
  const b = shared.hudWin.getBounds();
  const NEAR = 200;
  if (p.x >= b.x - NEAR && p.x <= b.x + b.width + NEAR && p.y >= b.y - NEAR && p.y <= b.y + b.height + NEAR) hudHitNear = true;
  if (p.x < b.x - 20 || p.x > b.x + b.width + 20 || p.y < b.y - 20 || p.y > b.y + b.height + 20) {
    if (hudHit && !isKeyDown(0x01)) {
      hudHit = false;
      shared.hudWin.setIgnoreMouseEvents(true);
    }
    return;
  }
  // The zoom the page really has (button rectangles are in its CSS px).
  const z = shared.hudWin.webContents.getZoomFactor();
  // Released a bit before reaching the button, so the first click is not lost.
  const m = 16;
  const inside = hudRects.some((r) => p.x >= b.x + r.x * z - m && p.x <= b.x + (r.x + r.w) * z + m && p.y >= b.y + r.y * z - m && p.y <= b.y + (r.y + r.h) * z + m);
  // While the button is held it is not released (a click dragged slightly outside still completes).
  if (!inside && hudHit && isKeyDown(0x01)) return;
  if (inside !== hudHit) {
    hudHit = inside;
    shared.hudWin.setIgnoreMouseEvents(!inside);
    if (inside) dlog('hud-mouse', { liberado: true });
  }
}

function registerHudIpc() {
  ipcMain.on('hud:state', (_e, snapshot) => {
    overlays.send(shared.hudWin, 'hud:state', snapshot);
  });
  ipcMain.on('hud:ready', () => {
    overlays.send(shared.mainWin, 'hud:request-state', null);
  });
  ipcMain.on('hud:command', (_e, cmd) => {
    dlog('hud-clique', { tipo: String(cmd?.type || '') });
    // "View route" opens the area layouts over the game, same as the Alt+L key.
    if (cmd?.type === 'openRoute') return layoutWindow.toggleLayouts();
    overlays.send(shared.mainWin, 'hud:command', cmd);
  });
  ipcMain.on('hud:rects', (_e, rects) => {
    hudRects = (Array.isArray(rects) ? rects : [])
      .slice(0, 20)
      .map((r) => ({ x: Number(r?.x) || 0, y: Number(r?.y) || 0, w: Number(r?.w) || 0, h: Number(r?.h) || 0 }));
  });
  ipcMain.on('hud:reset-position', () => {
    if (!shared.hudWin) return;
    const p = defaultHudPosition();
    shared.hudWin.setBounds({ ...p, ...hudSize() });
    saveHudPosition();
  });
  function endHudDrag() {
    if (!shared.dragTimer) return;
    clearInterval(shared.dragTimer);
    shared.dragTimer = null;
    saveHudPosition();
  }
  ipcMain.on('hud:drag-start', () => {
    if (!shared.hudWin) return;
    endHudDrag(); // a stuck drag (button released outside the window) never locks the HUD
    const cur = screen.getCursorScreenPoint();
    const [wx, wy] = shared.hudWin.getPosition();
    const off = { x: cur.x - wx, y: cur.y - wy };
    shared.hudWin.setIgnoreMouseEvents(false);
    hudHit = true;
    let lx = null;
    let ly = null;
    const t0 = Date.now();
    shared.dragTimer = setInterval(() => {
      if (!shared.hudWin) return endHudDrag();
      // The pointerup event may get lost.
      if (Date.now() - t0 > 250 && !isKeyDown(0x01)) return endHudDrag();
      const p = screen.getCursorScreenPoint();
      const x = p.x - off.x;
      const y = p.y - off.y;
      if (x === lx && y === ly) return; // idle: nothing to move
      lx = x;
      ly = y;
      // setBounds with a fixed size: setPosition on scaled monitors (125%, 150%) makes the window grow.
      shared.hudWin.setBounds({ x, y, ...hudSize() });
    }, DRAG_MS);
  });
  ipcMain.on('hud:drag-end', () => endHudDrag());
}

Object.assign(exports, { createHudWindow, saveHudPosition, applyHudLock, registerHudIpc, clampHudX });
