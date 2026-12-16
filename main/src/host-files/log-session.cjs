'use strict';
const fs = require('node:fs');
const { findClientLogs, gameFolders } = require('./poe-paths.cjs');
const { runningGameFolder } = require('../app/win32.cjs');
const { LogWatcher } = require('./log-watcher.cjs');
const { ipcMain, dialog } = require('electron');
const { tr } = require('../app/lang.cjs');
const { dlog } = require('../app/debug-log.cjs');
const shared = require('../app/shared.cjs');
const overlays = require('../windowing/overlays.cjs');
const layoutWindow = require('../windowing/layout-window.cjs');

let watcher;
let autoDetectTimer = null;
let detecting = false;
let startRun = 0;

// Acts 1-6; atlas, hideout and endgame towns are left out.
function isCampaignArea(id) {
  return /^g[1-6]_/.test(id || '');
}

// The open game's folder comes first: it covers installs outside the usual places.
async function candidateLogs() {
  const running = runningGameFolder();
  return findClientLogs([...new Set([...(running ? [running] : []), ...(await gameFolders())])]);
}

async function resolveLogFile() {
  const manual = shared.config?.log?.file;
  if (manual && (await fs.promises.access(manual).then(() => true, () => false))) return manual;
  const found = await candidateLogs();
  return found.length ? found[0].file : null;
}

function createWatcher() {
  watcher = new LogWatcher((ev) => {
    if (ev.type === 'area') {
      shared.game.hasArea = true;
      shared.game.atLogin = false;
      shared.game.campaign = isCampaignArea(ev.areaId);
      shared.game.area = { areaId: ev.areaId, seed: ev.seed || '' };
      layoutWindow.onAreaChanged();
    } else if (ev.type === 'login') {
      shared.game.atLogin = true;
    } else if (ev.type === 'status') {
      // Reading recovered after an error: the area the player is in has not changed.
      shared.game.hasArea = ev.ok && !!shared.game.area;
    }
    overlays.send(shared.mainWin, 'log:event', ev);
    shared.lastEnvKey = '';
  });
}

// Another log file: the area read from the previous one no longer says where the player is.
function watchFile(file) {
  if (file !== watcher.file) {
    dlog('log do jogo', { arquivo: file || '' });
    shared.game.area = null;
    shared.game.hasArea = false;
  }
  watcher.start(file);
}

function stopWatcher() {
  startRun++;
  if (autoDetectTimer) clearInterval(autoDetectTimer);
  watcher?.stop();
}

async function autoDetect() {
  if (detecting) return;
  detecting = true;
  const run = startRun;
  try {
    const found = await candidateLogs();
    if (run === startRun && found.length && found[0].file !== watcher.file) watchFile(found[0].file);
  } catch (err) {
    dlog('log: busca falhou', String(err?.message || err));
  } finally {
    detecting = false;
  }
}

async function startWatcher() {
  const run = ++startRun;
  if (autoDetectTimer) clearInterval(autoDetectTimer);
  autoDetectTimer = null;
  watcher.setCharacter(shared.config?.log?.character || '');
  let file = null;
  try {
    file = await resolveLogFile();
  } catch (err) {
    dlog('log: busca falhou', String(err?.message || err));
  }
  // A newer start (config changed meanwhile) owns the watcher and the timer.
  if (run !== startRun) return;
  try {
    watchFile(file);
  } catch (err) {
    dlog('log: falha ao iniciar', String(err?.message || err));
  }
  // Automatic mode: if another install's log becomes the most recent one, switch to it.
  if (!shared.config?.log?.file) autoDetectTimer = setInterval(() => void autoDetect(), 15000);
}

function registerLogIpc() {
  ipcMain.handle('log:status', () => ({ file: watcher.file }));
  ipcMain.handle('log:restart', async () => {
    await startWatcher();
    return { file: watcher.file };
  });
  ipcMain.handle('log:candidates', () => candidateLogs());
  ipcMain.handle('log:pick', async () => {
    const res = await dialog.showOpenDialog(shared.mainWin, {
      title: tr('Selecione o Client.txt do Path of Exile 2', 'Select the Path of Exile 2 Client.txt'),
      filters: [{ name: tr('Log do PoE', 'PoE log'), extensions: ['txt'] }],
      properties: ['openFile'],
    });
    return res.canceled ? null : res.filePaths[0];
  });
}

Object.assign(exports, { createWatcher, stopWatcher, startWatcher, registerLogIpc });
