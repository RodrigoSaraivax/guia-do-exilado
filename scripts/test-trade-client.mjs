// Usage: npm run test:trade-client
// Trade client: boot timeout retry, fail-cache, network error logs (no cookies).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import Module from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const MAIN = path.join(ROOT, 'main', 'src');

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-trade-'));
const logs = [];
const fetches = [];
let fetchImpl = async () => {
  throw new Error('fetch not stubbed');
};
let online = true;

const fakeSession = {
  fetch: (url, init) => fetchImpl(url, init),
  getUserAgent: () => 'Mozilla/5.0 Test',
  webRequest: { onHeadersReceived: () => {} },
  setPermissionRequestHandler: () => {},
  setPermissionCheckHandler: () => {},
};

const electron = {
  app: {
    getPath: () => userData,
    getVersion: () => '0.0.0-test',
    userAgentFallback: 'Mozilla/5.0 Test Electron/0 guia-do-exilado/0',
  },
  net: {
    fetch: (url, init) => fetchImpl(url, init),
    isOnline: () => online,
  },
  session: {
    defaultSession: fakeSession,
    fromPartition: () => fakeSession,
  },
};

function stub(rel, extras = {}) {
  const filename = path.join(MAIN, rel);
  require.cache[filename] = {
    id: filename,
    filename,
    loaded: true,
    exports: extras,
  };
}

stub('trade/trade-auth.cjs', {
  canSign: async () => false,
  authSession: () => fakeSession,
  markExpired: () => {},
  markMaybeExpired: () => {},
});
stub('trade/trade-check-window.cjs', {
  siteSession: () => fakeSession,
  siteUserAgent: () => 'Mozilla/5.0 Test',
});
stub('app/debug-log.cjs', {
  dlog: (...args) => logs.push(args),
  logUrl: (url) => String(url),
});

const electronPath = require.resolve('electron');
require.cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: electron };

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return electron;
  return origLoad.apply(this, arguments);
};

const { TradeClient, TradeError } = require('../main/src/trade/trade.cjs');
Module._load = origLoad;

let errors = 0;
let checked = 0;
const test = async (name, fn) => {
  checked++;
  logs.length = 0;
  fetches.length = 0;
  online = true;
  fetchImpl = async () => {
    throw new Error('fetch not stubbed');
  };
  try {
    fs.rmSync(path.join(userData, 'price-data'), { recursive: true, force: true });
    await fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${String(err && err.stack ? err.stack : err).split('\n').join('\n  ')}`);
  }
};

function timeoutError() {
  const err = new Error('The operation was aborted due to timeout');
  err.name = 'TimeoutError';
  err.code = 'ABORT_ERR';
  return err;
}

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ 'content-type': 'application/json' }),
    text: async () => JSON.stringify(body),
  };
}

function sitePayload(url) {
  const u = String(url);
  if (u.includes('/data/leagues')) return { result: [{ id: 'Standard', text: 'Standard' }] };
  if (u.includes('index-state')) return { economyLeagues: [{ name: 'Standard', indexed: true, hardcore: false }] };
  if (u.includes('/data/stats')) return { result: [{ id: 'explicit', entries: [] }] };
  if (u.includes('/data/items')) return { result: [{ id: 'x', entries: [] }] };
  if (u.includes('/data/static')) return { result: [{ id: 'Currency', entries: [] }] };
  if (u.includes('/overview')) return { items: [], lines: [], core: { primary: 'divine', rates: {} } };
  return { result: [] };
}

function client() {
  const c = new TradeClient((...args) => logs.push(args));
  c.hasLogin = async () => false;
  return c;
}

function logText() {
  return logs.map((a) => a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')).join('\n');
}

await test('falha de rede registra URL, código e causa, sem cookie', async () => {
  fetchImpl = async (url) => {
    fetches.push(String(url));
    const err = timeoutError();
    err.cause = { code: 'UND_ERR_CONNECT_TIMEOUT', message: 'Connect Timeout Error' };
    throw err;
  };
  const c = client();
  const err = await c.http('https://pathofexile2.com/api/trade/data/stats', { forceAnonymous: true }).then(
    () => null,
    (e) => e,
  );
  assert.equal(err instanceof TradeError, true);
  assert.equal(err.network, true);
  assert.match(String(err.detail), /timeout/i);
  const text = logText();
  assert.match(text, /pathofexile2\.com\/api\/trade\/data\/stats/);
  assert.match(text, /TimeoutError|ABORT_ERR|timeout/i);
  assert.doesNotMatch(text, /POESESSID/i);
  assert.doesNotMatch(text, /cf_clearance/i);
});

await test('depois de timeout, data() de consulta manual tenta a rede de novo', async () => {
  let n = 0;
  fetchImpl = async (url) => {
    fetches.push(String(url));
    n++;
    if (n <= 3) throw timeoutError();
    return jsonResponse(sitePayload(url));
  };
  const c = client();
  const first = await c.data().then(
    () => null,
    (e) => e,
  );
  assert.ok(first, 'a primeira carga falha no timeout');
  const afterFail = fetches.length;
  assert.ok(afterFail >= 3, 'a primeira carga dispara os três JSON do site');
  const data = await c.data({ retryNetwork: true });
  assert.ok(data && data.stats, 'a consulta manual recebe os dados');
  assert.ok(fetches.length > afterFail, 'a consulta manual não fica presa no cache de falha');
});

await test('cache de falha de rede não bloqueia 3 minutos uma nova carga', async () => {
  fetchImpl = async (url) => {
    fetches.push(String(url));
    throw timeoutError();
  };
  const c = client();
  const timedOut = await c.data().then(
    () => null,
    (e) => e,
  );
  assert.ok(timedOut, 'a primeira carga falha no timeout');
  const first = fetches.length;
  const realNow = Date.now;
  Date.now = () => realNow() + 16_000;
  try {
    fetchImpl = async (url) => {
      fetches.push(String(url));
      return jsonResponse(sitePayload(url));
    };
    const data = await c.data();
    assert.ok(data && data.stats);
    assert.ok(fetches.length > first);
  } finally {
    Date.now = realNow;
  }
});

await test('falha HTTP 403 continua no cache longo (não martela o site)', async () => {
  fetchImpl = async (url) => {
    fetches.push(String(url));
    return jsonResponse({ error: { message: 'forbidden' } }, 403);
  };
  const c = client();
  const firstErr = await c.data().then(
    () => null,
    (e) => e,
  );
  assert.ok(firstErr, '403 falha a carga');
  const first = fetches.length;
  const secondErr = await c.data().then(
    () => null,
    (e) => e,
  );
  assert.ok(secondErr, '403 recente continua falhando pelo cache');
  assert.equal(fetches.length, first, '403 recente não dispara outro pedido');
});

await test('leagues() de consulta manual tenta de novo depois de timeout', async () => {
  let fail = true;
  fetchImpl = async (url) => {
    fetches.push(String(url));
    if (fail) throw timeoutError();
    return jsonResponse(sitePayload(url));
  };
  const c = client();
  const first = await c.leagues().then(
    () => null,
    (e) => e,
  );
  assert.ok(first, 'a lista de ligas falha no timeout');
  fail = false;
  const before = fetches.length;
  const r = await c.leagues(false, { retryNetwork: true });
  assert.ok(r.list.length);
  assert.ok(fetches.length > before);
});

await test('warmUp espera a rede e retenta depois de timeout', async () => {
  online = false;
  let n = 0;
  fetchImpl = async (url) => {
    fetches.push(String(url));
    n++;
    if (n <= 6) throw timeoutError();
    return jsonResponse(sitePayload(url));
  };
  const c = client();
  const started = Date.now();
  const warming = c.warmUp('Standard', false);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(fetches.length, 0, 'sem rede o preload não dispara');
  online = true;
  await warming;
  assert.ok(fetches.length > 0, 'quando a rede volta o preload dispara');
  assert.ok(Date.now() - started < 20_000, 'o retry do aquecimento não espera o cache de 3 min');
  const data = await c.data();
  assert.ok(data && data.stats, 'depois do retry os dados ficam em memória');
});

await test('IPC de preço pede retry de rede em data/leagues', async () => {
  const ipc = fs.readFileSync(path.join(MAIN, 'trade', 'trade-ipc.cjs'), 'utf8');
  assert.match(ipc, /price:data[\s\S]*retryNetwork:\s*true/);
  assert.match(ipc, /price:leagues[\s\S]*retryNetwork:\s*true/);
  assert.match(ipc, /err\.url/);
});

await test('build Linux gera AppImage e pasta descompactada', async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const targets = (pkg.build.linux.target || []).map((t) => (typeof t === 'string' ? t : t.target));
  assert.ok(targets.includes('AppImage'));
  assert.ok(targets.includes('dir'), 'linux-unpacked precisa sair no dist:linux');
  assert.match(pkg.scripts['dist:linux'], /dir/);
});

console.log(errors ? `\n${errors} de ${checked} testes falharam.` : `trade client: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
