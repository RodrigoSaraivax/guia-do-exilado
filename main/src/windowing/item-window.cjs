'use strict';
const { BrowserWindow, shell, app, screen, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { tr } = require('../app/lang.cjs');
const shared = require('../app/shared.cjs');
const { PRELOAD } = require('../app/constants.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { itemWidth, applyZoom, itemZoom } = require('./zoom.cjs');
const { looksLikeItem } = require('../app/item-text.cjs');
const overlays = require('./overlays.cjs');
const { overlayFocusable } = require('./overlay-show.cjs');

const itemState = { visible: false, anchor: { x: 0, y: 0 }, shownAt: 0, height: 300 };

function createItemWindow() {
  shared.itemWin = new BrowserWindow({
    width: itemWidth(),
    height: itemState.height,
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
  shared.itemWin.setAlwaysOnTop(true, 'screen-saver');
  // Forwarding installs a system-wide mouse hook on Windows: only while the card is shown (hideItem/doShowItem).
  shared.itemWin.setIgnoreMouseEvents(true);
  shared.itemWin.loadURL(overlays.overlayUrl('item', 'item'));
  shared.itemWin.webContents.on('did-finish-load', () => applyZoom(shared.itemWin));
  shared.itemWin.on('closed', () => (shared.itemWin = null));
}

// Long URLs go through a local redirect page.
function openCraftOfExile(text) {
  const clean = text
    .replace(/\r\n/g, '\n')
    // This warning breaks the import.
    .replace(/-{8}\nYou cannot use this item[^\n]*\n?/g, '')
    .trim();
  const base = 'https://www.craftofexile.com/?game=poe2';
  if (!looksLikeItem(clean) || clean.length > 20000) {
    shell.openExternal(base);
    return;
  }
  const url = base + '&eimport=' + encodeURIComponent(clean);
  // Windows tends to truncate URLs above ~2000 characters when calling the browser.
  if (url.length <= 1900) {
    shell.openExternal(url);
    return;
  }
  try {
    const file = path.join(app.getPath('temp'), `gde-craft-of-exile-${Date.now()}.html`);
    const target = JSON.stringify(url).replace(/</g, '\\u003c');
    fs.writeFileSync(file, `<!doctype html><meta charset="utf-8"><title>Craft of Exile</title><body style="background:#111;color:#ccc;font:16px sans-serif">${tr('Abrindo o Craft of Exile...', 'Opening Craft of Exile...')}<script>location.replace(${target})</script>`);
    void shell.openPath(file);
    setTimeout(() => fs.rm(file, { force: true }, () => {}), 60000);
  } catch {
    shell.openExternal(base);
  }
}

function placeItemWindow() {
  if (!shared.itemWin) return;
  const c = itemState.anchor;
  const { bounds } = screen.getDisplayNearestPoint(c);
  const h = Math.min(itemState.height, bounds.height - 20);
  let x = c.x + 28;
  if (x + itemWidth() > bounds.x + bounds.width) x = c.x - itemWidth() - 28;
  let y = c.y - Math.round(h / 3);
  y = Math.max(bounds.y + 10, Math.min(y, bounds.y + bounds.height - h - 10));
  shared.itemWin.setBounds({ x: Math.round(x), y: Math.round(y), width: itemWidth(), height: h });
}

let itemBooting = false;
let pendingItemText = null;

function showItem(text) {
  if (shared.itemWin && shared.itemWin.__ready) return doShowItem(text);
  // Window not ready yet: only the last text counts (one press = one panel).
  pendingItemText = text;
  if (itemBooting) return;
  itemBooting = true;
  void (async () => {
    try {
      if (!shared.itemWin) createItemWindow();
      if (await overlays.whenOverlayReady(shared.itemWin, 'app-item-info') && pendingItemText !== null) doShowItem(pendingItemText);
    } catch (err) {
      dlog('erro ao abrir o item info', String(err?.message || err));
    } finally {
      itemBooting = false;
      pendingItemText = null;
    }
  })();
}

function doShowItem(text) {
  if (!shared.itemWin) return;
  itemState.anchor = screen.getCursorScreenPoint();
  itemState.shownAt = Date.now();
  itemState.visible = true;
  overlays.send(shared.itemWin, 'item:show', text);
  placeItemWindow();
  shared.itemWin.setIgnoreMouseEvents(true, { forward: true });
  shared.itemWin.showInactive();
}

function hideItem() {
  if (!shared.itemWin || !itemState.visible) return;
  itemState.visible = false;
  shared.itemWin.setIgnoreMouseEvents(true);
  shared.itemWin.hide();
}

function registerItemIpc() {
  ipcMain.on('item:size', (_e, height, isMap) => {
    const map = isMap === true;
    if (map !== !!shared.itemMap) {
      shared.itemMap = map;
      applyZoom(shared.itemWin);
    }
    itemState.height = Math.max(60, Math.min(1600, Math.round((Number(height) || 300) * itemZoom())));
    if (itemState.visible) placeItemWindow();
  });
  ipcMain.on('item:hide', () => hideItem());
  // Only on a player click; the item text goes to the browser.
  ipcMain.on('item:craft', (_e, text) => openCraftOfExile(String(text ?? '')));
  ipcMain.on('item:simulator', (_e, text) => openInSimulator(String(text ?? '')));
  ipcMain.on('item:interactive', (_e, on) => {
    if (shared.itemWin && itemState.visible) shared.itemWin.setIgnoreMouseEvents(!on, { forward: true });
  });
}

// Opens the app's craft simulator with the copied item; required here to avoid a load-order cycle.
function openInSimulator(text) {
  const mainWindow = require('./main-window.cjs');
  const { foregroundInfo } = require('../app/win32.cjs');
  hideItem();
  if (!shared.mainWin || shared.mainWin.isDestroyed()) mainWindow.createMainWindow();
  const win = shared.mainWin;
  if (!win || win.isDestroyed()) return;
  if (foregroundInfo().poeFocused) mainWindow.showMainOverGame();
  else mainWindow.showMain();
  const payload = { raw: text.slice(0, 20000), at: Date.now() };
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', () => overlays.send(win, 'item:simulator', payload));
  else overlays.send(win, 'item:simulator', payload);
}

function isItemVisible() {
  return itemState.visible;
}

function autoHideItem() {
  if (!itemState.visible || !shared.itemWin) return;
  const p = screen.getCursorScreenPoint();
  const dist = Math.hypot(p.x - itemState.anchor.x, p.y - itemState.anchor.y);
  const tooOld = Date.now() - itemState.shownAt > 30000;
  const b = shared.itemWin.getBounds();
  if (p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height) return;
  const lostFocus = shared.lastFg.available && !shared.lastFg.poeFocused && !process.env.GDE_SNAPSHOT_DIR;
  if (dist > 220 || tooOld || lostFocus) hideItem();
}

Object.assign(exports, { createItemWindow, isItemVisible, autoHideItem, hideItem, showItem, registerItemIpc });
