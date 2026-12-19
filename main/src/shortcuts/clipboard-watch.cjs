'use strict';
const { clipboard } = require('electron');
const { clipboardSequence, foregroundInfo, isKeyDown, COPY_WAIT_MS } = require('../app/win32.cjs');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { looksLikeItem } = require('../app/item-text.cjs');
const { routeItem } = require('../app/item-route.cjs');
const { logItem } = require('../app/item-log.cjs');
const compareWindow = require('../windowing/compare-window.cjs');
const itemWindow = require('../windowing/item-window.cjs');
const overlays = require('../windowing/overlays.cjs');
const priceWindow = require('../windowing/price-window.cjs');
const clipRestore = require('./clip-restore.cjs');

let clipTimer = null;

let lastClip = '';
let lastSeq = null;

// Only switches to Portuguese, and only if the player never picked the game language by hand.
function detectGameLanguage(text) {
  if (!/^Classe do Item: /m.test(text)) return;
  const ui = shared.config?.ui || {};
  if (!ui.lang || ui.gameNamesManual || ui.gameNames === 'pt') return; // no language stored yet: let the screen pick the first-launch one
  shared.config.ui = { ...ui, gameNames: 'pt' };
  shared.configStore.write(shared.config);
  overlays.broadcastConfig();
  dlog('idioma do jogo detectado', { gameNames: 'pt' });
}

// kind -> { handler, enabled }; handler returns true when it took the copy (no item popup then).
const itemRoutes = new Map();

function registerItemRoute(kind, handler, enabled = () => true) {
  itemRoutes.set(kind, { handler, enabled });
}

function anyItemRouteOn() {
  for (const r of itemRoutes.values()) if (safeEnabled(r)) return true;
  return false;
}

function safeEnabled(route) {
  try {
    return route.enabled() === true;
  } catch {
    return false;
  }
}

function routeToFeature(text) {
  if (!itemRoutes.size) return false;
  const parsed = routeItem(text);
  const route = parsed.kind ? itemRoutes.get(parsed.kind) : null;
  if (!route || !safeEnabled(route)) return false;
  try {
    const taken = route.handler(text, parsed) === true;
    if (taken) dlog('item especial', { tipo: parsed.kind });
    return taken;
  } catch (err) {
    dlog('item especial: erro', { tipo: parsed.kind, msg: String(err?.message || err) });
    return false;
  }
}

// Past the normal wait (hotkey still held) the copy only counts with the game in front.
function copyRequested(fg) {
  return [priceWindow.priceRequestAge(), compareWindow.compareRequestAge()].some((age) => age >= 0 && (age <= COPY_WAIT_MS || fg.poeFocused));
}

const VK_CONTROL = 0x11;
const CTRL_POLL_MS = 25;
// Covers the 200 ms clipboard tick plus a slow game copy after a quick Ctrl+C.
const CTRL_RECENT_MS = 1000;
let ctrlTimer = null;
let ctrlSeenAt = 0;

function watchCtrl() {
  if (shared.hotkeysActive && isKeyDown(VK_CONTROL)) ctrlSeenAt = Date.now();
}

function ctrlPressedRecently() {
  watchCtrl();
  return Date.now() - ctrlSeenAt <= CTRL_RECENT_MS;
}

let clipBusy = false;

async function clipboardTick() {
  if (clipBusy) return;
  clipBusy = true;
  try {
    await clipboardTickInner();
  } catch (err) {
    dlog('erro no item info', String(err && err.stack ? err.stack : err));
  } finally {
    clipBusy = false;
  }
}

async function readClipboardText() {
  const t = await clipboard.readText();
  return typeof t === 'string' ? t : '';
}

async function clipboardTickInner() {
  const seq = clipboardSequence();
  let changed = false;
  let text = null;
  if (Date.now() < shared.suppressClipUntil) {
    lastSeq = seq;
    return;
  }
  // GGG policy: the clipboard is only read because of a player key press in the game; copies made by other programs are never read.
  const mayRead = () => {
    const fg = foregroundInfo();
    return copyRequested(fg) || clipRestore.lateCopyExpected() || Date.now() < shared.forceShowUntil || (fg.poeFocused && ctrlPressedRecently()) || !!process.env.GDE_SNAPSHOT_DIR;
  };
  if (seq !== null) {
    if (seq !== lastSeq) {
      lastSeq = seq;
      if (mayRead()) {
        changed = true;
        text = await readClipboardText();
      }
    }
  } else if (mayRead()) {
    text = await readClipboardText();
    if (text !== lastClip) changed = true;
  }
  if (changed) {
    lastClip = text;
    const isItem = looksLikeItem(text);
    dlog('clipboard lido', { chars: text.length, item: isItem });
    if (isItem && !priceWindow.hasPendingPrice() && !compareWindow.hasPendingCompare() && noteOwnWrite(clipRestore.takeLateCopy(text))) return;
    // No item copied: a pending price/compare request must not pick up some later copy.
    if (!isItem) {
      const pricePend = priceWindow.takePendingPrice();
      const comparePend = compareWindow.takePendingCompare();
      // Only the fact is logged, never the copied text.
      if (pricePend || comparePend) dlog('cópia sem item (cursor fora do item?)', { preco: !!pricePend, comparar: !!comparePend });
      if (pricePend || comparePend) noteOwnWrite(clipRestore.afterNoItem());
    }
    if (isItem) {
      const fg = foregroundInfo();
      shared.lastFg = fg;
      const ok = fg.poeFocused || copyRequested(fg) || Date.now() < shared.forceShowUntil || !!process.env.GDE_SNAPSHOT_DIR;
      dlog('item copiado', { ok, poeFocused: fg.poeFocused, cls: fg.className, firstLine: text.split(/\r?\n/)[0] });
      if (ok && fg.poeFocused) detectGameLanguage(text);
      if (ok) logItem(text);
      if (ok) {
        const pend = priceWindow.takePendingPrice();
        if (pend && Date.now() < pend.until) {
          priceWindow.showPrice(text, pend.locked);
          noteOwnWrite(clipRestore.afterItem(seq, text));
          return;
        }
        const comparePend = compareWindow.takePendingCompare();
        if (comparePend && Date.now() < comparePend.until) {
          void compareWindow.showCompare(text);
          noteOwnWrite(clipRestore.afterItem(seq, text));
          return;
        }
        if (pend || comparePend) noteOwnWrite(clipRestore.afterNoItem());
        if (routeToFeature(text)) return;
        if (shared.config?.itemInfo?.enabled !== false) {
          itemWindow.showItem(text);
          return;
        }
      }
    }
  }
  itemWindow.autoHideItem();
}

// What we wrote back is never read again as a new copy.
function noteOwnWrite(written) {
  if (!written) return false;
  lastSeq = written.seq;
  lastClip = written.text;
  return true;
}

// Called when a price/compare wait gives up, once no other wait is left.
function copyWaitEnded() {
  if (priceWindow.hasPendingPrice() || compareWindow.hasPendingCompare()) return;
  noteOwnWrite(clipRestore.afterNoItem());
}

function stopClipboardWatch() {
  if (clipTimer) clearInterval(clipTimer);
  if (ctrlTimer) clearInterval(ctrlTimer);
  clipTimer = null;
  ctrlTimer = null;
}

function startClipboardWatch() {
  const enabled = shared.config?.itemInfo?.enabled !== false || shared.config?.price?.enabled !== false || shared.config?.pob?.enabled === true || anyItemRouteOn();
  if (enabled && !clipTimer) {
    // Not read at start (GGG policy); the Windows sequence number is enough to ignore older copies.
    lastClip = '';
    lastSeq = clipboardSequence();
    dlog('item info ligado', { seq: lastSeq });
    clipTimer = setInterval(() => {
      void clipboardTick();
    }, 200);
    ctrlTimer = setInterval(watchCtrl, CTRL_POLL_MS);
  } else if (!enabled && clipTimer) {
    stopClipboardWatch();
    itemWindow.hideItem();
  }
}

Object.assign(exports, { clipboardTick, readClipboardText, startClipboardWatch, stopClipboardWatch, registerItemRoute, copyWaitEnded });
