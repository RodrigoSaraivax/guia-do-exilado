'use strict';
const { foregroundHandle, restoreForeground, sameWindow, focusGameWindow } = require('../app/win32.cjs');
const { dlog } = require('../app/debug-log.cjs');
// Showing a window again with background throttling off makes Chromium drop every mousedown on that page;
// throttling on right before showInactive() keeps clicks working (after is too late).

// On Linux, focusable:false makes an override-redirect window. Proton holds the pointer in fullscreen, so the
// overlay never sees the click. A focusable overlay stays managed by the WM; showInactive() still leaves the
// game focused until the player clicks the overlay.
function overlayFocusable(platform = process.platform) {
  return platform === 'linux';
}

function giveGameFocusBack(win) {
  if (process.platform !== 'linux' || !win || win.isDestroyed() || !win.isFocused()) return;
  focusGameWindow();
}

function showOverlay(win) {
  if (!win || win.isDestroyed()) return;
  win.webContents.setBackgroundThrottling(true);
  win.showInactive();
}

function hideOverlay(win) {
  if (!win || win.isDestroyed()) return;
  giveGameFocusBack(win);
  win.webContents.setBackgroundThrottling(false);
  win.hide();
}

// Electron's setFocusable(false) on a visible window deactivates it, and Chromium then hands the foreground to the next
// visible window below (often a taskbar), taking it from the game. The window in front keeps the foreground.
// On Linux the overlay stays focusable: dropping that flag is what made clicks miss in fullscreen.
function dropFocusable(win) {
  if (!win || win.isDestroyed()) return;
  if (process.platform === 'linux') {
    if (win.isFocused()) giveGameFocusBack(win);
    return;
  }
  if (!win.isFocusable()) return;
  if (!win.isVisible()) return void win.setFocusable(false);
  const keep = win.isFocused() ? null : foregroundHandle();
  win.setFocusable(false);
  if (keep && !sameWindow(keep, foregroundHandle())) dlog('foco: protegido ao soltar janela', { ok: restoreForeground(keep) });
}

Object.assign(exports, { showOverlay, hideOverlay, dropFocusable, overlayFocusable });
