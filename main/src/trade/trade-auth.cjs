'use strict';
// The app never sees the password; the session cookie only goes to the official trade site and is DPAPI-encrypted on disk.
const { BrowserWindow, session, shell } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog, logUrl } = require('../app/debug-log.cjs');
const { tr } = require('../app/lang.cjs');
const { SITE, API, SITE_HOST_RE, LEGACY_SITE } = require('./trade-site.cjs');

const PARTITION = 'persist:ggg-trade';
// Anything else goes to the system browser. A sign-in that leaves this window midway breaks (the provider's cookie stays here),
// so the whole Steam and Microsoft/Xbox flows are allowed.
const LOGIN_HOSTS = [
  SITE_HOST_RE,
  /(^|\.)pathofexile\.com$/i,
  /(^|\.)steamcommunity\.com$/i,
  /(^|\.)steampowered\.com$/i,
  /^(login|account|signup)\.live\.com$/i,
  /^login\.microsoftonline\.com$/i,
  /^login\.microsoft\.com$/i,
  /^account\.microsoft\.com$/i,
  /(^|\.)xboxlive\.com$/i,
  /^account\.xbox\.com$/i,
];
const STATUS_TTL_MS = 5 * 60 * 1000;
const UNKNOWN_TTL_MS = 60 * 1000;
// Renewed whenever the site sends it again.
const KEEP_SESSION_S = 90 * 24 * 60 * 60;

let configured = false;
let loginWin = null;
let loginDone = null;
let state = { loggedIn: false, account: '', checkedAt: 0 };
// Set when the trade site refused the cookie; cleared only when the site confirms the login again.
let expired = false;

function authSession() {
  const ses = session.fromPartition(PARTITION);
  if (!configured) {
    configured = true;
    // Default user agent: changing it makes Cloudflare loop on its check.
    // Cloudflare marks cookies as Partitioned and fetch has no partition key, so drop it.
    ses.webRequest.onHeadersReceived((details, next) => {
      const headers = details.responseHeaders || {};
      for (const name of Object.keys(headers)) {
        if (name.toLowerCase() !== 'set-cookie') continue;
        headers[name] = headers[name].map((c) => c.split(';').filter((p) => p.trim().toLowerCase() !== 'partitioned').join(';'));
      }
      next({ responseHeaders: headers });
    });
    ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    // The session cookie has no expiry, so Chromium would drop it on close; keep it until sign-out or a 401.
    // The old domain too: the author's filter pages still live there and sign in on their own.
    ses.cookies.on('changed', (_ev, cookie, _cause, removed) => {
      if (removed || !cookie.session || cookie.name !== 'POESESSID' || !siteOf(cookie)) return;
      writeCookie(ses, cookie, Math.floor(Date.now() / 1000) + KEEP_SESSION_S).catch((err) =>
        dlog('trade login: sessão não guardada', { msg: err.message }),
      );
    });
    void resealSession(ses);
  }
  return ses;
}

const LEGACY_HOST_RE = /(^|\.)pathofexile\.com$/i;

// Only the two official sites; the address the cookie is written for follows its own domain.
function siteOf(cookie) {
  const domain = cookie.domain || '';
  if (SITE_HOST_RE.test(domain)) return SITE;
  if (LEGACY_HOST_RE.test(domain)) return LEGACY_SITE;
  return '';
}

async function writeCookie(ses, cookie, expirationDate) {
  await ses.cookies.set({
    url: siteOf(cookie),
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain,
    path: cookie.path,
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    sameSite: cookie.sameSite,
    expirationDate,
  });
  await ses.cookies.flushStore();
}

// Sessions saved before cookie encryption sit on disk as plain text: write the cookie once more, encrypted.
async function resealSession(ses) {
  try {
    for (const url of [SITE, LEGACY_SITE]) {
      const cookie = (await ses.cookies.get({ url, name: 'POESESSID' })).find((c) => !c.session && siteOf(c));
      if (cookie) await writeCookie(ses, cookie, cookie.expirationDate);
    }
  } catch (err) {
    dlog('trade login: sessão não regravada', { msg: err.message });
  }
}

function openOutside(url) {
  if (/^(https|steam):/i.test(url)) void shell.openExternal(url);
  dlog('trade login: aberto fora da janela', { url: logUrl(url) });
}

function isLoginHost(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && LOGIN_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

// Only it and the site check window may leave the app's own pages (main.cjs blocks every other one); both have their own guard.
function isLoginContents(wc) {
  if (require('./trade-check-window.cjs').isCheckContents(wc)) return true;
  return !!loginWin && !loginWin.isDestroyed() && loginWin.webContents === wc;
}

async function hasSiteCookie() {
  const list = await authSession().cookies.get({ url: SITE, name: 'POESESSID' });
  return list.length > 0;
}

// A refused session is tried again after a while (a one-off 403 must not drop the login for good).
const EXPIRED_RETRY_MS = 5 * 60 * 1000;
let expiredAt = 0;

async function canSign() {
  if (expired && Date.now() - expiredAt > EXPIRED_RETRY_MS) expired = false;
  return !expired && (await hasSiteCookie());
}

// The ignore list answers only signed in (checked 18/12/2026): 200 = signed in, 401 = not; anything else (Cloudflare 403, site down) = null, last state kept.
async function askSite() {
  const trade = shared.trade;
  if (trade && !trade.beginAuthCheck()) {
    dlog('trade login: estado adiado pelo limite do site');
    return null;
  }
  const ses = authSession();
  const res = await ses.fetch(`${API}/ignore`, {
    credentials: 'include',
    redirect: 'manual',
    headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    signal: AbortSignal.timeout(10_000),
  });
  trade?.endAuthCheck(res);
  if (res.status === 401 || (res.status >= 300 && res.status < 400)) return { loggedIn: false, account: '' };
  if (res.status !== 200) {
    dlog('trade login: estado desconhecido', { status: res.status });
    return null;
  }
  // The new site shows the account name only through its own token, so the app just says "signed in".
  return { loggedIn: true, account: '' };
}

function publicState() {
  return { loggedIn: state.loggedIn, account: state.account };
}

// An unknown answer is kept for a short while only, so the next screen asks again soon but not every time.
const unknownCheckedAt = () => Date.now() - STATUS_TTL_MS + UNKNOWN_TTL_MS;

async function status(force = false) {
  if (!force && state.checkedAt && Date.now() - state.checkedAt < STATUS_TTL_MS) return publicState();
  try {
    if (!(await hasSiteCookie())) {
      state = { loggedIn: false, account: '', checkedAt: Date.now() };
    } else {
      const site = await askSite();
      if (site?.loggedIn) expired = false;
      state = site ? { ...site, checkedAt: Date.now() } : { ...state, checkedAt: unknownCheckedAt() };
    }
  } catch (err) {
    dlog('trade login: estado sem resposta', { msg: err.message });
    state = { ...state, checkedAt: unknownCheckedAt() };
  }
  if (expired) state = { ...state, loggedIn: false, account: '' };
  return publicState();
}

function markMaybeExpired() {
  if (state.loggedIn) state = { ...state, checkedAt: 0 };
}

function markExpired() {
  if (!expired) dlog('trade login: sessão recusada pelo site');
  expired = true;
  expiredAt = Date.now();
  state = { loggedIn: false, account: '', checkedAt: Date.now() };
}

function login() {
  if (loginWin && !loginWin.isDestroyed()) {
    loginWin.show();
    loginWin.focus();
    return loginDone;
  }
  authSession();
  const parent = shared.mainWin && !shared.mainWin.isDestroyed() ? shared.mainWin : undefined;
  const win = new BrowserWindow({
    width: 980,
    height: 760,
    parent,
    backgroundColor: '#181613',
    title: tr('Entrar no site de trade', 'Sign in to the trade site'),
    autoHideMenuBar: true,
    webPreferences: {
      partition: PARTITION,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // No preload: the site gets nothing from the app.
    },
  });
  loginWin = win;
  win.removeMenu();
  // Login popups (Steam, Google...) stay in this window; other sites open in the system browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isLoginHost(url)) void win.loadURL(url);
    else openOutside(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (ev, url) => {
    if (isLoginHost(url)) return;
    ev.preventDefault();
    openOutside(url);
  });
  // Server redirects are not blocked (a sign-in may pass through a host not listed yet), only noted, host alone.
  win.webContents.on('will-redirect', (_ev, url) => {
    if (isLoginHost(url)) return;
    let host = '';
    try {
      host = new URL(url).hostname;
    } catch {
      host = '?';
    }
    dlog('trade login: redirecionado para site fora da lista', { host });
  });
  win.webContents.on('did-fail-load', (_ev, code, desc, url, isMain) => {
    if (isMain && code !== -3) dlog('trade login: página não abriu', { code, desc, url: logUrl(url) });
  });
  win.webContents.on('did-navigate', async (_ev, url) => {
    let u;
    try {
      u = new URL(url);
    } catch {
      return;
    }
    if (!SITE_HOST_RE.test(u.hostname) || /^\/login/i.test(u.pathname)) return;
    if (/^\/my-account/i.test(u.pathname)) {
      expired = false;
      state = { loggedIn: true, account: state.account, checkedAt: 0 };
    }
    const now = await status(true);
    if (now.loggedIn && !win.isDestroyed()) win.close();
  });
  loginDone = new Promise((resolve) => {
    win.on('closed', async () => {
      loginWin = null;
      resolve(await status(true));
    });
  });
  void win.loadURL(`${SITE}/login`);
  dlog('trade login: janela aberta');
  return loginDone;
}

async function logout() {
  if (loginWin && !loginWin.isDestroyed()) loginWin.close();
  const ses = authSession();
  await ses.clearStorageData();
  await ses.clearCache();
  state = { loggedIn: false, account: '', checkedAt: Date.now() };
  expired = false;
  dlog('trade login: saiu');
  return publicState();
}

Object.assign(exports, { authSession, status, login, logout, canSign, markMaybeExpired, markExpired, isLoginContents });
