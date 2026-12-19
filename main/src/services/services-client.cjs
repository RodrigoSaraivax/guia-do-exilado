'use strict';
// HTTP client for the Services Worker. The session token lives only in an encrypted cookie of its own partition and is never logged.
const { net, session } = require('electron');
const { dlog } = require('../app/debug-log.cjs');
const { ServiceError, codeOf, bodyOf, TOKEN_RE } = require('./services-model.cjs');

const BASE_URL = 'https://guia-servicos.zahduk.workers.dev';
const TOKEN_PARTITION = 'persist:guia-servicos';
const TOKEN_COOKIE = 'gde_session';
const TIMEOUT_MS = 10_000;
const MAX_REPLY = 64 * 1024;
// The Worker keeps a session for 30 days.
const TOKEN_DAYS = 30;

let token = null;

// This partition never loads a page or sends a request, so the cookie is just encrypted storage.
const tokenSession = () => session.fromPartition(TOKEN_PARTITION);

async function getToken() {
  if (token !== null) return token;
  try {
    const found = await tokenSession().cookies.get({ url: BASE_URL, name: TOKEN_COOKIE });
    const value = found[0]?.value || '';
    token = TOKEN_RE.test(value) ? value : '';
  } catch (err) {
    dlog('serviços: sessão não lida', { msg: String(err?.message || err).slice(0, 80) });
    token = '';
  }
  return token;
}

async function setToken(value) {
  const ses = tokenSession();
  await ses.cookies.set({
    url: BASE_URL,
    name: TOKEN_COOKIE,
    value,
    secure: true,
    httpOnly: true,
    sameSite: 'strict',
    expirationDate: Math.floor(Date.now() / 1000) + TOKEN_DAYS * 24 * 60 * 60,
  });
  await ses.cookies.flushStore();
  token = value;
}

async function clearToken() {
  token = '';
  const ses = tokenSession();
  await ses.clearStorageData();
  await ses.cookies.flushStore().catch(() => {});
}

async function readCapped(res) {
  if (Number(res.headers.get('content-length')) > MAX_REPLY) throw new ServiceError('server');
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_REPLY) {
      void reader.cancel().catch(() => {});
      throw new ServiceError('server');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

// → parsed JSON. Throws ServiceError with a stable code; no network = 'offline'.
async function call(method, path, { body, auth = false } = {}) {
  const headers = { accept: 'application/json' };
  let used = '';
  if (auth) {
    used = await getToken();
    if (!used) throw new ServiceError('login');
    headers.authorization = `Bearer ${used}`;
  }
  // no-store: the app keeps its own short list memo, which a create or delete clears.
  const init = { method, headers, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error', cache: 'no-store' };
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    init.body = bodyOf(body);
  }
  let res;
  let text;
  try {
    res = await net.fetch(BASE_URL + path, init);
    text = await readCapped(res);
  } catch (err) {
    if (err instanceof ServiceError) throw err;
    dlog('serviços: sem resposta', { path: path.split('?')[0], msg: String(err?.message || err).slice(0, 80) });
    throw new ServiceError('offline');
  }
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (res.ok) {
    if (data === null) throw new ServiceError('server');
    return data;
  }
  const code = codeOf(res.status, data);
  // A refused session is gone for good on the server: forget it here too, unless a newer sign-in already replaced it.
  if (auth && code === 'login' && token === used) await clearToken().catch(() => {});
  if (code === 'server') dlog('serviços: erro do servidor', { path: path.split('?')[0], status: res.status });
  throw new ServiceError(code);
}

Object.assign(exports, { BASE_URL, call, getToken, setToken, clearToken });
