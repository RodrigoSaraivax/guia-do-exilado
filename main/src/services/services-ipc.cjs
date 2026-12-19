'use strict';
// Services tab wiring. Nothing runs in the background: every call comes from the open tab.
// A request whisper is one player click: the game is brought to the front (as Unções do) and one chat line is sent.
// The copy button only fills the clipboard.
const { ipcMain, clipboard } = require('electron');
const { dlog } = require('../app/debug-log.cjs');
const { getLang } = require('../app/lang.cjs');
const { gameWindowExists } = require('../app/win32.cjs');
const { sendWhisper } = require('../trade/trade-ipc.cjs');
const { bringGame } = require('../anoints/anoints-ipc.cjs');
const client = require('./services-client.cjs');
const servicesLogin = require('./services-login.cjs');
const m = require('./services-model.cjs');

const LIST_TTL_MS = 60_000;
// League × kind (service, sell).
const MAX_CACHED_LISTS = 12;
// A second click on the same service within this time does not record a new request.
const RECORD_AGAIN_MS = 60 * 60 * 1000;

const listCache = new Map();
const recorded = new Map();

const loggedOut = () => ({ loggedIn: false, user: null, links: [], services: [], rep: null, verifyUrl: null });

async function listServices(league, kind, force) {
  const name = m.needLeague(league);
  const k = m.needKind(kind);
  const key = `${k}|${name}`;
  if (force) listCache.delete(key);
  const hit = listCache.get(key);
  if (hit && Date.now() - hit.at < LIST_TTL_MS) return hit.data;
  const reply = m.cleanServices(await client.call('GET', `/v1/services?league=${encodeURIComponent(name)}&kind=${k}`));
  const data = { ...reply, services: reply.services.filter((s) => s.kind === k) };
  listCache.delete(key);
  listCache.set(key, { at: Date.now(), data });
  while (listCache.size > MAX_CACHED_LISTS) listCache.delete(listCache.keys().next().value);
  return data;
}

async function me() {
  if (!(await client.getToken())) return loggedOut();
  try {
    return m.cleanMe(await client.call('GET', '/v1/me', { auth: true }));
  } catch (err) {
    if (err?.code === 'login') return loggedOut();
    throw err;
  }
}

function findService(id) {
  for (const { data } of listCache.values()) {
    const s = data.services.find((x) => x.id === id);
    if (s) return s;
  }
  return null;
}

// Never throws: a refused, offline or slow server must not stop the whisper.
async function recordRequest(service, qty) {
  try {
    if (!(await client.getToken())) return false;
    const last = recorded.get(service.id) || 0;
    if (Date.now() - last < RECORD_AGAIN_MS) return true;
    const body = qty ? { serviceId: service.id, qty } : { serviceId: service.id };
    await client.call('POST', '/v1/requests', { body, auth: true });
    recorded.set(service.id, Date.now());
    return true;
  } catch (err) {
    dlog('serviços: pedido não anotado', { code: err?.code || '' });
    return false;
  }
}

async function request(serviceId, mode, qty) {
  const service = findService(m.needId(serviceId));
  if (!service) throw new m.ServiceError('not_found');
  const dealQty = m.needDealQty(service, qty);
  const whisper = m.whisperFor(service, getLang(), dealQty);
  if (!whisper) throw new m.ServiceError('bad_input');
  if (mode === 'copy') {
    clipboard.writeText(whisper);
    return { sent: false, copied: true, recorded: await recordRequest(service, dealQty) };
  }
  if (gameWindowExists() === false) throw new m.ServiceError('focus');
  if (!(await bringGame())) throw new m.ServiceError('failed');
  const sent = await sendWhisper(whisper);
  if (sent === 'busy') throw new m.ServiceError('busy');
  if (sent === 'failed') throw new m.ServiceError('failed');
  return { sent: true, copied: false, recorded: await recordRequest(service, dealQty) };
}

async function myRequests() {
  return m.cleanRequests(await client.call('GET', '/v1/requests', { auth: true }));
}

// Each answer: { ok, data } or { ok: false, code, error } with the text already in the interface language.
const call = (fn) => async (_e, ...args) => {
  try {
    return { ok: true, data: await fn(...args) };
  } catch (err) {
    const code = err instanceof m.ServiceError ? err.code : 'server';
    if (!(err instanceof m.ServiceError)) dlog('serviços: erro', { msg: String(err?.message || err).slice(0, 120) });
    return { ok: false, code, error: m.errorText(code) };
  }
};

function registerServicesIpc() {
  ipcMain.handle('services:list', call((league, kind, force) => listServices(league, kind, force === true)));
  ipcMain.handle('services:me', call(() => me()));
  ipcMain.handle('services:login', call(async () => {
    await servicesLogin.login();
    return me();
  }));
  ipcMain.handle('services:logout', call(async () => {
    await servicesLogin.logout();
    recorded.clear();
    // The server took this user's ads down.
    listCache.clear();
    return loggedOut();
  }));
  ipcMain.handle('services:add-link', call(async (character, account, league) => {
    await client.call('POST', '/v1/links', { body: m.validateLink(character, account, league), auth: true });
    // A new league moves the character's services with it.
    listCache.clear();
    return me();
  }));
  ipcMain.handle('services:remove-link', call(async (id) => {
    await client.call('DELETE', `/v1/links/${m.needId(id)}`, { auth: true });
    listCache.clear();
    return me();
  }));
  ipcMain.handle('services:create', call(async (input) => {
    await client.call('POST', '/v1/services', { body: m.validateService(input), auth: true });
    listCache.clear();
    return me();
  }));
  ipcMain.handle('services:remove', call(async (id) => {
    await client.call('DELETE', `/v1/services/${m.needId(id)}`, { auth: true });
    listCache.clear();
    return me();
  }));
  ipcMain.handle('services:renew', call(async (id) => {
    await client.call('POST', `/v1/services/${m.needId(id)}/renew`, { auth: true });
    listCache.clear();
    return me();
  }));
  ipcMain.handle('services:request', call((serviceId, mode, qty) => request(serviceId, mode === 'copy' ? 'copy' : 'whisper', qty)));
  ipcMain.handle('services:requests', call(() => myRequests()));
  ipcMain.handle('services:vouch', call(async (requestId, stars, text) => {
    await client.call('POST', '/v1/vouches', { body: m.validateVouch(requestId, stars, text), auth: true });
    listCache.clear();
    return myRequests();
  }));
}

Object.assign(exports, { registerServicesIpc, isLoginContents: servicesLogin.isLoginContents });
