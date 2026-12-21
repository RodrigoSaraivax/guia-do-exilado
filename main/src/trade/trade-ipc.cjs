'use strict';
const { ipcMain } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const chat = require('../shortcuts/chat.cjs');
const tradeAuth = require('./trade-auth.cjs');
const checkWindow = require('./trade-check-window.cjs');

// One message per player click, only with PoE2 focused; only the '@account ...' text the site provides, never '/' commands.
let lastWhisperAt = 0;
// 'sent', 'busy' (invalid text or inside the 3 s lock) or 'failed' (the game lost focus before typing).
async function sendWhisper(text) {
  const msg = String(text || '').split(/\r?\n/)[0].trim();
  if (!/^@\S+ \S/.test(msg) || msg.length > 256 || Date.now() - lastWhisperAt < 3000) return 'busy';
  lastWhisperAt = Date.now();
  const sent = await chat.sendChatCommand(msg).catch((err) => {
    dlog('whisper: erro', { msg: err.message });
    return false;
  });
  // Nothing was typed: the next click must not wait for the lock.
  if (!sent) lastWhisperAt = 0;
  return sent ? 'sent' : 'failed';
}

function registerTradeIpc() {
  const priceCall = (fn) => async (_e, ...args) => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (err) {
      dlog('preço: erro', { msg: err.message, status: err.status, network: err.network, detail: err.detail, url: err.url || '', code: err.code || '', timeout: !!err.timeout, cause: err.cause || '' });
      return { ok: false, error: String(err.message || err), retry: err.retry || 0, status: err.status || 0, ...(typeof err.code === 'string' ? { code: err.code } : {}) };
    }
  };
  ipcMain.on('price:whisper', (_e, text) => void sendWhisper(text));
  // Opens the site so the player passes its check by hand; nothing is typed or clicked for them.
  ipcMain.on('price:open-check', () => {
    void Promise.resolve()
      .then(() => checkWindow.openCheck())
      .then((passed) => passed && shared.trade.forgetFailures())
      .catch((err) => dlog('trade: verificação não abriu', { msg: err.message }));
  });
  ipcMain.on('price:log-unmatched', (_e, list) => {
    if (!Array.isArray(list) || !list.length) return;
    const mods = list.slice(0, 60).map((m) => `${String(m?.id ?? '').slice(0, 24)}: ${String(m?.text ?? '').slice(0, 120)}`);
    dlog('trade: linhas sem id no site', { total: list.length, mods });
  });
  ipcMain.handle('price:leagues', priceCall((force) => shared.trade.leagues(force === true, { retryNetwork: true })));
  ipcMain.handle('price:data', priceCall(() => shared.trade.data({ retryNetwork: true })));
  ipcMain.handle('price:stats-pt', priceCall(() => shared.trade.statsPt({ retryNetwork: true })));
  ipcMain.handle('price:search', priceCall((league, query) => shared.trade.search(String(league), query)));
  ipcMain.handle('price:fetch', priceCall((ids, queryId) => shared.trade.fetchListings(ids, String(queryId))));
  ipcMain.handle('price:travel', priceCall((token) => shared.trade.travelToHideout(token)));
  ipcMain.handle('price:exchange', priceCall((league, query) => shared.trade.exchange(String(league), query)));
  ipcMain.handle('trade:auth-status', priceCall((force) => tradeAuth.status(force === true)));
  ipcMain.handle('trade:auth-login', priceCall(() => tradeAuth.login()));
  ipcMain.handle(
    'trade:auth-logout',
    priceCall(async () => {
      const r = await tradeAuth.logout();
      // Required here: trade-live-ipc already requires this file.
      require('./trade-live-ipc.cjs').pauseLiveForLogout();
      return r;
    }),
  );
  ipcMain.handle('price:ninja', priceCall((league, type, force) => shared.trade.ninja(String(league), String(type), force === true)));
}

Object.assign(exports, { registerTradeIpc, sendWhisper });
