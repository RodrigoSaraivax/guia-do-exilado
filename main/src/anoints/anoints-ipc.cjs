'use strict';
// One click = one search; nothing is sent unless the game gets the focus.
const { clipboard, ipcMain } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { foregroundInfo, focusGameWindow, sendCtrlTap } = require('../app/win32.cjs');
const { EMOTIONS } = require('../app/item-route.cjs');
const chat = require('../shortcuts/chat.cjs');
const clipboardWatch = require('../shortcuts/clipboard-watch.cjs');
const mainWindow = require('../windowing/main-window.cjs');
const overlays = require('../windowing/overlays.cjs');

// Same limits as web/anoints/anoint-logic.ts.
const MAX_COUNT = 99999;
const SEARCH_MAX = 250;
// Same waits as the F6 menu (tested in game).
const PASTE_WAIT_BEFORE_FIND = 15;
const PASTE_WAIT_BEFORE_PASTE = 45;
/** The game just came to the front: a short pause so it takes keys again. */
const FOCUS_SETTLE_MS = 80;
const FOCUS_WAIT_MS = 1500;
const FOCUS_POLL_MS = 50;
/** A double click does not paste twice. */
const CLICK_GAP_MS = 800;
/** A settings save built before the omnikey count reached the UI must not put the old stock back (see staleStock). */
const STALE_STOCK_MS = 2000;

let lastSearchAt = 0;
let searching = false;
let stockChange = null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Returns false so the item popup still shows the emotion.
function takeEmotionStack(_text, parsed) {
  if (!parsed || parsed.ancient || !EMOTIONS.includes(parsed.emotion)) return false;
  if (!(Number(parsed.max) > 0)) return false;
  const count = Math.max(0, Math.min(MAX_COUNT, Math.floor(Number(parsed.count) || 0)));
  const prev = shared.config?.anoints || {};
  if (prev.stock?.[parsed.emotion] === count) return false;
  const stock = { ...(prev.stock || {}), [parsed.emotion]: count };
  stockChange = { before: prev.stock, after: stock, at: Date.now() };
  shared.config = { ...shared.config, anoints: { ...prev, stock } };
  shared.configStore.write(shared.config);
  overlays.broadcastConfig();
  dlog('unções: estoque pela omnikey', { emocao: parsed.emotion, qtd: count });
  return false;
}

function emotionRouteEnabled() {
  return shared.config?.itemInfo?.enabled !== false;
}

function staleStock(nextStock) {
  const c = stockChange;
  if (!c || Date.now() - c.at > STALE_STOCK_MS) return false;
  if (shared.config?.anoints?.stock !== c.after) return false;
  return JSON.stringify(nextStock ?? {}) === JSON.stringify(c.before ?? {});
}

async function bringGame() {
  if (foregroundInfo().poeFocused) return true;
  if (shared.overGame) mainWindow.hideMain();
  else focusGameWindow();
  const until = Date.now() + FOCUS_WAIT_MS;
  let retried = false;
  while (Date.now() < until && !foregroundInfo().poeFocused) {
    await sleep(FOCUS_POLL_MS);
    if (!retried && Date.now() > until - FOCUS_WAIT_MS / 2) {
      retried = true;
      focusGameWindow();
    }
  }
  if (!foregroundInfo().poeFocused) return false;
  await sleep(FOCUS_SETTLE_MS);
  return true;
}

async function searchInGame(text) {
  if (typeof text !== 'string' || !text || text.length > SEARCH_MAX || /[\u0000-\u001f\u007f]/.test(text)) return { ok: false, reason: 'invalid' };
  if (searching || Date.now() - lastSearchAt < CLICK_GAP_MS) return { ok: false, reason: 'busy' };
  searching = true;
  lastSearchAt = Date.now();
  try {
    return await pasteSearch(text);
  } finally {
    searching = false;
    lastSearchAt = Date.now();
  }
}

async function pasteSearch(text) {
  // Our own copy must not be read as an item, and a chat message sent just before must not put its old clipboard back.
  shared.suppressClipUntil = Date.now() + 2000;
  chat.cancelClipRestore();
  try {
    await clipboard.writeText(text);
  } catch (err) {
    dlog('unções: erro ao copiar', String(err?.message || err));
    return { ok: false, reason: 'copy-failed' };
  }
  if (!(await bringGame())) {
    dlog('unções: jogo não veio para frente');
    return { ok: false, reason: 'no-game' };
  }
  // The game focus is checked again before each key, so keys never go to another window.
  await sleep(PASTE_WAIT_BEFORE_FIND);
  if (!foregroundInfo().poeFocused) return lostGame();
  sendCtrlTap(0x46);
  await sleep(PASTE_WAIT_BEFORE_PASTE);
  if (!foregroundInfo().poeFocused) return lostGame();
  sendCtrlTap(0x56);
  dlog('unções: busca colada no jogo');
  return { ok: true };
}

function lostGame() {
  dlog('unções: jogo perdeu o foco antes de colar');
  return { ok: false, reason: 'no-game' };
}

function registerAnointsIpc() {
  ipcMain.handle('anoints:search', (_e, text) => searchInGame(text));
  clipboardWatch.registerItemRoute('emotion', takeEmotionStack, emotionRouteEnabled);
}

Object.assign(exports, { registerAnointsIpc, searchInGame, staleStock, bringGame });
