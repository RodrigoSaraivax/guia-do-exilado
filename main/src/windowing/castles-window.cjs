'use strict';
// Faction war card over the game: faction counts and the player's castles. Read-only, never takes focus,
// and only shows while PoE2 is in front, the card is on in Settings and the war data is fresh.
const { BrowserWindow, ipcMain } = require('electron');
const { foregroundInfo } = require('../app/win32.cjs');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { PRELOAD } = require('../app/constants.cjs');
const { applyZoom, kindZoom } = require('./zoom.cjs');
const { placeOnGame } = require('./game-place.cjs');
const overlays = require('./overlays.cjs');
const overlayDrag = require('./overlay-drag.cjs');
const { overlayFocusable } = require('./overlay-show.cjs');

const KIND = 'castles';
// Root element of the #/castles-card page: the window shows once it is on the page.
const READY_SELECTOR = '.castles-card';
// Right side of the game, below where the live search card sits.
const PLACE_FX = 0.985;
const PLACE_FY = 0.58;
const MIN_SIZE = 80;
const MAX_SIZE = 1000;
// dismissed = closed by the player: stays hidden until the card is turned on again or one of their castles needs attention.
const cardState = { visible: false, booting: false, dismissed: false, failedAt: 0, width: 260, height: 170, payload: null };
// After a failed start the focus poll would retry (and log) every tick.
const RETRY_MS = 30_000;

function createCastlesWindow() {
  overlayDrag.unpin(KIND); // a pin from a previous session does not carry over
  shared.castlesWin = new BrowserWindow({
    width: cardState.width,
    height: cardState.height,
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
  shared.castlesWin.setAlwaysOnTop(true, 'screen-saver');
  // Own origin: Chromium zoom is per origin.
  shared.castlesWin.loadURL(overlays.overlayUrl('castles-card', 'castles'));
  shared.castlesWin.webContents.on('did-finish-load', () => {
    applyZoom(shared.castlesWin);
    sendCard();
  });
  shared.castlesWin.on('closed', () => {
    shared.castlesWin = null;
    cardState.visible = false;
  });
}

function sendCard() {
  if (cardState.payload) overlays.send(shared.castlesWin, 'castles:card', cardState.payload);
}

function wanted() {
  return shared.config?.castles?.card === true && cardState.payload?.status === 'ok' && !cardState.dismissed;
}

function windowSize() {
  const z = kindZoom(KIND);
  return { width: Math.round(cardState.width * z), height: Math.round(cardState.height * z) };
}

function placeCastlesWindow() {
  const size = windowSize();
  const saved = overlayDrag.savedPos(KIND);
  if (saved) return shared.castlesWin.setBounds(overlayDrag.clampToScreen(saved.x, saved.y, size.width, size.height));
  placeOnGame(shared.castlesWin, { fx: PLACE_FX, fy: PLACE_FY, anchor: 'top-right', ...size });
}

const drag = overlayDrag.createWindowDrag({ getWin: () => shared.castlesWin, onMoved: (b) => overlayDrag.savePos(KIND, b) });

async function showCard() {
  if (cardState.booting || Date.now() - cardState.failedAt < RETRY_MS) return;
  if (!shared.castlesWin || !shared.castlesWin.__ready) {
    cardState.booting = true;
    let ok = false;
    try {
      if (!shared.castlesWin) createCastlesWindow();
      ok = await overlays.whenOverlayReady(shared.castlesWin, READY_SELECTOR);
    } finally {
      cardState.booting = false;
    }
    if (!ok || !shared.castlesWin || shared.castlesWin.isDestroyed()) {
      cardState.failedAt = Date.now();
      return dlog('castelos: card não abriu', { pronto: ok });
    }
  }
  if (!wanted() || !foregroundInfo().poeFocused) return;
  sendCard();
  if (cardState.visible) return;
  placeCastlesWindow();
  shared.castlesWin.showInactive();
  cardState.visible = true;
}

function hideCard() {
  if (!cardState.visible) return;
  cardState.visible = false;
  drag.cancel();
  if (shared.castlesWin && !shared.castlesWin.isDestroyed()) shared.castlesWin.hide();
}

// Called on every focus poll and on every new reading: shows or hides the card to match.
function syncCastlesCard(focused = !!foregroundInfo().poeFocused) {
  if (focused && wanted()) {
    if (!cardState.visible) void showCard().catch((err) => dlog('castelos: card falhou', { msg: err.message }));
  } else hideCard();
}

function updateCastlesCard(payload) {
  cardState.payload = payload;
  if (cardState.visible) sendCard();
  syncCastlesCard();
}

function setCastlesGameFocus(focused) {
  syncCastlesCard(!!focused);
}

// The card was turned on again, or one of the player's castles was lost or attacked.
function resetCastlesDismissed() {
  cardState.dismissed = false;
}

function closeCastlesCard() {
  cardState.dismissed = true;
  hideCard();
  overlayDrag.unpin(KIND);
}

function isCastlesOpen() {
  return cardState.visible;
}

function resizeCastlesWindow() {
  if (!shared.castlesWin || shared.castlesWin.isDestroyed()) return;
  applyZoom(shared.castlesWin);
  if (cardState.visible) placeCastlesWindow();
}

function registerCastlesWindowIpc() {
  ipcMain.on('castles:card-close', () => closeCastlesCard());
  ipcMain.on('castles:card-drag-start', () => drag.start());
  ipcMain.on('castles:card-drag-end', () => drag.end());
  ipcMain.on('castles:card-pin', (_e, on) => overlayDrag.setPinned(KIND, on === true));
  ipcMain.on('castles:card-size', (_e, width, height) => {
    cardState.width = Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(Number(width) || cardState.width)));
    cardState.height = Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(Number(height) || cardState.height)));
    if (!shared.castlesWin || shared.castlesWin.isDestroyed() || drag.isDragging()) return;
    if (cardState.visible) placeCastlesWindow();
    else {
      const b = shared.castlesWin.getBounds();
      shared.castlesWin.setBounds({ x: b.x, y: b.y, ...windowSize() });
    }
  });
}

Object.assign(exports, { updateCastlesCard, setCastlesGameFocus, syncCastlesCard, resetCastlesDismissed, closeCastlesCard, isCastlesOpen, resizeCastlesWindow, registerCastlesWindowIpc });
