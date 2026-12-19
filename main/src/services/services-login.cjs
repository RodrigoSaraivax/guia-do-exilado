'use strict';
// Discord sign-in for Services in an app window: the app never sees the Discord password or token, only our own session token.
const { BrowserWindow, session, shell } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { tr } = require('../app/lang.cjs');
const client = require('./services-client.cjs');
const { ServiceError, makeVerifier, challengeOf, doneState, cleanClaim } = require('./services-model.cjs');

const LOGIN_PARTITION = 'persist:guia-servicos-login';
const BASE_HOST = new URL(client.BASE_URL).host;
const LOGIN_HOSTS = [/(^|\.)discord\.com$/i, /(^|\.)discordapp\.com$/i];
// The Worker only finishes a login in the window holding this cookie, so a start link sent to someone else is useless.
const VERIFIER_COOKIE = 'gde_v';
const VERIFIER_COOKIE_S = 15 * 60;

let loginWin = null;
let loginDone = null;

function isLoginHost(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (u.host === BASE_HOST || LOGIN_HOSTS.some((re) => re.test(u.hostname)));
  } catch {
    return false;
  }
}

// The app-wide navigation guard skips this window: it keeps to our Worker and Discord on its own.
const isLoginContents = (wc) => !!loginWin && !loginWin.isDestroyed() && loginWin.webContents === wc;

function loginSession() {
  const ses = session.fromPartition(LOGIN_PARTITION);
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  return ses;
}

function setVerifierCookie(ses, verifier) {
  return ses.cookies.set({
    url: `${client.BASE_URL}/oauth`,
    name: VERIFIER_COOKIE,
    value: verifier,
    path: '/oauth',
    secure: true,
    httpOnly: true,
    sameSite: 'lax',
    expirationDate: Math.floor(Date.now() / 1000) + VERIFIER_COOKIE_S,
  });
}

function openOutside(url) {
  if (/^https:/i.test(url)) void shell.openExternal(url);
}

// → { token, user } after the player finishes on Discord; ServiceError('cancelled') when the window is closed first.
function login() {
  if (loginWin && !loginWin.isDestroyed()) {
    loginWin.show();
    loginWin.focus();
    return loginDone;
  }
  // The window is gone while the claim is still answering; a second window would race the token it saves.
  if (loginDone) return loginDone;
  const verifier = makeVerifier();
  const ses = loginSession();
  const parent = shared.mainWin && !shared.mainWin.isDestroyed() ? shared.mainWin : undefined;
  const win = new BrowserWindow({
    width: 560,
    height: 820,
    parent,
    backgroundColor: '#181613',
    title: tr('Entrar com o Discord', 'Sign in with Discord'),
    autoHideMenuBar: true,
    webPreferences: { session: ses, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  loginWin = win;
  win.removeMenu();
  let state = '';
  const check = (url) => {
    const s = doneState(url, client.BASE_URL);
    if (!s || state) return;
    state = s;
    if (!win.isDestroyed()) win.close();
  };
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isLoginHost(url)) void win.loadURL(url);
    else openOutside(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (ev, url) => {
    if (isLoginHost(url)) return check(url);
    ev.preventDefault();
    openOutside(url);
  });
  win.webContents.on('will-redirect', (ev, url) => {
    if (isLoginHost(url)) return check(url);
    ev.preventDefault();
    dlog('serviços login: redirecionamento bloqueado');
  });
  win.webContents.on('did-navigate', (_ev, url) => check(url));
  const done = new Promise((resolve, reject) => {
    win.on('closed', () => {
      loginWin = null;
      if (!state) return reject(new ServiceError('cancelled'));
      client
        .call('POST', '/oauth/claim', { body: { state, verifier } })
        .then(async (reply) => {
          const claim = cleanClaim(reply);
          await client.setToken(claim.token);
          dlog('serviços login: entrou');
          resolve(claim);
        })
        .catch(reject);
    });
  });
  loginDone = done;
  const settle = () => {
    if (loginDone === done) loginDone = null;
  };
  done.then(settle, settle);
  const startUrl = `${client.BASE_URL}/oauth/start?challenge=${encodeURIComponent(challengeOf(verifier))}`;
  setVerifierCookie(ses, verifier)
    .then(() => (win.isDestroyed() ? null : win.loadURL(startUrl).catch(() => {})))
    .catch((err) => {
      dlog('serviços login: cookie não gravado', { msg: String(err?.message || err).slice(0, 80) });
      if (!win.isDestroyed()) win.close();
    });
  return loginDone;
}

async function logout() {
  if (loginWin && !loginWin.isDestroyed()) loginWin.close();
  try {
    if (await client.getToken()) await client.call('POST', '/v1/logout', { auth: true });
  } catch (err) {
    dlog('serviços: saída sem resposta do servidor', { code: err?.code || '' });
  }
  await client.clearToken();
  await loginSession().clearStorageData();
  dlog('serviços login: saiu');
}

Object.assign(exports, { login, logout, isLoginContents });
