// Usage: npm run test:security
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { PobTrust, READ_ONLY_METHODS } = require('../main/src/pob/pob-trust.cjs');
const { PobWorker } = require('../main/src/pob/pob-worker.cjs');
const { isAllowedNavigation, isTrustedSender, sanitizeConfig, sanitizeStoredConfig, isValidGameTitle, stripTestEnv, redactSecrets, assertLiveSocketUrl, liveCookieHeader} = require('../main/src/app/security.cjs');
const { matchGame, setExtraTitle } = require('../main/src/app/win32.cjs');

let checked = 0;
let errors = 0;
let pending = Promise.resolve();
const test = (name, fn) => {
  checked++;
  const fail = (err) => {
    errors++;
    console.error(`FALHOU: ${name}\n  ${err.message}`);
  };
  try {
    const r = fn();
    if (r && typeof r.then === 'function') pending = pending.then(() => r.catch(fail));
  } catch (err) {
    fail(err);
  }
};

const RENDERER = path.join('C:\\', 'App', 'resources', 'app.asar', 'dist', 'guia-do-exilado', 'browser');
const rel = { packaged: true, rendererDir: RENDERER };
const dev = { packaged: false, rendererDir: RENDERER };
const fileUrl = (p) => pathToFileURL(p).toString();

// --- navigation ---
test('release: gde:// pages are allowed', () => {
  assert.equal(isAllowedNavigation('gde://overlay/index.html#/hud', rel), true);
  assert.equal(isAllowedNavigation('gde://item/index.html#/item', rel), true);
});
test('release: the built renderer folder is allowed', () => {
  assert.equal(isAllowedNavigation(fileUrl(path.join(RENDERER, 'index.html')) + '#/campanha', rel), true);
});
test('release: other files are refused', () => {
  assert.equal(isAllowedNavigation(fileUrl(path.join('C:\\', 'Users', 'x', 'Downloads', 'evil.html')), rel), false);
  assert.equal(isAllowedNavigation(fileUrl(RENDERER + '-evil\\index.html'), rel), false);
  assert.equal(isAllowedNavigation(fileUrl(path.join(RENDERER, '..', '..', 'evil.html')), rel), false);
});
test('release: local web servers, data: and the web are refused', () => {
  for (const url of ['http://localhost:4300/', 'http://127.0.0.1:47631/', 'http://[::1]:9999/', 'data:text/html,<script>1</script>', 'https://www.pathofexile.com/', 'javascript:alert(1)', 'not a url']) {
    assert.equal(isAllowedNavigation(url, rel), false, url);
  }
});
test('dev: the Angular dev server still works', () => {
  assert.equal(isAllowedNavigation('http://localhost:4300/#/campanha', dev), true);
  assert.equal(isAllowedNavigation('https://evil.example/', dev), false);
});

// --- test switches ---
test('release drops every test switch', () => {
  const env = { GDE_USER_DATA: 'x', GDE_FAKE_LIVE: '1', GDE_FAKE_VERSION: '0.1', GDE_FAKE_ELEVATED: '1', GDE_SNAPSHOT_DIR: 'x', GDE_SNAPSHOT_PRICE: '1', gde_snapshot_dir: 'x', Gde_Fake_Live: '1', PATH: 'keep' };
  stripTestEnv(env);
  assert.deepEqual(env, { PATH: 'keep' });
});

// --- secrets in logs ---
const SID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
test('cookie values are removed from log lines', () => {
  const lines = [
    `Cookie: POESESSID=${SID}; cf_clearance=abc.def-123`,
    `{"headers":{"cookie":"POESESSID=${SID}"}}`,
    `erro {"msg":"POESESSID=${SID} recusado"}`,
    `{"POESESSID":"${SID}"}`,
    `set-cookie: POESESSID=${SID}; path=/; secure`,
  ];
  for (const line of lines) {
    const out = redactSecrets(line);
    assert.ok(!out.includes(SID), out);
    assert.ok(!out.includes('abc.def-123'), out);
  }
});
test('signed tokens are removed', () => {
  const token = 'eyJhbGciOiJIUzI1NiJ9.' + 'x'.repeat(60);
  assert.ok(!redactSecrets(`{"hideout_token":"${token}"}`).includes(token));
  assert.ok(!redactSecrets(`GET /api/trade2/fetch/${token}?query=abc`).includes(token));
  assert.ok(!redactSecrets(`GET /api/trade/fetch/${token}?query=abc`).includes(token));
});
test('ordinary log lines are untouched', () => {
  const line = '{"path":"/api/trade2/search/poe2","ms":120,"status":200,"signed":true}';
  assert.equal(redactSecrets(line), line);
  assert.equal(redactSecrets('trade login: saiu {"site":true}'), 'trade login: saiu {"site":true}');
});

// --- live search socket ---
test('the socket only opens to the official live search', () => {
  assert.equal(assertLiveSocketUrl('wss://pathofexile2.com/api/trade/live/poe2/Standard/abc'), 'wss://pathofexile2.com/api/trade/live/poe2/Standard/abc');
  for (const url of ['wss://evil.example/api/trade/live/', 'ws://pathofexile2.com/api/trade/live/x', 'wss://pathofexile2.com.evil.io/api/trade/live/x', 'wss://pathofexile2.com/other', 'wss://www.pathofexile.com/api/trade2/live/x']) {
    assert.throws(() => assertLiveSocketUrl(url), url);
  }
});
test('the socket gets only the session and Cloudflare cookies', () => {
  const now = 1_000_000_000_000;
  const header = liveCookieHeader(
    [
      { name: 'POESESSID', value: 's' },
      { name: 'cf_clearance', value: 'c' },
      { name: '__cf_bm', value: 'b' },
      { name: '_ga', value: 'tracking' },
      { name: 'cf_old', value: 'gone', expirationDate: now / 1000 - 1 },
    ],
    now,
  );
  assert.equal(header, 'POESESSID=s; cf_clearance=c; __cf_bm=b');
});

// --- IPC senders ---
const page = 'gde://overlay/index.html#/hud';
test('IPC: app pages are answered', () => {
  assert.equal(isTrustedSender({ channel: 'config:get', frameUrl: page, isTopFrame: true, isMainWindow: false }, rel), true);
});
test('IPC: sub-frames, other origins and missing frames are refused', () => {
  assert.equal(isTrustedSender({ channel: 'config:get', frameUrl: page, isTopFrame: false, isMainWindow: true }, rel), false);
  assert.equal(isTrustedSender({ channel: 'config:get', frameUrl: 'http://127.0.0.1:47631/', isTopFrame: true, isMainWindow: true }, rel), false);
  assert.equal(isTrustedSender({ channel: 'config:get', frameUrl: '', isTopFrame: true, isMainWindow: true }, rel), false);
});
test('IPC: trade sign-in and folder pickers only from the main window', () => {
  for (const channel of ['trade:auth-login', 'trade:auth-logout', 'pob:pick-folder', 'pob:pick-xml', 'shell:openExports']) {
    assert.equal(isTrustedSender({ channel, frameUrl: page, isTopFrame: true, isMainWindow: false }, rel), false, channel);
    assert.equal(isTrustedSender({ channel, frameUrl: page, isTopFrame: true, isMainWindow: true }, rel), true, channel);
  }
});

// --- config from the page ---
test('config: anything but an object is refused', () => {
  for (const v of [null, [], 'x', 1]) assert.equal(sanitizeConfig(v, {}), null);
  assert.equal(sanitizeConfig({ junk: 'x'.repeat(3 * 1024 * 1024) }, {}), null);
});
test('config: log file must be a Client.txt', () => {
  const prev = { log: { file: 'C:\\PoE2\\logs\\Client.txt' } };
  assert.equal(sanitizeConfig({ log: { file: 'C:\\Users\\x\\AppData\\Roaming\\Guia do Exilado\\Partitions\\ggg-trade\\Network\\Cookies' } }, prev).log.file, prev.log.file);
  assert.equal(sanitizeConfig({ log: { file: 'D:\\Steam\\Path of Exile 2\\logs\\LatestClient.txt' } }, prev).log.file, 'D:\\Steam\\Path of Exile 2\\logs\\LatestClient.txt');
  assert.equal(sanitizeConfig({ log: { file: 'C:\\Kakao\\logs\\KakaoClient.txt' } }, prev).log.file, 'C:\\Kakao\\logs\\KakaoClient.txt');
  assert.equal(sanitizeConfig({ log: { file: null } }, prev).log.file, null);
  assert.equal(sanitizeConfig({ log: { file: '\\\\evil\\share\\Client.txt' } }, prev).log.file, prev.log.file, 'network path');
  // Build files the main process reads: no network path, only .xml; a bad one keeps the old path or drops the profile.
  const pp = { pob: { profiles: [{ id: 'a', xmlPath: 'D:\\PoB\\Builds\\a.xml' }] } };
  assert.deepEqual(sanitizeConfig({ pob: { profiles: [{ id: 'a', xmlPath: '\\\\evil\\x\\a.xml' }] } }, pp).pob.profiles, pp.pob.profiles);
  assert.deepEqual(sanitizeConfig({ pob: { profiles: [{ id: 'b', xmlPath: '\\\\evil\\x\\b.xml' }, { id: 'c', xmlPath: 'C:\\Windows\\win.ini' }] } }, pp).pob.profiles, []);
  assert.equal(sanitizeConfig({ pob: { profiles: [{ id: 'd', xmlPath: 'D:\\PoB\\d.xml' }] } }, pp).pob.profiles[0].xmlPath, 'D:\\PoB\\d.xml');
});
test('config: OBS needs a strong key', () => {
  assert.equal(sanitizeConfig({ obs: { enabled: true, key: 'a' } }, {}).obs.enabled, false);
  assert.equal(sanitizeConfig({ obs: { enabled: true, key: '0123456789abcdef0123456789abcdef' } }, {}).obs.enabled, true);
  assert.equal(sanitizeConfig({ obs: { enabled: 1, key: 'a' } }, {}).obs.enabled, false, 'truthy flag');
  assert.equal(sanitizeConfig({ obs: { enabled: true, key: ['0123456789abcdef'] } }, {}).obs.enabled, false, 'key not a string');
});
test('config: PoB folder on a network share is refused', () => {
  assert.equal(sanitizeConfig({ pob: { pobPath: '\\\\evil\\PoB' } }, { pob: { pobPath: 'C:\\PoB' } }).pob.pobPath, 'C:\\PoB');
  assert.equal(sanitizeConfig({ pob: { pobPath: 'D:\\PoB2' } }, {}).pob.pobPath, 'D:\\PoB2');
});
test('config: game window title needs 4 to 100 plain characters', () => {
  const prev = { window: { gameTitle: 'GeForce NOW' } };
  for (const bad of ['e', '   ab  ', 'x'.repeat(101), 'Path\u0000of', 'Path\nExile', 42, null]) {
    assert.equal(sanitizeConfig({ window: { gameTitle: bad } }, prev).window.gameTitle, 'GeForce NOW', JSON.stringify(bad));
    assert.equal(sanitizeConfig({ window: { gameTitle: bad } }, {}).window.gameTitle, '', JSON.stringify(bad));
  }
  assert.equal(sanitizeConfig({ window: { gameTitle: 'Path of Exile 2 - GeForce NOW' } }, prev).window.gameTitle, 'Path of Exile 2 - GeForce NOW');
  assert.equal(sanitizeConfig({ window: { gameTitle: '' } }, prev).window.gameTitle, '', 'empty = automatic');
  assert.equal(isValidGameTitle('x'.repeat(100)), true);
});
test('game focus: a short or invalid extra title never turns other windows into the game', () => {
  setExtraTitle('e');
  assert.equal(matchGame('ConsoleWindowClass', 'Windows PowerShell'), '');
  setExtraTitle('GeForce NOW');
  assert.equal(matchGame('CEFCLIENT', 'Path of Exile 2 on GeForce NOW'), 'título do jogador');
  assert.equal(matchGame('Chrome_WidgetWin_1', 'GeForce NOW', () => true), '', "the Guide's own window");
  setExtraTitle('');
});
test('config from disk: same rules, never anything but an object', () => {
  for (const raw of [null, 1, 'x', true, []]) assert.deepEqual(sanitizeStoredConfig(raw), {}, JSON.stringify(raw));
  const legit = { lang: 'en', log: { file: 'D:\\Steam\\Path of Exile 2\\logs\\Client.txt', character: 'Abc' }, obs: { enabled: true, key: '0123456789abcdef0123456789abcdef' }, pob: { pobPath: 'C:\\PoB2', profiles: [{ id: 'a', xmlPath: 'C:\\PoB2\\Builds\\a.xml' }] }, window: { gameTitle: 'GeForce NOW' }, hud: { enabled: true }, hotkeys: { omnikey: 'CapsLock' } };
  assert.deepEqual(sanitizeStoredConfig(structuredClone(legit)), legit, 'a normal config stays the same');
  const bad = sanitizeStoredConfig({ log: { file: 'C:\\x\\Cookies' }, obs: { enabled: true, key: 'a' }, pob: { pobPath: '\\\\evil\\PoB' }, window: { gameTitle: 'e' } });
  assert.deepEqual([bad.log.file, bad.obs.enabled, bad.pob.pobPath, bad.window.gameTitle], [null, false, '', '']);
});
test('config: other sections pass untouched', () => {
  const cfg = { hud: { enabled: true, scale: 1 }, price: { enabled: true } };
  assert.deepEqual(sanitizeConfig(cfg, {}), cfg);
});

// --- PoB folders ---
const memStore = (data = null) => ({ data, read() { return this.data; }, write(d) { this.data = d; return true; } });
test('PoB: only the verified discovery pick is trusted', () => {
  const t = new PobTrust(memStore(), async () => false);
  const fake = 'C:\\Users\\x\\Downloads\\Path of Building';
  t.trustDiscovery({
    selected: { path: 'C:\\PoB2', source: 'registry', identity_status: 'verified' },
    candidates: [{ path: 'D:\\Evil', source: 'saved' }, { path: fake, source: 'scan', identity_status: 'unverified' }, { path: 'E:\\Std', source: 'standard', identity_status: 'verified' }],
    ambiguous: [{ path: fake, source: 'scan', identity_status: 'unverified' }],
  });
  assert.equal(t.isTrusted('c:\\pob2'), true);
  for (const p of ['D:\\Evil', fake, 'E:\\Std']) assert.equal(t.isTrusted(p), false, p);
  const u = new PobTrust(memStore(), async () => false);
  u.trustDiscovery({ selected: { path: fake, source: 'scan', identity_status: 'unverified' } });
  u.trustDiscovery({ selected: { path: 'D:\\Saved', source: 'saved', identity_status: 'verified' } });
  assert.equal(u.isTrusted(fake), false, 'unverified pick');
  assert.equal(u.isTrusted('D:\\Saved'), false, 'page-sent pick');
});
test('PoB: an empty folder is not a free pass', async () => {
  assert.equal(await new PobTrust(memStore(), async () => true).allow(''), false);
  const asked = [];
  const sent = [];
  const w = new PobWorker('', () => {});
  w.trust = new PobTrust(memStore(), async (f) => (asked.push(f), false));
  w._enqueue = async (method, params) => {
    sent.push([method, params.pob_path]);
    return method === 'discover_pob' ? { ok: true, data: { selected: { path: 'D:\\Found' } } } : { ok: true, data: {} };
  };
  const res = await w.request('load_build', { build_path: 'x.xml' });
  assert.equal(res.code, 'POB_PATH_UNTRUSTED');
  assert.deepEqual(sent, [['discover_pob', undefined]], 'Lua never booted');
  assert.equal(asked.length, 1);
  w.trust = new PobTrust(memStore(), async () => true);
  await w.request('load_build', { build_path: 'x.xml' });
  assert.deepEqual(sent.at(-1), ['load_build', 'D:\\Found'], 'host gets the confirmed folder, not its own detection');
  w._enqueue = async (method) => (method === 'discover_pob' ? { ok: true, data: { selected: null } } : assert.fail('booted'));
  assert.equal((await w.request('evaluate_item', {})).code, 'POB_PATH_INVALID');
});
test('PoB: an unknown folder needs the player to confirm, once', async () => {
  let asked = 0;
  const store = memStore();
  const no = new PobTrust(store, async () => (asked++, false));
  assert.equal(await no.allow('D:\\Evil'), false);
  const yes = new PobTrust(store, async () => (asked++, true));
  const both = await Promise.all([yes.allow('E:\\PoB'), yes.allow('E:\\PoB')]);
  assert.deepEqual(both, [true, true]);
  assert.equal(await yes.allow('E:\\PoB'), true);
  assert.equal(asked, 2);
  assert.ok(new PobTrust(store, async () => false).isTrusted('E:\\PoB'), 'saved for the next start');
});
test('PoB: discovery and validation never boot Lua', () => {
  for (const m of ['discover_pob', 'validate_pob']) assert.ok(READ_ONLY_METHODS.has(m));
  for (const m of ['load_build', 'evaluate_item', 'trader_parse_url']) assert.ok(!READ_ONLY_METHODS.has(m));
});

await pending;
console.log(`${checked - errors}/${checked} testes de segurança ok`);
if (errors) process.exit(1);
