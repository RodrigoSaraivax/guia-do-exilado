'use strict';
// Signed-out trade requests share the default session with this window: the player passes the Cloudflare check here.
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { tr } = require('../app/lang.cjs');
const { SITE, SITE_HOST_RE } = require('./trade-site.cjs');

const SITE_HOSTS = [SITE_HOST_RE, /^challenges\.cloudflare\.com$/i];
// Answers signed out, so the window sees data once the check passes.
const CHECK_PATH = '/api/trade/data/static';
const POLL_MS = 1000;
const CHECK_TIMEOUT_MS = 5 * 60 * 1000;

let configured = false;
let checkWin = null;
let checkDone = null;

function siteSession() {
  const { session } = require('electron');
  const ses = session.defaultSession;
  if (!configured) {
    configured = true;
    // Cloudflare marks its cookies as Partitioned and fetch has no partition key, so drop it (trade site only).
    ses.webRequest.onHeadersReceived({ urls: ['https://pathofexile2.com/*', 'https://*.pathofexile2.com/*', 'https://*.pathofexile.com/*'] }, (details, next) => {
      const headers = details.responseHeaders || {};
      for (const name of Object.keys(headers)) {
        if (name.toLowerCase() !== 'set-cookie') continue;
        headers[name] = headers[name].map((c) => c.split(';').filter((p) => p.trim().toLowerCase() !== 'partitioned').join(';'));
      }
      next({ responseHeaders: headers });
    });
  }
  return ses;
}

// The window keeps the session's own user agent; Cloudflare ties its pass to it, so requests send the same one.
function siteUserAgent() {
  return siteSession().getUserAgent();
}

// Only the check page and Cloudflare's own pages: no login here, so the site session never lands in the default session.
function isSiteUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !SITE_HOSTS.some((re) => re.test(u.hostname))) return false;
    return /cloudflare\.com$/i.test(u.hostname) || u.pathname === CHECK_PATH || u.pathname.startsWith('/cdn-cgi/');
  } catch {
    return false;
  }
}

let permsSet = false;

// The default session also serves the app's own pages, so only the check window is refused.
function denyPermissions(ses) {
  if (permsSet) return;
  permsSet = true;
  ses.setPermissionRequestHandler((wc, _perm, cb) => cb(!isCheckContents(wc)));
  ses.setPermissionCheckHandler((wc) => !isCheckContents(wc));
}

function isCheckContents(wc) {
  return !!checkWin && !checkWin.isDestroyed() && checkWin.webContents === wc;
}

async function showsJson(win) {
  if (win.isDestroyed()) return false;
  try {
    return (await win.webContents.executeJavaScript(`document.contentType === 'application/json' || /^\\s*[{[]/.test(document.body ? document.body.innerText : '')`, true)) === true;
  } catch {
    return false;
  }
}

// Resolves true once the site answers with data (check passed), false if the player closes the window or time runs out.
function openCheck() {
  if (checkWin && !checkWin.isDestroyed()) {
    checkWin.show();
    checkWin.focus();
    return checkDone;
  }
  const { BrowserWindow } = require('electron');
  const ses = siteSession();
  const parent = shared.mainWin && !shared.mainWin.isDestroyed() ? shared.mainWin : undefined;
  const win = new BrowserWindow({
    width: 900,
    height: 700,
    parent,
    backgroundColor: '#181613',
    title: tr('Verificação do site de trade', 'Trade site check'),
    autoHideMenuBar: true,
    webPreferences: { session: ses, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  checkWin = win;
  win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const guard = (ev, url) => {
    if (!isSiteUrl(url)) ev.preventDefault();
  };
  win.webContents.on('will-navigate', guard);
  win.webContents.on('will-redirect', guard);
  win.webContents.on('will-frame-navigate', (ev) => guard(ev, ev.url));
  denyPermissions(ses);
  let passed = false;
  const started = Date.now();
  const timer = setInterval(async () => {
    if (win.isDestroyed()) return clearInterval(timer);
    if (await showsJson(win)) {
      passed = true;
      clearInterval(timer);
      dlog('trade: verificação do site passou');
      if (!win.isDestroyed()) win.close();
    } else if (Date.now() - started > CHECK_TIMEOUT_MS) {
      clearInterval(timer);
      if (!win.isDestroyed()) win.close();
    }
  }, POLL_MS);
  checkDone = new Promise((resolve) => {
    win.on('closed', () => {
      clearInterval(timer);
      checkWin = null;
      resolve(passed);
    });
  });
  void win.loadURL(SITE + CHECK_PATH).catch(() => {});
  dlog('trade: janela de verificação aberta');
  return checkDone;
}

Object.assign(exports, { siteSession, siteUserAgent, openCheck, isCheckContents, isSiteUrl });
