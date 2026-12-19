'use strict';
// Proton holds the pointer while the game has X focus, so a fullscreen overlay never sees the click.
// Linux overlays are focusable: while the cursor is over one, it takes X focus and the game lets go of the mouse.
// Showing the overlay still hands the keyboard back to the game. Leaving the overlay does the same.
const { app, BrowserWindow, screen } = require('electron');
const shared = require('../app/shared.cjs');
const { foregroundInfo, focusGameWindow } = require('../app/win32.cjs');

const HOVER_MS = 120;
const SHOW_SETTLE_MS = [40, 160];

function overlayWindows() {
  const wins = [];
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win || win.isDestroyed() || win === shared.mainWin || win.isResizable()) continue;
    wins.push(win);
  }
  return wins;
}

function cursorOver(win) {
  if (!win || win.isDestroyed() || !win.isVisible()) return false;
  const p = screen.getCursorScreenPoint();
  const b = win.getBounds();
  return p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
}

function startLinuxOverlayFocus() {
  if (process.platform !== 'linux') return;
  app.on('browser-window-created', (_ev, win) => {
    let hover = null;
    let clickThrough = false;
    const setIgnore = win.setIgnoreMouseEvents.bind(win);
    win.setIgnoreMouseEvents = (ignore, opts) => {
      clickThrough = !!ignore;
      setIgnore(ignore, opts);
    };
    const stop = () => {
      if (hover) clearInterval(hover);
      hover = null;
    };
    win.on('show', () => {
      if (win.isDestroyed() || win.isResizable() || win === shared.mainWin) return;
      const gameWasHere = foregroundInfo().poeFocused;
      if (gameWasHere) {
        for (const ms of SHOW_SETTLE_MS) {
          setTimeout(() => {
            if (!win.isDestroyed() && win.isFocused()) focusGameWindow();
          }, ms);
        }
      }
      stop();
      hover = setInterval(() => {
        if (win.isDestroyed() || !win.isVisible()) return stop();
        if (!foregroundInfo().available) return;
        const over = !clickThrough && cursorOver(win) && win.isFocusable();
        if (over && !win.isFocused() && (foregroundInfo().poeFocused || BrowserWindow.getFocusedWindow())) {
          try {
            win.focus();
          } catch {
            /* compositor refused */
          }
        } else if (!over && win.isFocused()) {
          focusGameWindow();
        }
      }, HOVER_MS);
    });
    win.on('hide', stop);
    win.on('closed', stop);
  });
}

function ownOverlayFocused() {
  if (process.platform !== 'linux') return false;
  const focused = BrowserWindow.getFocusedWindow();
  return !!focused && overlayWindows().includes(focused);
}

Object.assign(exports, { startLinuxOverlayFocus, ownOverlayFocused, overlayWindows });
