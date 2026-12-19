'use strict';
// Every ipcMain.handle/on goes through one check: a message from anything but an app page is dropped.
// Installed before any module registers a channel, so new channels are covered without remembering to.
const { app, ipcMain } = require('electron');
const shared = require('./shared.cjs');
const { RENDERER_DIR } = require('./constants.cjs');
const { isTrustedSender } = require('./security.cjs');

let installed = false;
const rules = { packaged: app.isPackaged, rendererDir: RENDERER_DIR };
const refusedOnce = new Set();

function senderInfo(channel, e) {
  const frame = e?.senderFrame;
  const wc = e?.sender;
  let frameUrl = '';
  let isTopFrame = false;
  try {
    frameUrl = frame?.url || '';
    isTopFrame = !!frame && !!wc && !wc.isDestroyed() && frame === wc.mainFrame;
  } catch {
    /* frame already gone */
  }
  const main = shared.mainWin;
  const isMainWindow = !!main && !main.isDestroyed() && main.webContents === wc;
  return { channel, frameUrl, isTopFrame, isMainWindow };
}

function trusted(channel, e) {
  const info = senderInfo(channel, e);
  if (isTrustedSender(info, rules)) return true;
  // Logged once per channel and origin (a page stuck in a loop must not fill the log).
  const key = channel + '|' + String(info.frameUrl).slice(0, 40);
  if (!refusedOnce.has(key) && refusedOnce.size < 100) {
    refusedOnce.add(key);
    const log = require('./debug-log.cjs');
    log.dlog('ipc recusado', { channel, url: log.logUrl(info.frameUrl), top: info.isTopFrame, main: info.isMainWindow });
  }
  return false;
}

function install() {
  if (installed) return;
  installed = true;
  const handle = ipcMain.handle.bind(ipcMain);
  const on = ipcMain.on.bind(ipcMain);
  ipcMain.handle = (channel, fn) =>
    handle(channel, (e, ...args) => {
      if (!trusted(channel, e)) throw new Error('IPC refused');
      return fn(e, ...args);
    });
  ipcMain.on = (channel, fn) =>
    on(channel, (e, ...args) => {
      if (!trusted(channel, e)) return;
      return fn(e, ...args);
    });
}

module.exports = { install };
