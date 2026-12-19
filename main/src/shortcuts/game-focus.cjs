'use strict';
const { BrowserWindow, powerMonitor } = require('electron');
const { foregroundInfo, foregroundGameElevated, restoreForeground, gameWindowExists, setExtraTitle, foregroundHandle, gameWindowBelow } = require('../app/win32.cjs');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const hotkeys = require('./hotkeys.cjs');
const macroMenu = require('../windowing/macro-menu.cjs');
const overlays = require('../windowing/overlays.cjs');
const overlayLifecycle = require('../windowing/overlay-lifecycle.cjs');
const regexMenu = require('../windowing/regex-menu.cjs');
const layoutWindow = require('../windowing/layout-window.cjs');
const overlayExclusive = require('../windowing/overlay-exclusive.cjs');

const awayHidden = new Set();

// A pinned overlay must not float over other programs while the game is away; it comes back without taking focus.
function awayHide(name, win, pinnedOpen, gameHere) {
  if (!win || win.isDestroyed()) return void awayHidden.delete(name);
  if (!pinnedOpen) return void awayHidden.delete(name);
  if (!gameHere && !awayHidden.has(name)) {
    awayHidden.add(name);
    win.hide();
  } else if (gameHere && awayHidden.has(name)) {
    awayHidden.delete(name);
    win.showInactive();
  }
}
// --- slot: gems ---
const gemsWindow = require('../windowing/gems-window.cjs');

// --- slot: tree ---
const treeWindow = require('../windowing/tree-window.cjs');

// --- slot: stash ---
const stashWindow = require('../windowing/stash-window.cjs');

// --- slot: runes ---
const runesWindow = require('../windowing/runes-window.cjs');

// --- slot: follow ---
const followWindow = require('../windowing/follow-window.cjs');
const noticeWindow = require('../windowing/notice-window.cjs');

// --- slot: live ---
const liveWindow = require('../windowing/live-window.cjs');

// --- slot: castles ---
const castlesWindow = require('../windowing/castles-window.cjs');

const widgets = require('../windowing/widgets.cjs');
const { showOverlay, hideOverlay } = require('../windowing/overlay-show.cjs');

// By role, never by title.
function focusedOwnWindow() {
  const win = BrowserWindow.getFocusedWindow();
  if (!win) return '';
  const roles = { mainWin: 'principal', hudWin: 'hud', itemWin: 'item', macroWin: 'macros', regexWin: 'regex', priceWin: 'preço', priceTipWin: 'preço-dica', compareWin: 'comparar', layoutWin: 'layouts', gemsWin: 'gemas', treeWin: 'árvore', stashWin: 'baú', runesWin: 'runas', followWin: 'build seguida', noticeWin: 'aviso' };
  for (const [key, role] of Object.entries(roles)) if (shared[key] === win) return role;
  if (Object.values(shared.widgetWins || {}).includes(win)) return 'widget';
  return 'outra';
}

function syncHotkeys(fg = stableForeground()) {
  const priceFocused = !!shared.priceWin && !shared.priceWin.isDestroyed() && shared.priceWin.isFocused();
  // No focus detection = no hotkeys (fails closed: keys must never reach another window).
  const want = fg.poeFocused || priceFocused;
  if (want !== shared.hotkeysActive) {
    // Only the window class (never the title, which may hold personal data).
    const own = focusedOwnWindow();
    dlog('foco', { jogo: want, via: fg.via || '', classe: fg.className || '(nenhuma)', nossa: own !== '', ...(own ? { janela: own } : {}) });
    // Never the window title, which may hold personal data.
    if (fg.via && fg.via !== 'classe+título') dlog('jogo reconhecido por estratégia alternativa', { via: fg.via, classe: fg.className });
    shared.hotkeysActive = want;
    hotkeys.registerHotkeys();
  }
  overlayLifecycle.trackGameForOverlays(fg.available && fg.poeFocused);
}

let lastEnvSent = '';

let lastPoeHwnd = null;
let lastPoeAt = 0;
let returnHwnd = null;

function rememberGame() {
  if (lastPoeHwnd && Date.now() - lastPoeAt < 3000) returnHwnd = lastPoeHwnd;
  // Opened from elsewhere: an old handle would pull the game over what the player is using.
  else if (!shared.mainWin || shared.mainWin.isDestroyed() || !shared.mainWin.isVisible()) returnHwnd = null;
}

function forgetGame() {
  returnHwnd = null;
}

// The player may reach the Guide by Alt+Tab or the taskbar: only a game left just now counts.
function noteMainFocused() {
  returnHwnd = lastPoeHwnd && Date.now() - lastPoeAt < 3000 ? lastPoeHwnd : null;
}

function gameBelowMain() {
  const win = shared.mainWin;
  if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized() || !win.isFocused()) return null;
  return gameWindowBelow(win.getNativeWindowHandle());
}

// Windows may still refuse the focus, so it is asked again.
const GIVE_BACK_RETRY_MS = [80, 250];

// Called while the Guide is still in front: Windows often refuses a focus request from a background app.
function giveBackToGame() {
  // Hiding a focused window activates nothing: without a known game, the game under the Guide gets the focus.
  const h = returnHwnd || gameBelowMain();
  returnHwnd = null;
  if (!h) return;
  restoreForeground(h);
  for (const ms of GIVE_BACK_RETRY_MS) {
    setTimeout(() => {
      const fg = foregroundInfo();
      const own = BrowserWindow.getFocusedWindow();
      if (!fg.available || fg.poeFocused || (own && own.isVisible())) return;
      dlog('foco: devolvendo ao jogo de novo', { ms, classe: fg.className || '' });
      restoreForeground(h);
    }, ms);
  }
}

// Between windows Windows briefly reports "none" (or the Steam overlay); focus only counts as lost after 700 ms.
let fgLostSince = 0;

function stableForeground() {
  const fg = foregroundInfo();
  if (!fg.available || fg.poeFocused) {
    fgLostSince = 0;
    return fg;
  }
  if (!shared.lastFg?.poeFocused) return fg;
  if (!fgLostSince) fgLostSince = Date.now();
  return Date.now() - fgLostSince < 700 ? { ...fg, poeFocused: true } : fg;
}

let gameElevated = false;

// The game process is only looked at after this much game time with no hotkey of ours arriving.
const ELEVATION_CHECK_AFTER_MS = 20000;
/** A stalled poll (sleep, debugger) must not count as game time. */
const MAX_POLL_STEP_MS = 2000;
let quietGameMs = 0;
let lastElevPollAt = Date.now();
let hotkeySeenAt = 0;

function setGameElevated(value) {
  if (value === gameElevated) return;
  gameElevated = value;
  dlog('jogo como administrador', { elevado: value });
}

// Elevated game: Windows does not deliver global keys to the Guide, so a hotkey that arrives proves it is not.
function updateGameElevated(fg) {
  const now = Date.now();
  const step = Math.min(now - lastElevPollAt, MAX_POLL_STEP_MS);
  lastElevPollAt = now;
  const ingame = fg.poeFocused && !!fg.via;
  if (shared.lastHotkeyAt !== hotkeySeenAt) {
    hotkeySeenAt = shared.lastHotkeyAt;
    quietGameMs = 0;
    if (ingame) setGameElevated(false);
  } else if (ingame) quietGameMs += step;
  // Time without focus alone is not enough: the warning only goes away once the game was closed.
  if (!fg.poeFocused && gameElevated && now - lastPoeAt > 10000 && gameWindowExists() === false) setGameElevated(false);
  if (ingame && quietGameMs >= ELEVATION_CHECK_AFTER_MS) {
    quietGameMs = 0;
    setGameElevated(foregroundGameElevated());
  }
  if (process.env.GDE_FAKE_ELEVATED) gameElevated = true; // only to see the (!) warning on screen without the game
}

// "Game not found": not focused and no PoE window for more than 8 s; checked every 3 s.
let gameMissing = false;

let gameSeenAt = Date.now();
let gameCheckAt = 0;

function updateGameMissing(fg) {
  const now = Date.now();
  if (!fg.available) {
    gameMissing = false;
    shared.gameMissing = false;
    return;
  }
  if (fg.poeFocused) gameSeenAt = now;
  else if (now - gameCheckAt >= 3000) {
    gameCheckAt = now;
    if (gameWindowExists() !== false) gameSeenAt = now; // found the window (or could not check): no warning
  }
  const missing = now - gameSeenAt > 8000 && !process.env.GDE_SNAPSHOT_DIR;
  if (missing !== gameMissing) {
    gameMissing = missing;
    shared.gameMissing = missing;
    if (missing) notifyGameGone();
    dlog('jogo não encontrado', { ausente: missing });
  }
}

function notifyGameGone() {
  for (const fn of shared.onGameGone) {
    try {
      fn();
    } catch (err) {
      dlog('jogo fechado: aviso falhou', { msg: String(err?.message || err) });
    }
  }
}

// Runs after this check so slow file work never delays hotkeys; a failing listener never stops the others.
function notifyGameFocused() {
  for (const fn of shared.onGameFocused) {
    setImmediate(() => {
      try {
        fn();
      } catch (err) {
        dlog('foco: aviso falhou', { code: (err && (err.code || err.name)) || 'error' });
      }
    });
  }
}

function pollEnv() {
  setExtraTitle(shared.config?.window?.gameTitle);
  const fg = stableForeground();
  const gained = fg.available && fg.poeFocused && !shared.lastFg?.poeFocused;
  shared.lastFg = fg;
  if (gained) notifyGameFocused();
  // Not during the 700 ms grace: the window in front then is already another one.
  if (fg.poeFocused && fg.available && !fgLostSince) {
    lastPoeHwnd = foregroundHandle();
    lastPoeAt = Date.now();
  }
  // Another program came to the front: hiding the Guide later must not pull the game over it.
  else if (fg.available && !BrowserWindow.getFocusedWindow()) returnHwnd = null;
  if (macroMenu.isMacroOpen() && !process.env.GDE_SNAPSHOT_DIR && (!fg.poeFocused || macroMenu.macroOpenMs() > 15000)) {
    dlog('macros: menu fechou sozinho', { motivo: fg.poeFocused ? 'tempo' : 'jogo sem foco' });
    macroMenu.closeMacroMenu();
  }
  if (regexMenu.isRegexOpen() && !process.env.GDE_SNAPSHOT_DIR && (!fg.poeFocused || regexMenu.regexOpenMs() > 30000)) {
    dlog('regex rapida: menu fechou sozinho', { motivo: fg.poeFocused ? 'tempo' : 'jogo sem foco' });
    regexMenu.closeRegexMenu();
  }
  if (!process.env.GDE_SNAPSHOT_DIR) {
    awayHide('layouts', shared.layoutWin, layoutWindow.isLayoutsOpen() && layoutWindow.isLayoutsPinned(), !!fg.poeFocused);
    awayHide('gems', shared.gemsWin, gemsWindow.isGemsShown() && gemsWindow.isGemsPinned(), !!fg.poeFocused);
    // The runes panel has the keyboard while the player types in its search: that is not "away".
    const runesHere = !!fg.poeFocused || runesWindow.isRunesFocused() || runesWindow.isRunesFocusMoving();
    awayHide('runes', shared.runesWin, runesWindow.isRunesOpen() && runesWindow.isRunesPinned(), runesHere);
    // --- slot: follow ---
    awayHide('follow', shared.followWin, followWindow.isFollowOpen() && followWindow.isFollowPinned(), !!fg.poeFocused);
  }
  // Pinned layouts stay.
  if (layoutWindow.isLayoutsOpen() && !layoutWindow.isLayoutsPinned() && !fg.poeFocused && !process.env.GDE_SNAPSHOT_DIR) {
    dlog('layouts: fechou sozinho', { motivo: 'jogo sem foco' });
    layoutWindow.closeLayouts();
  }
  // --- slot: gems ---
  if (gemsWindow.isGemsOpen() && !gemsWindow.isGemsPinned() && !fg.poeFocused && !process.env.GDE_SNAPSHOT_DIR) {
    dlog('gemas: fechou sozinho', { motivo: 'jogo sem foco' });
    gemsWindow.closeGems();
  }

  // --- slot: tree ---
  if (treeWindow.isTreeOpen() && !process.env.GDE_SNAPSHOT_DIR) {
    if (!fg.poeFocused && !overlayExclusive.isPinned('tree')) dlog('árvore: fechou sozinha', { motivo: 'jogo sem foco' });
    treeWindow.setTreeGameFocus(!!fg.poeFocused);
  }

  // --- slot: stash ---
  if (stashWindow.isStashOpen() && !fg.poeFocused && !process.env.GDE_SNAPSHOT_DIR) {
    dlog('baú: preços escondidos', { motivo: 'jogo sem foco' });
    stashWindow.hideStash();
  }

  // --- slot: runes ---
  // Typing in its search box gives it focus; right after the keyboard moves, Windows is still settling, so wait.
  if (runesWindow.isRunesOpen() && !runesWindow.isRunesPinned() && !fg.poeFocused && !runesWindow.isRunesFocused() && !runesWindow.isRunesFocusMoving() && !process.env.GDE_SNAPSHOT_DIR) {
    dlog('runas: fechou sozinho', { motivo: 'jogo sem foco' });
    runesWindow.closeRunes();
  }

  // --- slot: follow ---
  if (followWindow.isFollowOpen() && !followWindow.isFollowPinned() && !fg.poeFocused && !process.env.GDE_SNAPSHOT_DIR) {
    dlog('build seguida: fechou sozinho', { motivo: 'jogo sem foco' });
    followWindow.closeFollow();
  }
  if (noticeWindow.isNoticeShown() && !fg.poeFocused && !process.env.GDE_SNAPSHOT_DIR) noticeWindow.hideNotice();

  // --- slot: live ---
  if (!process.env.GDE_SNAPSHOT_DIR) liveWindow.setLiveGameFocus(!!fg.poeFocused);

  // --- slot: castles ---
  if (!process.env.GDE_SNAPSHOT_DIR) castlesWindow.setCastlesGameFocus(!!fg.poeFocused);

  updateGameElevated(fg);
  updateGameMissing(fg);
  syncHotkeys(fg);
  widgets.evalWidgets(fg);
  // The game may put itself topmost again when focused: raise the overlays without stealing focus.
  if (fg.poeFocused) {
    try {
      if (shared.hudWin && !shared.hudWin.isDestroyed() && shared.hudWin.isVisible()) shared.hudWin.moveTop();
      widgets.raiseShownWidgets();
    } catch {
      /* ignore */
    }
  }
  const ours = BrowserWindow.getFocusedWindow() !== null;
  const idleSec = powerMonitor.getSystemIdleTime();
  const env = { focusDetection: fg.available, poeFocused: fg.poeFocused, appFocused: ours, idleSec, hotkeyConflicts: [...shared.hotkeyConflicts], gameElevated, gameMissing };
  // AFK only matters per whole second.
  const envKey = `${env.focusDetection}|${env.poeFocused}|${env.appFocused}|${Math.floor(idleSec)}|${env.hotkeyConflicts.join(',')}|${gameElevated}|${gameMissing}`;
  if (envKey !== lastEnvSent) {
    lastEnvSent = envKey;
    overlays.send(shared.mainWin, 'env:update', env);
  }

  // HUD only with PoE2 in front and the character in an area.
  if (shared.hudWin && !shared.hudWin.isDestroyed()) {
    const wanted = shared.config?.hud?.enabled !== false;
    const onlyWithGame = shared.config?.hud?.onlyWithGame !== false;
    const hideOutside = shared.config?.hud?.hideOutsideCampaign !== false;
    const inGame = shared.game.hasArea && !shared.game.atLogin && (!hideOutside || shared.game.campaign);
    const focusOk = !onlyWithGame || !fg.available || fg.poeFocused || shared.dragTimer !== null || (shared.overGame && !!shared.mainWin && shared.mainWin.isVisible());
    const visible = wanted && inGame && focusOk;
    const key = String(visible);
    if (key !== shared.lastEnvKey) {
      shared.lastEnvKey = key;
      if (visible) showOverlay(shared.hudWin);
      else hideOverlay(shared.hudWin);
    }
  }
}

Object.assign(exports, { rememberGame, forgetGame, noteMainFocused, giveBackToGame, pollEnv, syncHotkeys });
