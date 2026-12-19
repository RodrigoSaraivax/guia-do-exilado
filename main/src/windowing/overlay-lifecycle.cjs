'use strict';
const shared = require('../app/shared.cjs');
const compareWindow = require('./compare-window.cjs');
const itemWindow = require('./item-window.cjs');
const macroMenu = require('./macro-menu.cjs');
const priceWindow = require('./price-window.cjs');
const regexMenu = require('./regex-menu.cjs');
const layoutWindow = require('./layout-window.cjs');
// --- slot: gems ---
const gemsWindow = require('./gems-window.cjs');

// --- slot: tree ---
const treeWindow = require('./tree-window.cjs');

// --- slot: stash ---
const stashWindow = require('./stash-window.cjs');

// --- slot: runes ---
const runesWindow = require('./runes-window.cjs');

// --- slot: follow ---
const followWindow = require('./follow-window.cjs');
const noticeWindow = require('./notice-window.cjs');

// --- slot: live ---
const liveWindow = require('./live-window.cjs');

// --- slot: castles ---
const castlesWindow = require('./castles-window.cjs');

// Closed after 3 min without the game (frees ~320 MB for people not playing).
let overlayCoolTimer = null;

let overlaysWarm = false;

function trackGameForOverlays(inGame) {
  if (inGame) {
    if (overlayCoolTimer) clearTimeout(overlayCoolTimer);
    overlayCoolTimer = null;
    if (overlaysWarm) return;
    overlaysWarm = true;
    const hk = shared.config?.hotkeys || {};
    if (hk.macroMenu && macroMenu.macroItems().length && !shared.macroWin) macroMenu.createMacroWindow();
    if (hk.regexMenu && !shared.regexWin) regexMenu.createRegexWindow();
    if (shared.config?.itemInfo?.enabled !== false && !shared.itemWin) itemWindow.createItemWindow();
    if (shared.config?.price?.enabled !== false && !shared.priceWin) priceWindow.createPriceWindow();
  } else if (overlaysWarm && !overlayCoolTimer) {
    overlayCoolTimer = setTimeout(() => {
      overlayCoolTimer = null;
      overlaysWarm = false;
      if (shared.macroWin && !macroMenu.isMacroOpen()) shared.macroWin.destroy();
      if (shared.regexWin && !regexMenu.isRegexOpen()) shared.regexWin.destroy();
      if (shared.layoutWin && !layoutWindow.isLayoutsOpen()) shared.layoutWin.destroy();
      // --- slot: gems ---
      if (shared.gemsWin && !gemsWindow.isGemsOpen()) shared.gemsWin.destroy();

      // --- slot: tree ---
      if (shared.treeWin && !treeWindow.isTreeOpen()) shared.treeWin.destroy();

      // --- slot: stash ---
      if (shared.stashWin && !stashWindow.isStashOpen()) shared.stashWin.destroy();

      // --- slot: runes ---
      if (shared.runesWin && !runesWindow.isRunesOpen()) shared.runesWin.destroy();

      // --- slot: follow ---
      if (shared.followWin && !followWindow.isFollowOpen()) shared.followWin.destroy();
      if (shared.noticeWin && !noticeWindow.isNoticeShown()) shared.noticeWin.destroy();

      // --- slot: live ---
      if (shared.liveWin && !liveWindow.isLiveOpen()) shared.liveWin.destroy();

      // --- slot: castles ---
      if (shared.castlesWin && !castlesWindow.isCastlesOpen()) shared.castlesWin.destroy();

      if (shared.itemWin && !itemWindow.isItemVisible()) shared.itemWin.destroy();
      if (shared.compareWin && !compareWindow.isCompareVisible() && !compareWindow.hasPendingCompare()) shared.compareWin.destroy();
      if (shared.priceWin && !priceWindow.isPriceVisible() && !priceWindow.hasPendingPrice()) {
        shared.priceWin.destroy();
        if (shared.priceTipWin) shared.priceTipWin.destroy();
      }
    }, 3 * 60 * 1000);
  }
}

Object.assign(exports, { trackGameForOverlays });
