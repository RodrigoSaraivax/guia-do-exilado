// Usage: npm run test:services-worker
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIR = path.join(ROOT, 'cloudflare', 'servicos');
const BASE = 'https://guia-servicos.test';
const HOUR = 3600e3;
const DAY = 24 * HOUR;

let checked = 0;
let errors = 0;
async function test(name, fn) {
  checked++;
  try {
    await fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 6).join('\n  ')}`);
  }
}

// ---------- fake clock ----------
let clock = Date.UTC(2026, 11, 17, 12, 0, 0);
Date.now = () => clock;
const advance = (ms) => (clock += ms);

// ---------- fake D1 on node:sqlite ----------
function fakeD1(schema) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(schema);
  const stats = { queries: 0 };
  const exec = (sql, args) => {
    stats.queries++;
    const st = db.prepare(sql);
    if (/^\s*(SELECT|WITH)\b/i.test(sql) || /\bRETURNING\b/i.test(sql)) {
      const results = st.all(...args).map((r) => ({ ...r }));
      return { results, success: true, meta: { changes: /^\s*SELECT/i.test(sql) ? 0 : results.length } };
    }
    const r = st.run(...args);
    return { results: [], success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  };
  const stmt = (sql, args = []) => ({
    bind(...a) {
      for (const v of a) if (v === undefined) throw new Error("D1_TYPE_ERROR: Type 'undefined' not supported");
      return stmt(sql, a.map((v) => (typeof v === 'boolean' ? Number(v) : v)));
    },
    async first(col) {
      const row = exec(sql, args).results[0] ?? null;
      return col ? (row ? row[col] : null) : row;
    },
    async all() {
      return exec(sql, args);
    },
    async run() {
      return exec(sql, args);
    },
    _exec: () => exec(sql, args),
  });
  return {
    raw: db,
    stats,
    prepare: (sql) => stmt(sql),
    async batch(list) {
      db.exec('BEGIN');
      try {
        const out = list.map((s) => s._exec());
        db.exec('COMMIT');
        return out;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

// ---------- fake caches.default ----------
const edge = new Map();
const cacheLog = { put: 0, match: 0, del: 0 };
globalThis.caches = {
  default: {
    async match(req) {
      cacheLog.match++;
      const hit = edge.get(req.url);
      if (!hit || hit.until <= clock) return undefined;
      return new Response(hit.body, { headers: hit.headers });
    },
    async put(req, res) {
      cacheLog.put++;
      const age = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') || '')?.[1] || 0);
      edge.set(req.url, { until: clock + age * 1000, body: await res.text(), headers: [...res.headers] });
    },
    async delete(req) {
      cacheLog.del++;
      return edge.delete(req.url);
    },
  },
};

// ---------- fake Discord ----------
const calls = [];
const oauthCodes = new Map();
const jsonRes = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (input, init = {}) => {
  const url = String(input && input.url ? input.url : input);
  const headers = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
  calls.push({ url, method: init.method || 'GET', body: init.body, headers });
  if (!url.startsWith('https://discord.com/api/v10/')) throw new Error(`unexpected fetch ${url}`);
  if (url.endsWith('/oauth2/token')) {
    const code = new URLSearchParams(String(init.body)).get('code');
    return oauthCodes.has(code) ? jsonRes({ access_token: `at_${code}`, token_type: 'Bearer' }) : jsonRes({ error: 'invalid_grant' }, 400);
  }
  if (url.endsWith('/users/@me')) {
    const code = String(headers.authorization || '').replace('Bearer at_', '');
    return oauthCodes.has(code) ? jsonRes(oauthCodes.get(code)) : jsonRes({ message: '401' }, 401);
  }
  // Posted messages get an id, so the Worker can delete the ad card later.
  if (/\/channels\/\d+\/messages$/.test(url) && init.method === 'POST') return jsonRes({ id: String(900000000000000000n + BigInt(calls.length)) });
  return new Response(null, { status: 204 });
};
const discordCalls = (re, method) => calls.filter((c) => re.test(c.url) && (!method || c.method === method));

// ---------- crypto helpers ----------
const enc = new TextEncoder();
const hex = (buf) => Buffer.from(buf).toString('hex');
const b64url = (buf) => Buffer.from(buf).toString('base64url');
const keys = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const publicHex = hex(await crypto.subtle.exportKey('raw', keys.publicKey));

// ---------- env and worker ----------
const DB = fakeD1(fs.readFileSync(path.join(DIR, 'schema.sql'), 'utf8'));
const env = {
  DB,
  BASE_URL: BASE,
  DISCORD_CLIENT_ID: '500000000000000001',
  DISCORD_CLIENT_SECRET: 'client-secret',
  DISCORD_PUBLIC_KEY: publicHex,
  DISCORD_BOT_TOKEN: 'bot-token',
  GUILD_ID: '600000000000000001',
  ROLE_LINKED: '700000000000000001',
  ROLE_VERIFIED: '700000000000000002',
  ROLE_BRONZE: '700000000000000003',
  ROLE_SILVER: '',
  ROLE_GOLD: '',
  ROLE_PLATINUM: '',
  STAFF_ROLES: '900000000000000001, 900000000000000002',
  CHANNEL_ascendancy: '',
  CHANNEL_boss: '800000000000000001',
  CHANNEL_maps: '',
  CHANNEL_craft: '',
  CHANNEL_other: '',
  CHANNEL_VOUCHES: '800000000000000009',
  CHANNEL_MARKET: '800000000000000005',
};
const mod = await import(pathToFileURL(path.join(DIR, 'worker.js')).href);
const worker = mod.default;

// Most tests post as an already verified provider; the verification rule has its own test.
let autoVerify = true;
const verifyLink = (where, arg) => DB.raw.prepare(`UPDATE links SET verified_at = COALESCE(verified_at, ?) WHERE ${where}`).run(clock, arg);

async function call(method, p, { body, token, headers = {} } = {}) {
  if (autoVerify && method === 'POST' && p === '/v1/services' && body && body.linkId) verifyLink('id = ?', body.linkId);
  const pending = [];
  const ctx = { waitUntil: (pr) => pending.push(pr), passThroughOnException() {} };
  const init = { method, headers: { ...headers } };
  if (token) init.headers.authorization = `Bearer ${token}`;
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
    init.headers['content-type'] = 'application/json';
  }
  const res = await worker.fetch(new Request(BASE + p, init), env, ctx);
  await Promise.all(pending);
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {}
  return { status: res.status, data, text, headers: res.headers };
}

const users = {
  ana: { id: '100000000000000001', username: 'ana', global_name: 'Ana' },
  bruno: { id: '100000000000000002', username: 'bruno', global_name: null },
  caio: { id: '100000000000000003', username: 'caio' },
  duda: { id: '100000000000000004', username: 'duda' },
  staff: { id: '100000000000000009', username: 'mod' },
};
const STAFF_ROLE = '900000000000000002';

async function pkce() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', enc.encode(verifier)));
  return { verifier, challenge };
}

// The app sets the verifier cookie in its login window; `cookie` overrides it to play a shared link.
async function startAndCallback(u, challenge, verifier, cookie = verifier ? `gde_v=${verifier}` : '') {
  const start = await call('GET', `/oauth/start${challenge ? `?challenge=${challenge}` : ''}`);
  assert.equal(start.status, 302);
  const loc = new URL(start.headers.get('location'));
  const state = loc.searchParams.get('state');
  const code = `code_${u.id}_${state.slice(0, 6)}`;
  oauthCodes.set(code, u);
  const cb = await call('GET', `/oauth/callback?code=${code}&state=${state}`, { headers: cookie ? { cookie } : {} });
  return { start, loc, state, cb };
}

async function login(u) {
  const { verifier, challenge } = await pkce();
  const { state } = await startAndCallback(u, challenge, verifier);
  const claim = await call('POST', '/oauth/claim', { body: { state, verifier } });
  assert.equal(claim.status, 200, claim.text);
  return claim.data.token;
}

async function interact(payload, { badSig = false, ts: tsIn } = {}) {
  const opt = payload.data && payload.data.name === 'servico' && (payload.data.options || []).find((x) => x.name === 'personagem');
  if (autoVerify && opt) verifyLink('lower(character) = lower(?)', opt.value);
  const body = JSON.stringify(payload);
  const ts = String(tsIn ?? Math.floor(clock / 1000));
  const sig = hex(await crypto.subtle.sign({ name: 'Ed25519' }, keys.privateKey, enc.encode(ts + body)));
  return call('POST', '/discord', { body, headers: { 'x-signature-ed25519': badSig ? sig.replace(/^./, sig[0] === 'a' ? 'b' : 'a') : sig, 'x-signature-timestamp': ts } });
}

function slash(u, name, options = [], { roles = [], locale = 'pt-BR', resolved } = {}) {
  return { type: 2, id: '1', token: 'tok', application_id: env.DISCORD_CLIENT_ID, locale, member: { user: { id: u.id, username: u.username }, roles }, data: { id: '2', name, type: 1, options, resolved } };
}
const o = (name, value, type = 3) => ({ name, type, value });

// Mon-Fri 19:00-01:00 in UTC-3: crosses midnight on purpose.
const SCHEDULE = { days: 62, fromMin: 1140, toMin: 60, tz: -180 };
const ad = (linkId, extra = {}) => ({ linkId, kind: 'service', type: 'boss', title: 'Carrego Arbiter', amount: 1, currency: 'divine', ...SCHEDULE, ...extra });
const bulk = (linkId, extra = {}) => ({ linkId, kind: 'sell', type: 'gold', title: 'Chaos Orb', amount: 0.5, currency: 'exalted', qty: 500, minQty: 10, ...SCHEDULE, ...extra });

const tokens = {};
let anaLink;
let anaService;

// ---------- OAuth ----------

await test('oauth: start, callback e claim dão um token de 30 dias', async () => {
  const { verifier, challenge } = await pkce();
  const { loc, state, cb } = await startAndCallback(users.ana, challenge, verifier, `theme=dark; gde_v=${verifier}`);
  assert.equal(loc.origin + loc.pathname, 'https://discord.com/oauth2/authorize');
  assert.equal(loc.searchParams.get('scope'), 'identify');
  assert.equal(loc.searchParams.get('prompt'), 'consent');
  assert.equal(loc.searchParams.get('redirect_uri'), `${BASE}/oauth/callback`);
  assert.equal(cb.status, 302);
  assert.equal(cb.headers.get('location'), `${BASE}/oauth/done?state=${state}`);
  assert.match(cb.headers.get('set-cookie') || '', /^gde_v=; Max-Age=0; Path=\/oauth; Secure; HttpOnly; SameSite=Lax$/, 'verifier cookie cleared');
  assert.equal(discordCalls(/roles\/700000000000000001$/, 'PUT').length, 1, 'ROLE_LINKED');

  const wrong = await call('POST', '/oauth/claim', { body: { state, verifier: (await pkce()).verifier } });
  assert.deepEqual([wrong.status, wrong.data], [401, { error: 'login' }]);

  const claim = await call('POST', '/oauth/claim', { body: { state, verifier } });
  assert.equal(claim.status, 200);
  assert.deepEqual(claim.data.user, { id: users.ana.id, name: 'Ana' });
  assert.match(claim.data.token, /^[A-Za-z0-9_-]{43}$/);
  tokens.ana = claim.data.token;

  const again = await call('POST', '/oauth/claim', { body: { state, verifier } });
  assert.equal(again.status, 401, 'claim only once');

  const sess = DB.raw.prepare('SELECT token_hash, expires_at FROM sessions').all();
  assert.equal(sess.length, 1);
  assert.notEqual(sess[0].token_hash, claim.data.token, 'only the hash is stored');
  assert.equal(sess[0].expires_at, clock + 30 * DAY);
  const dump = JSON.stringify(DB.raw.prepare('SELECT * FROM oauth_states').all()) + JSON.stringify(sess);
  assert.ok(!dump.includes('at_code'), 'Discord token never stored');
});

await test('oauth: state velho e verifier ruim são recusados; páginas pequenas com CSP', async () => {
  const { verifier, challenge } = await pkce();
  const start = await call('GET', `/oauth/start?challenge=${challenge}`);
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  advance(11 * 60e3);
  oauthCodes.set('late', users.bruno);
  const cb = await call('GET', `/oauth/callback?code=late&state=${state}`);
  assert.equal(cb.status, 400);
  assert.equal(cb.headers.get('content-security-policy'), "default-src 'none'; style-src 'unsafe-inline'");
  assert.match(cb.text, /expirou|venceu/);
  assert.match(cb.text, /expired/);
  const claim = await call('POST', '/oauth/claim', { body: { state, verifier } });
  assert.equal(claim.status, 401);

  const bad = await call('POST', '/oauth/claim', { body: { state: 'x', verifier } });
  assert.deepEqual([bad.status, bad.data], [400, { error: 'bad_input' }]);
  const badStart = await call('GET', '/oauth/start?challenge=abc');
  assert.equal(badStart.status, 400);
  const denied = await call('GET', '/oauth/callback?error=access_denied&state=x');
  assert.equal(denied.status, 400);
  const done = await call('GET', '/oauth/done?state=abc');
  assert.equal(done.status, 200);
  assert.match(done.text, /Pode fechar/);
  assert.match(done.text, /close this window/);
  assert.ok(!/<script|https?:\/\//i.test(done.text), 'no external assets');
});

await test('oauth: claim de state velho (callback feito, mas 10 min depois) é recusado', async () => {
  const { verifier, challenge } = await pkce();
  const { state } = await startAndCallback(users.caio, challenge, verifier);
  advance(10 * 60e3 + 1);
  const claim = await call('POST', '/oauth/claim', { body: { state, verifier } });
  assert.equal(claim.status, 401);
});

await test('oauth: link do app aberto fora da janela de login (sem o cookie) não liga ninguém', async () => {
  // Attacker keeps the verifier and sends the start link to the victim, whose browser has no gde_v cookie.
  const { verifier, challenge } = await pkce();
  const roles = discordCalls(/roles\/700000000000000001$/, 'PUT').length;
  const { state, cb } = await startAndCallback(users.caio, challenge, null);
  assert.equal(cb.status, 400);
  assert.match(cb.text, /venceu/);
  assert.equal(discordCalls(/roles\/700000000000000001$/, 'PUT').length, roles, 'no role, no Discord call');
  assert.equal(DB.raw.prepare('SELECT discord_id FROM oauth_states WHERE state = ?').get(state).discord_id, null);
  assert.equal((await call('POST', '/oauth/claim', { body: { state, verifier } })).status, 401);

  const other = await pkce();
  const wrong = await startAndCallback(users.caio, challenge, null, `gde_v=${other.verifier}`);
  assert.equal(wrong.cb.status, 400, 'cookie of another login');
  const junk = await startAndCallback(users.caio, challenge, null, 'gde_v=<script>');
  assert.equal(junk.cb.status, 400);
});

await test('oauth: start sem challenge é o link só do Discord (/ligar)', async () => {
  const before = DB.raw.prepare('SELECT COUNT(*) n FROM oauth_states WHERE challenge IS NULL AND discord_id IS NOT NULL').get().n;
  const { cb } = await startAndCallback(users.bruno, null);
  assert.equal(cb.status, 302);
  assert.equal(DB.raw.prepare('SELECT COUNT(*) n FROM oauth_states WHERE challenge IS NULL AND discord_id IS NOT NULL').get().n, before, 'state is not claimable');
  assert.equal(DB.raw.prepare('SELECT name FROM users WHERE discord_id = ?').get(users.bruno.id).name, 'bruno');
});

await test('auth: rotas com usuário pedem Bearer; logout apaga a sessão', async () => {
  assert.deepEqual((await call('GET', '/v1/me')).data, { error: 'login' });
  assert.equal((await call('GET', '/v1/me')).status, 401);
  assert.equal((await call('GET', '/v1/me', { headers: { authorization: `Token ${tokens.ana}` } })).status, 401);
  assert.equal((await call('GET', '/v1/me', { token: 'A'.repeat(43) })).status, 401);
  const me = await call('GET', '/v1/me', { token: tokens.ana });
  assert.equal(me.status, 200);
  assert.deepEqual(me.data, { user: { id: users.ana.id, name: 'Ana' }, links: [], services: [], rep: { count: 0, average: null, tier: 'none' }, verifyUrl: null });
  assert.equal(me.headers.get('access-control-allow-origin'), null, 'no CORS');

  const t = await login(users.ana);
  assert.deepEqual((await call('POST', '/v1/logout', { token: t })).data, { ok: true });
  assert.equal((await call('GET', '/v1/me', { token: t })).status, 401);
  assert.equal((await call('GET', '/v1/nada')).status, 404);
  assert.equal((await call('GET', '/v1/nada', { token: tokens.ana })).status, 404);
  const big = await call('POST', '/v1/links', { token: tokens.ana, body: JSON.stringify({ character: 'x'.repeat(5000) }) });
  assert.deepEqual([big.status, big.data], [400, { error: 'bad_input' }]);
  const notJson = await call('POST', '/v1/links', { token: tokens.ana, body: '[1,2]' });
  assert.equal(notJson.status, 400);
});

// ---------- links ----------

await test('links: validação, dono único (409), até 3 por pessoa, apagar', async () => {
  tokens.bruno = await login(users.bruno);
  const add = (t, character, account = 'Ana#1234', league = 'Rise of the Abyssal') => call('POST', '/v1/links', { token: t, body: { character, account, league } });

  for (const bad of [['ab'], ['tem espaço'], ['Nome', 'semhash'], ['Nome', 'a#12'], ['Nome', 'Ana#1234', 'L']]) {
    assert.equal((await add(tokens.ana, ...bad)).status, 400, JSON.stringify(bad));
  }
  const r = await add(tokens.ana, 'Ançelote_1');
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.data.link, { id: r.data.link.id, character: 'Ançelote_1', account: 'Ana#1234', league: 'Rise of the Abyssal', verified: false, verifiedAt: null });
  anaLink = r.data.link;

  const taken = await add(tokens.bruno, 'ANÇELOTE_1', 'Bruno#0001');
  assert.deepEqual([taken.status, taken.data], [409, { error: 'taken' }]);

  assert.equal((await add(tokens.ana, 'Segundo')).status, 200);
  const third = await add(tokens.ana, 'Terceiro');
  assert.equal(third.status, 200);
  const fourth = await add(tokens.ana, 'Quarto');
  assert.deepEqual([fourth.status, fourth.data], [409, { error: 'limit' }]);

  assert.equal((await call('DELETE', `/v1/links/${third.data.link.id}`, { token: tokens.bruno })).status, 404, 'own only');
  assert.deepEqual((await call('DELETE', `/v1/links/${third.data.link.id}`, { token: tokens.ana })).data, { ok: true });
  const me = await call('GET', '/v1/me', { token: tokens.ana });
  assert.deepEqual(me.data.links.map((l) => l.character), ['Ançelote_1', 'Segundo']);
});

await test('limites: 5 links por dia (429)', async () => {
  tokens.caio = await login(users.caio);
  const add = (n) => call('POST', '/v1/links', { token: tokens.caio, body: { character: `Caio${n}`, account: 'Caio#0001', league: 'Standard' } });
  // Re-adding your own character updates it and still counts as a write.
  for (let i = 0; i < 5; i++) assert.equal((await add(1)).status, 200);
  const over = await add(2);
  assert.deepEqual([over.status, over.data], [429, { error: 'limit' }]);
  advance(DAY);
  assert.equal((await add(2)).status, 200);
});

// ---------- services ----------

await test('serviços: criar, validar textos, postar no canal do tipo', async () => {
  const make = (extra) => call('POST', '/v1/services', { token: tokens.ana, body: ad(anaLink.id, { details: 'Rápido', ...extra }) });
  for (const bad of [
    { type: 'pvp' },
    { title: 'ab' },
    { title: 'x'.repeat(61) },
    { details: 'y'.repeat(301) },
    { title: 'veja https://x.y' },
    { title: 'loja www.site' },
    { details: 'entra discord.gg/abc' },
    { details: 'site.com/abc' },
    { details: 'loja.net' },
    { details: 'meusite.gg agora' },
    { details: 'bit.ly/x' },
    { details: 'bit . ly barato' },
    { details: 'entra no discord .gg/abc' },
    { details: 'discord . gg abc' },
    { details: 'chama @everyone' },
    { details: 'oi @here' },
    { title: '/kick todos' },
    { title: '@Ana olá' },
    { linkId: 'abc' },
  ]) {
    const r = await make(bad);
    assert.deepEqual([r.status, r.data], [400, { error: 'bad_input' }], JSON.stringify(bad));
  }
  assert.equal((await make({ linkId: 999999 })).status, 404);
  const before = discordCalls(/channels\/800000000000000001\/messages/).length;
  const r = await make({ title: '  Carrego\u0000 Arbiter​  ', details: undefined });
  assert.equal(r.status, 200, r.text);
  const s = r.data.service;
  assert.equal(s.title, 'Carrego Arbiter');
  assert.equal(s.details, '');
  assert.equal(s.character, 'Ançelote_1');
  assert.equal(s.league, 'Rise of the Abyssal');
  assert.deepEqual(s.owner, { id: users.ana.id, name: 'Ana' });
  assert.deepEqual(s.rep, { count: 0, average: null, tier: 'none' });
  assert.equal(s.expiresAt - s.createdAt, 7 * DAY);
  assert.equal(s.verified, true);
  assert.deepEqual(
    { kind: s.kind, type: s.type, amount: s.amount, currency: s.currency, qty: s.qty, minQty: s.minQty, eta: s.eta, needs: s.needs, schedule: s.schedule },
    { kind: 'service', type: 'boss', amount: 1, currency: 'divine', qty: null, minQty: null, eta: null, needs: '', schedule: SCHEDULE },
  );
  assert.ok(!('price' in s), 'no free-text price in the output');
  anaService = s;
  const posts = discordCalls(/channels\/800000000000000001\/messages/);
  assert.equal(posts.length, before + 1);
  const post = JSON.parse(posts.at(-1).body);
  assert.deepEqual(post.allowed_mentions, { parse: [] });
  const card = post.embeds[0];
  const fieldOf = (e, name) => e.fields.find((x) => x.name.startsWith(name))?.value;
  assert.match(card.title, /Carrego Arbiter/);
  assert.equal(fieldOf(card, 'Preço'), '**1** Divine');
  assert.match(card.thumbnail.url, /CurrencyModValues/);
  assert.match(fieldOf(card, 'Horário'), /^Seg Ter Qua Qui Sex\n<t:\d+:t>–<t:\d+:t>$/);
  // Discord posts are Portuguese only.
  assert.equal(card.author.name, 'Serviço — Chefes');
  assert.deepEqual(card.fields.map((x) => x.name), ['Preço', 'Horário', 'Jogador', 'Reputação']);
  assert.ok(card.fields.every((x) => !x.name.includes('·') && !x.value.includes('·')), 'no "pt · en" pairs');
  assert.equal(fieldOf(card, 'Reputação'), 'Novo');
  assert.equal(post.components[0].components[0].label, 'Pedir');
  const [from, to] = [...fieldOf(card, 'Horário').matchAll(/<t:(\d+):t>/g)].map((m) => Number(m[1]));
  assert.equal(to - from, 6 * 3600, '19:00 to 01:00 crosses midnight');
  assert.equal(((from / 60) % 1440), 22 * 60, '19:00 in UTC-3 is 22:00 UTC');
  assert.deepEqual(post.components[0].components[0].custom_id, `ask:${s.id}`);
  assert.equal(posts.at(-1).headers.authorization, 'Bot bot-token');

  const n = calls.length;
  const maps = await make({ type: 'maps', details: 'Feito. Me chama, 1.5 div' });
  assert.equal(maps.status, 200);
  assert.equal(calls.length, n, 'empty CHANNEL_maps: no post');
});

await test('serviços: campos novos validados por tipo de anúncio', async () => {
  const make = (body) => call('POST', '/v1/services', { token: tokens.ana, body });
  const S = (extra) => ad(anaLink.id, extra);
  const B = (extra) => bulk(anaLink.id, extra);
  const noSchedule = { days: undefined, fromMin: undefined, toMin: undefined, tz: undefined };
  for (const [label, body] of [
    ['kind ruim', S({ kind: 'trade' })],
    ['sem kind', S({ kind: undefined })],
    ['categoria de bulk em serviço', S({ type: 'gold' })],
    ['categoria de serviço em bulk', B({ type: 'boss' })],
    ['amount 0', S({ amount: 0 })],
    ['amount negativo', S({ amount: -1 })],
    ['amount acima de 1e6', S({ amount: 1e6 + 1 })],
    ['amount com 3 casas', S({ amount: 1.005 })],
    ['amount texto', S({ amount: '1' })],
    ['sem amount', S({ amount: undefined })],
    ['moeda ruim', S({ currency: 'gold' })],
    ['sem moeda', S({ currency: undefined })],
    ['moeda herdada do objeto', S({ currency: 'toString' })],
    ['serviço com qty', S({ qty: 5 })],
    ['serviço com minQty', S({ minQty: 1 })],
    ['eta ruim', S({ eta: '2h' })],
    ['needs longo', S({ needs: 'n'.repeat(81) })],
    ['needs com link', S({ needs: 'site.com' })],
    ['bulk sem qty', B({ qty: undefined })],
    ['bulk qty 0', B({ qty: 0 })],
    ['bulk qty acima de 100000', B({ qty: 100001 })],
    ['bulk qty quebrada', B({ qty: 1.5 })],
    ['bulk minQty maior que qty', B({ qty: 5, minQty: 6 })],
    ['bulk minQty 0', B({ minQty: 0 })],
    ['bulk com eta', B({ eta: '1h' })],
    ['bulk com needs', B({ needs: 'nível 80' })],
    ['horário pela metade', S({ tz: undefined })],
    ['horário só com dias', S({ ...noSchedule, days: 1 })],
    ['days 0', S({ days: 0 })],
    ['days 128', S({ days: 128 })],
    ['fromMin 1440', S({ fromMin: 1440 })],
    ['toMin -1', S({ toMin: -1 })],
    ['tz -721', S({ tz: -721 })],
    ['tz 841', S({ tz: 841 })],
    ['app sem horário', S(noSchedule)],
  ]) {
    const r = await make(body);
    assert.deepEqual([r.status, r.data], [400, { error: 'bad_input' }], label);
  }
  assert.equal(DB.raw.prepare("SELECT count FROM limits WHERE kind = 'service' AND discord_id = ?").get(users.ana.id).count, 2, 'bad input spends no daily slot');
});

await test('serviços: até 2 serviços e 4 vendas no ar por pessoa, 10 por dia', async () => {
  const daily = () => DB.raw.prepare("SELECT count FROM limits WHERE kind = 'service' AND discord_id = ?").get(users.ana.id).count;
  const make = () => call('POST', '/v1/services', { token: tokens.ana, body: ad(anaLink.id, { type: 'craft', title: 'Craft de arma', amount: 5, currency: 'exalted' }) });
  const sell = () => call('POST', '/v1/services', { token: tokens.ana, body: bulk(anaLink.id) });
  // Two services already exist.
  const third = await make();
  assert.deepEqual([third.status, third.data], [409, { error: 'full_service' }]);
  assert.equal(daily(), 2, 'refused by the cap spends no daily slot');
  // Full services do not block sales.
  const sells = [];
  for (let i = 0; i < 4; i++) {
    const r = await sell();
    assert.equal(r.status, 200, r.text);
    sells.push(r.data.service);
  }
  const fifth = await sell();
  assert.deepEqual([fifth.status, fifth.data], [409, { error: 'full_sell' }]);
  assert.deepEqual([(await make()).status, daily()], [409, 6]);

  assert.equal((await call('DELETE', `/v1/services/${sells[0].id}`, { token: tokens.bruno })).status, 404);
  assert.deepEqual((await call('DELETE', `/v1/services/${sells[0].id}`, { token: tokens.ana })).data, { ok: true });
  let last = await sell();
  assert.equal(last.status, 200, 'deleting frees the slot');
  // Daily cap still applies on top: 7 used so far.
  for (let i = 0; i < 3; i++) {
    assert.equal((await call('DELETE', `/v1/services/${last.data.service.id}`, { token: tokens.ana })).status, 200);
    last = await sell();
    assert.equal(last.status, 200, `sell ${i + 8}`);
  }
  assert.equal((await call('DELETE', `/v1/services/${last.data.service.id}`, { token: tokens.ana })).status, 200);
  const over = await sell();
  assert.deepEqual([over.status, over.data], [429, { error: 'limit' }]);
});

await test('lista: liga obrigatória, memória de 60 s, cópia na borda só no Worker (app recebe no-store), esconde banido e vencido', async () => {
  assert.equal((await call('GET', '/v1/services')).status, 400);
  const L = encodeURIComponent('Rise of the Abyssal');
  advance(61e3);
  const q0 = DB.stats.queries;
  const c0 = { ...cacheLog };
  const first = await call('GET', `/v1/services?league=${L}`);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  assert.equal(first.data.services.length, 2);
  assert.ok(first.data.services.every((s) => s.owner.id === users.ana.id));
  assert.equal(DB.stats.queries - q0, 2, 'the list (rep comes from users, no vouches scan) and the known leagues refresh');
  const q1 = DB.stats.queries;
  const second = await call('GET', `/v1/services?league=${L}`);
  assert.equal(DB.stats.queries, q1, 'served from the memo');
  assert.equal(second.text, first.text);
  assert.deepEqual([cacheLog.match - c0.match, cacheLog.put - c0.put], [1, 1], 'one edge miss, then stored; the memo answers the second');
  const stored = edge.get(`${BASE}/v1/services?kind=service&league=${L}`);
  assert.ok(stored && stored.until === clock + 60e3, 'edge copy keeps 60 s');

  // A write clears the memo at once.
  const made = await call('POST', '/v1/services', { token: tokens.caio, body: ad(DB.raw.prepare("SELECT id FROM links WHERE character = 'Caio2'").get().id, { type: 'maps', title: 'Mapas T15', amount: 1, currency: 'exalted' }) });
  assert.equal(made.status, 200, made.text);
  const S = await call('GET', '/v1/services?league=Standard');
  assert.ok(S.data.services.some((x) => x.id === made.data.service.id), 'new service listed right away');
  assert.deepEqual((await call('DELETE', `/v1/services/${made.data.service.id}`, { token: tokens.caio })).data, { ok: true });
  assert.ok(!(await call('GET', '/v1/services?league=Standard')).data.services.some((x) => x.id === made.data.service.id), 'deleted at once');

  DB.raw.prepare("UPDATE users SET status = 'banned' WHERE discord_id = ?").run(users.ana.id);
  advance(61e3);
  assert.equal((await call('GET', `/v1/services?league=${L}`)).data.services.length, 0, 'banned hidden');
  DB.raw.prepare("UPDATE users SET status = 'ok' WHERE discord_id = ?").run(users.ana.id);
  DB.raw.prepare('UPDATE services SET expires_at = ? WHERE id = ?').run(clock - 1, anaService.id + 1);
  advance(61e3);
  const after = await call('GET', `/v1/services?league=${L}`);
  assert.equal(after.data.services.length, 1, 'expired hidden');
  assert.ok(after.data.services[0].createdAt >= after.data.services.at(-1).createdAt, 'newest first');
});

await test('links: trocar a liga do personagem leva os anúncios junto', async () => {
  const linkId = DB.raw.prepare("SELECT id FROM links WHERE character = 'Caio2'").get().id;
  const made = await call('POST', '/v1/services', { token: tokens.caio, body: ad(linkId, { type: 'craft', title: 'Craft de anel', amount: 2, currency: 'exalted' }) });
  assert.equal(made.status, 200, made.text);
  assert.ok((await call('GET', '/v1/services?league=Standard')).data.services.some((x) => x.id === made.data.service.id));
  const moved = await call('POST', '/v1/links', { token: tokens.caio, body: { character: 'Caio2', account: 'Caio#0001', league: 'Dawn of the Hunt' } });
  assert.equal(moved.status, 200, moved.text);
  assert.ok(!(await call('GET', '/v1/services?league=Standard')).data.services.some((x) => x.id === made.data.service.id), 'gone from the old league');
  const dawn = await call('GET', `/v1/services?league=${encodeURIComponent('Dawn of the Hunt')}`);
  assert.equal(dawn.data.services.find((x) => x.id === made.data.service.id)?.league, 'Dawn of the Hunt');
});

// ---------- market (bulk), renew, request qty ----------

let dudaSell;

await test('mercado: lista por kind, memória separada por kind, bulk vai para CHANNEL_MARKET', async () => {
  tokens.duda = await login(users.duda);
  const link = (await call('POST', '/v1/links', { token: tokens.duda, body: { character: 'DudaMerc', account: 'Duda#0001', league: 'Standard' } })).data.link;
  const post = (body) => call('POST', '/v1/services', { token: tokens.duda, body });
  const market = () => discordCalls(/channels\/800000000000000005\/messages/).length;

  const before = market();
  const sell = await post(bulk(link.id));
  assert.equal(sell.status, 200, sell.text);
  dudaSell = sell.data.service;
  assert.deepEqual(
    { kind: dudaSell.kind, type: dudaSell.type, amount: dudaSell.amount, currency: dudaSell.currency, qty: dudaSell.qty, minQty: dudaSell.minQty, eta: dudaSell.eta, needs: dudaSell.needs },
    { kind: 'sell', type: 'gold', amount: 0.5, currency: 'exalted', qty: 500, minQty: 10, eta: null, needs: null },
  );
  assert.equal(market(), before + 1, 'bulk posts in CHANNEL_MARKET');
  const msg = JSON.parse(discordCalls(/channels\/800000000000000005\/messages/).at(-1).body);
  assert.deepEqual(msg.allowed_mentions, { parse: [] });
  const bcard = msg.embeds[0];
  assert.equal(bcard.author.name, 'Venda — Raros por ouro');
  assert.equal(bcard.title, 'Chaos Orb');
  assert.deepEqual(bcard.fields.slice(0, 3).map((x) => x.value), ['**0.5** Exalted', '500 (mín. 10)', '250 Exalted']);
  assert.deepEqual(bcard.fields.map((x) => x.name), ['Por unidade', 'Estoque', 'Lote inteiro', 'Horário', 'Vendedor', 'Reputação']);

  // The buy side was dropped: kind 'buy' is unknown now.
  const posted = market();
  const buy = await post(bulk(link.id, { kind: 'buy', type: 'relic' }));
  assert.deepEqual([buy.status, buy.data], [400, { error: 'bad_input' }], 'kind buy refused');
  assert.equal(market(), posted, 'refused ad is not posted');
  const relic = await post(bulk(link.id, { type: 'relic', title: 'Essence of Ice', amount: 2, currency: 'chaos', qty: 20, minQty: undefined }));
  assert.equal(relic.status, 200, relic.text);
  assert.equal(relic.data.service.minQty, 1, 'minQty defaults to 1');
  assert.equal(JSON.parse(discordCalls(/channels\/800000000000000005\/messages/).at(-1).body).embeds[0].author.name, 'Venda — Relíquias');

  const n = calls.length;
  const atlas = await post(ad(link.id, { type: 'atlas', title: 'Abro o atlas', eta: '30m', needs: 'Nível 80' }));
  assert.equal(atlas.status, 200, atlas.text);
  assert.deepEqual([atlas.data.service.eta, atlas.data.service.needs], ['30m', 'Nível 80']);
  assert.equal(calls.length, n, 'no CHANNEL_atlas variable: no post');

  const list = async (kind) => (await call('GET', `/v1/services?league=Standard${kind ? `&kind=${kind}` : ''}`)).data.services;
  const services = await list();
  assert.ok(services.some((s) => s.id === atlas.data.service.id));
  assert.ok(services.every((s) => s.kind === 'service'), 'default kind is service');
  assert.deepEqual((await list('sell')).map((s) => s.id).sort((a, b) => a - b), [dudaSell.id, relic.data.service.id]);
  assert.equal((await call('GET', '/v1/services?league=Standard&kind=buy')).status, 400, 'kind buy is unknown');
  assert.equal((await call('GET', '/v1/services?league=Standard&kind=trade')).status, 400);

  // A sell write clears only the sell list of that league.
  const q = DB.stats.queries;
  await list('service');
  assert.equal(DB.stats.queries, q, 'service list served from the memo');
  const second = await post(bulk(link.id, { title: 'Divine Orb', amount: 1, currency: 'divine' }));
  assert.equal(second.status, 200);
  const q2 = DB.stats.queries;
  await list('service');
  assert.equal(DB.stats.queries, q2, 'service memo kept after a sell write');
  assert.ok((await list('sell')).some((s) => s.id === second.data.service.id), 'sell list rebuilt at once');

  const me = await call('GET', '/v1/me', { token: tokens.duda });
  assert.deepEqual(me.data.services.map((s) => s.kind).sort(), ['sell', 'sell', 'sell', 'service']);
});

await test('renovar: só o dono, só anúncio ativo, 10 por dia', async () => {
  const renew = (id, t = tokens.duda) => call('POST', `/v1/services/${id}/renew`, { token: t });
  advance(HOUR);
  const r = await renew(dudaSell.id);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.data.service.expiresAt, clock + 7 * DAY);
  assert.equal(r.data.service.createdAt, dudaSell.createdAt);
  assert.equal(r.data.service.kind, 'sell');
  const listed = (await call('GET', '/v1/services?league=Standard&kind=sell')).data.services.find((s) => s.id === dudaSell.id);
  assert.equal(listed.expiresAt, clock + 7 * DAY, 'list rebuilt after renew');

  assert.deepEqual((await renew(dudaSell.id, tokens.caio)).data, { error: 'not_found' }, 'owner only');
  assert.equal((await renew(999999)).status, 404);
  assert.equal((await call('POST', `/v1/services/${dudaSell.id}/renew`)).status, 401);
  const gone = DB.raw.prepare("SELECT id FROM services WHERE discord_id = ? AND title = 'Essence of Ice'").get(users.duda.id).id;
  DB.raw.prepare('UPDATE services SET expires_at = ? WHERE id = ?').run(clock - 1, gone);
  assert.deepEqual((await renew(gone)).data, { error: 'not_found' }, 'expired cannot be renewed');

  for (let i = 0; i < 9; i++) assert.equal((await renew(dudaSell.id)).status, 200, `renew ${i + 2}`);
  const over = await renew(dudaSell.id);
  assert.deepEqual([over.status, over.data], [429, { error: 'limit' }]);
});

await test('pedidos: bulk pede qty entre o mínimo e o estoque; serviço recusa qty', async () => {
  const ask = (body) => call('POST', '/v1/requests', { token: tokens.caio, body });
  for (const qty of [undefined, null, 9, 501, 1.5, '20', 0]) {
    const r = await ask({ serviceId: dudaSell.id, qty });
    assert.deepEqual([r.status, r.data], [400, { error: 'bad_input' }], String(qty));
  }
  assert.equal((await ask({ serviceId: anaService.id, qty: 3 })).status, 400, 'service with qty');
  const ok = await ask({ serviceId: dudaSell.id, qty: 500 });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.data.request.qty, 500);
  assert.equal(ok.data.request.title, 'Chaos Orb');
  assert.equal(DB.raw.prepare('SELECT qty FROM requests WHERE id = ?').get(ok.data.request.id).qty, 500);
  assert.equal((await ask({ serviceId: dudaSell.id, qty: 10 })).data.request.id, ok.data.request.id, 'repeated request returns the first');
  DB.raw.prepare('DELETE FROM requests WHERE id = ?').run(ok.data.request.id);
});

await test('migrate-003: apaga anúncios e pedidos sem vouch, mantém vouches e deixa as colunas iguais ao schema', async () => {
  const sql = fs.readFileSync(path.join(DIR, 'migrate-003.sql'), 'utf8');
  for (const line of sql.split(/\r?\n/)) assert.ok(line.startsWith('--') || !line.includes('--'), `no comment mid-line: ${line}`);
  const old = new DatabaseSync(':memory:');
  old.exec('PRAGMA foreign_keys = ON');
  old.exec(`
    CREATE TABLE links (id INTEGER PRIMARY KEY AUTOINCREMENT, discord_id TEXT NOT NULL);
    CREATE TABLE services (id INTEGER PRIMARY KEY AUTOINCREMENT, link_id INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE, discord_id TEXT NOT NULL,
      type TEXT NOT NULL, title TEXT NOT NULL, price TEXT NOT NULL, details TEXT NOT NULL DEFAULT '', league TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
    CREATE INDEX services_list ON services(league, expires_at);
    CREATE TABLE requests (id INTEGER PRIMARY KEY AUTOINCREMENT, service_id INTEGER, provider_id TEXT NOT NULL, requester_id TEXT NOT NULL, character TEXT NOT NULL,
      title TEXT NOT NULL, created_at INTEGER NOT NULL, vouched INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE vouches (request_id INTEGER PRIMARY KEY REFERENCES requests(id), provider_id TEXT NOT NULL, voter_id TEXT NOT NULL, stars INTEGER NOT NULL,
      text TEXT NOT NULL DEFAULT '', source TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE verify_codes (code TEXT PRIMARY KEY, link_id INTEGER NOT NULL, staff_id TEXT NOT NULL, expires_at INTEGER NOT NULL);
    INSERT INTO links (id, discord_id) VALUES (1, 'p');
    INSERT INTO services (link_id, discord_id, type, title, price, league, created_at, expires_at) VALUES (1, 'p', 'boss', 't', '1 ex', 'L', 1, 2);
    INSERT INTO requests (id, service_id, provider_id, requester_id, character, title, created_at, vouched) VALUES (1, 1, 'p', 'v', 'c', 't', 1, 1), (2, 1, 'p', 'w', 'c', 't', 1, 0);
    INSERT INTO vouches (request_id, provider_id, voter_id, stars, source, created_at) VALUES (1, 'p', 'v', 5, 'app', 1);
  `);
  old.exec(sql);
  old.exec(fs.readFileSync(path.join(DIR, 'migrate-005.sql'), 'utf8'));
  const n = (t) => old.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
  assert.deepEqual([n('services'), n('requests'), n('vouches')], [0, 1, 1]);
  assert.equal(old.prepare('SELECT id FROM requests').get().id, 1, 'vouched request kept');
  const cols = (db, t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name).sort();
  assert.deepEqual(cols(old, 'services'), cols(DB.raw, 'services'));
  assert.deepEqual(cols(old, 'requests'), cols(DB.raw, 'requests'));
  assert.deepEqual(cols(old, 'verify_codes'), cols(DB.raw, 'verify_codes'));
  const idx = (db) => db.prepare('PRAGMA index_info(services_list)').all().map((c) => c.name);
  assert.deepEqual(idx(old), ['league', 'kind', 'expires_at']);
  assert.deepEqual(idx(DB.raw), ['league', 'kind', 'expires_at']);
  old.exec("INSERT INTO services (link_id, discord_id, type, title, price, league, created_at, expires_at) VALUES (1, 'p', 'boss', 't', '', 'L', 1, 2)");
  assert.equal(old.prepare('SELECT kind FROM services').get().kind, 'service', 'kind defaults to service');
});

// ---------- requests and vouches ----------

let reqId;

await test('pedidos: não no próprio serviço; repetido devolve o mesmo', async () => {
  const own = await call('POST', '/v1/requests', { token: tokens.ana, body: { serviceId: anaService.id } });
  assert.deepEqual([own.status, own.data], [409, { error: 'self' }]);
  assert.equal((await call('POST', '/v1/requests', { token: tokens.bruno, body: { serviceId: 999999 } })).status, 404);
  const r = await call('POST', '/v1/requests', { token: tokens.bruno, body: { serviceId: anaService.id } });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.data.request, { id: r.data.request.id, serviceId: anaService.id, kind: 'service', character: 'Ançelote_1', title: 'Carrego Arbiter', qty: null, createdAt: clock, canVouch: false, vouched: false });
  reqId = r.data.request.id;
  const again = await call('POST', '/v1/requests', { token: tokens.bruno, body: { serviceId: anaService.id } });
  assert.equal(again.data.request.id, reqId);
  const list = await call('GET', '/v1/requests', { token: tokens.bruno });
  assert.equal(list.data.requests.length, 1);
});

await test('segurança: conta do Discord nova não avalia', async () => {
  // Snowflake created 1 day before the fake clock.
  const young = { id: String(BigInt(clock - 1420070400000 - 86400e3) << 22n), username: 'novinho' };
  const t = await login(young);
  const r = await call('POST', '/v1/requests', { token: t, body: { serviceId: anaService.id } });
  assert.equal(r.status, 200, r.text);
  // Age the request instead of moving the shared clock.
  DB.raw.prepare('UPDATE requests SET created_at = ? WHERE id = ?').run(clock - 16 * 60e3, r.data.request.id);
  const v = await call('POST', '/v1/vouches', { token: t, body: { requestId: r.data.request.id, stars: 5, text: 'x' } });
  assert.deepEqual([v.status, v.data], [409, { error: 'young' }]);
});

await test('segurança: personagem não conferido não recebe pedido; interação velha é recusada', async () => {
  DB.raw.prepare('UPDATE links SET verified_at = NULL WHERE id = ?').run(anaLink.id);
  const r = await call('POST', '/v1/requests', { token: tokens.caio, body: { serviceId: anaService.id } });
  assert.equal(r.status, 404);
  DB.raw.prepare('UPDATE links SET verified_at = ? WHERE id = ?').run(clock, anaLink.id);
  const old = await interact(slash(users.caio, 'pedir', [o('personagem', 'Ançelote_1')]), { ts: Math.floor(clock / 1000) - 600 });
  assert.equal(old.status, 401);
});

await test('vouch: cedo, de si mesmo, duas vezes, depois de 14 dias', async () => {
  const vouch = (t, requestId, stars = 5, text = 'Muito bom') => call('POST', '/v1/vouches', { token: t, body: { requestId, stars, text } });
  const soon = await vouch(tokens.bruno, reqId);
  assert.deepEqual([soon.status, soon.data], [409, { error: 'too_soon' }]);
  advance(14 * 60e3);
  assert.equal((await vouch(tokens.bruno, reqId)).status, 409, 'still too soon at 14 min');
  advance(60e3);
  assert.equal((await vouch(tokens.ana, reqId)).status, 404, 'only the requester');
  assert.equal((await vouch(tokens.bruno, reqId, 6)).status, 400);
  assert.equal((await vouch(tokens.bruno, reqId, 5, 'https://spam')).status, 400);
  assert.equal((await call('GET', '/v1/requests', { token: tokens.bruno })).data.requests[0].canVouch, true);
  const ok = await vouch(tokens.bruno, reqId);
  assert.equal(ok.status, 200, ok.text);
  assert.deepEqual(ok.data, { ok: true, rep: { count: 1, average: null, tier: 'none' } });
  const vposts = discordCalls(/channels\/800000000000000009\/messages/);
  assert.equal(vposts.length, 1, 'posted in CHANNEL_VOUCHES');
  const vcard = JSON.parse(vposts[0].body);
  assert.deepEqual(vcard.allowed_mentions, { parse: [] });
  assert.match(vcard.embeds[0].description, /^<@\d+> avaliou <@\d+>\n\*\*★★★★★\*\*/);
  assert.match(vcard.embeds[0].footer.text, new RegExp(`^Reputação: 1 avaliação boa · ID ${reqId}$`));
  const twice = await vouch(tokens.bruno, reqId);
  assert.deepEqual([twice.status, twice.data], [409, { error: 'already' }]);
  assert.equal((await call('GET', '/v1/requests', { token: tokens.bruno })).data.requests[0].vouched, true);

  const self = DB.raw.prepare('INSERT INTO requests (service_id, provider_id, requester_id, character, title, created_at) VALUES (1, ?, ?, ?, ?, ?) RETURNING id').get(users.ana.id, users.ana.id, 'x', 't', clock - 2 * HOUR).id;
  assert.deepEqual((await vouch(tokens.ana, self)).data, { error: 'self' });

  const r2 = (await call('POST', '/v1/requests', { token: tokens.caio, body: { serviceId: anaService.id } })).data.request.id;
  advance(14 * DAY + 1);
  assert.equal((await vouch(tokens.caio, r2)).status, 404, 'over 14 days');
});

await test('vouch: a mesma pessoa conta uma vez; outra avaliação só depois de 30 dias; prestador bloqueado não recebe', async () => {
  const vouch = (requestId, stars = 5) => call('POST', '/v1/vouches', { token: tokens.bruno, body: { requestId, stars } });
  const fresh = async () => {
    const made = await call('POST', '/v1/services', { token: tokens.ana, body: ad(anaLink.id, { title: 'Mais um chefe', amount: 1, currency: 'exalted' }) });
    assert.equal(made.status, 200, made.text);
    const s = made.data.service;
    return (await call('POST', '/v1/requests', { token: tokens.bruno, body: { serviceId: s.id } })).data.request.id;
  };
  const r1 = await fresh();
  advance(HOUR);
  const again = await vouch(r1);
  assert.deepEqual([again.status, again.data], [409, { error: 'already' }], 'second vouch inside 30 days');
  assert.equal((await call('GET', '/v1/requests', { token: tokens.bruno })).data.requests.find((r) => r.id === r1).vouched, false);

  advance(16 * DAY);
  // Sessions last 30 days: sign in again.
  for (const name of ['ana', 'bruno', 'caio']) tokens[name] = await login(users[name]);
  const r2 = await fresh();
  advance(HOUR);
  DB.raw.prepare("UPDATE users SET status = 'banned' WHERE discord_id = ?").run(users.ana.id);
  assert.equal((await vouch(r2)).status, 404, 'banned provider');
  DB.raw.prepare("UPDATE users SET status = 'ok' WHERE discord_id = ?").run(users.ana.id);
  const ok = await vouch(r2, 5);
  assert.equal(ok.status, 200, ok.text);
  assert.deepEqual(ok.data.rep, { count: 1, average: null, tier: 'none' }, 'latest vouch replaces the old one');
  assert.equal(DB.raw.prepare('SELECT COUNT(*) n FROM vouches WHERE voter_id = ? AND provider_id = ?').get(users.bruno.id, users.ana.id).n, 2);
  assert.deepEqual({ ...DB.raw.prepare('SELECT rep_total, rep_good, rep_sum FROM users WHERE discord_id = ?').get(users.ana.id) }, { rep_total: 1, rep_good: 1, rep_sum: 5 });
});

await test('rep: um voto por pessoa, média só com 3+ e níveis 5/15/40/100 com cargo Bronze', async () => {
  // The migration's last line rebuilds the columns from the vouches table.
  const backfill = fs.readFileSync(path.join(DIR, 'migrate-001.sql'), 'utf8').split(/\r?\n/).find((l) => l.startsWith('UPDATE users'));
  const insert = DB.raw.prepare('INSERT INTO requests (service_id, provider_id, requester_id, character, title, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id');
  const vouchRow = DB.raw.prepare("INSERT INTO vouches (request_id, provider_id, voter_id, stars, text, source, created_at) VALUES (?, ?, ?, ?, '', 'app', ?)");
  const pid = '100000000000000050';
  DB.raw.prepare("INSERT INTO users (discord_id, name, created_at, updated_at) VALUES (?, 'p', ?, ?)").run(pid, clock, clock);
  let voter = 200000;
  const add = (stars, n = 1, provider = pid, voterId = null) => {
    for (let i = 0; i < n; i++) {
      const v = voterId || String(++voter);
      vouchRow.run(insert.get(1, provider, v, 'c', 't', clock).id, provider, v, stars, clock);
    }
  };
  const rep = async () => {
    DB.raw.exec(backfill);
    return (await call('GET', `/v1/rep/${pid}`)).data.rep;
  };
  assert.deepEqual((await call('GET', '/v1/rep/100000000000000099')).data.rep, { count: 0, average: null, tier: 'none' }, 'unknown user');
  add(5, 1, pid, '1');
  add(3, 1, pid, '1');
  assert.deepEqual(await rep(), { count: 0, average: null, tier: 'none' }, 'same voter: only the latest counts');
  add(5, 20, pid, '2');
  assert.deepEqual(await rep(), { count: 1, average: null, tier: 'none' }, '20 vouches of one voter = 1');
  add(4);
  assert.deepEqual(await rep(), { count: 2, average: 4, tier: 'none' });
  add(5, 3);
  assert.equal((await rep()).tier, 'bronze');
  add(5, 10);
  assert.equal((await rep()).tier, 'silver');
  add(5, 25);
  assert.equal((await rep()).tier, 'gold');
  add(5, 60);
  assert.equal((await rep()).tier, 'platinum');
  assert.equal((await call('GET', '/v1/rep/abc')).status, 404);

  // Fifth distinct good voter through the API crosses Bronze and gives the role.
  add(5, 3, users.ana.id);
  DB.raw.exec(backfill);
  const s = (await call('POST', '/v1/services', { token: tokens.ana, body: ad(anaLink.id, { type: 'campaign', title: 'Ajudo no ato 3', amount: 0.01, currency: 'chaos' }) })).data.service;
  const req = (await call('POST', '/v1/requests', { token: tokens.caio, body: { serviceId: s.id } })).data.request.id;
  advance(HOUR);
  const before = discordCalls(/roles\/700000000000000003$/, 'PUT').length;
  const v = await call('POST', '/v1/vouches', { token: tokens.caio, body: { requestId: req, stars: 4 } });
  assert.deepEqual(v.data.rep, { count: 5, average: 4.8, tier: 'bronze' });
  assert.equal(discordCalls(/members\/100000000000000001\/roles\/700000000000000003$/, 'PUT').length, before + 1);
  const me = await call('GET', '/v1/me', { token: tokens.ana });
  assert.deepEqual(me.data.rep, { count: 5, average: 4.8, tier: 'bronze' });
  assert.ok(me.data.services.every((x) => x.rep.count === 5));
});

await test('serviços: só anuncia com personagem conferido; /v1/me traz o link do Discord', async () => {
  autoVerify = false;
  try {
    const l = (await call('POST', '/v1/links', { token: tokens.caio, body: { character: 'CaioSemSelo', account: 'Caio#0003', league: 'Standard' } })).data.link;
    const r = await call('POST', '/v1/services', { token: tokens.caio, body: ad(l.id, { type: 'other', title: 'Ajudo no ato 1' }) });
    assert.deepEqual([r.status, r.data], [409, { error: 'not_verified' }]);
    env.VERIFY_URL = 'https://discord.com/channels/1/2';
    assert.equal((await call('GET', '/v1/me', { token: tokens.caio })).data.verifyUrl, 'https://discord.com/channels/1/2');
    env.VERIFY_URL = 'https://evil.example/x';
    assert.equal((await call('GET', '/v1/me', { token: tokens.caio })).data.verifyUrl, null);
    delete env.VERIFY_URL;
    await call('DELETE', `/v1/links/${l.id}`, { token: tokens.caio });
  } finally {
    autoVerify = true;
  }
});

// ---------- Discord interactions ----------

await test('discord: assinatura errada 401, PING responde 1', async () => {
  const bad = await interact({ type: 1 }, { badSig: true });
  assert.equal(bad.status, 401);
  const none = await call('POST', '/discord', { body: '{"type":1}' });
  assert.equal(none.status, 401);
  const ping = await interact({ type: 1 });
  assert.deepEqual([ping.status, ping.data], [200, { type: 1 }]);
});

await test('discord: /ligar, /personagem, /servico, /pedir, /vouch e /rep', async () => {
  const ligar = await interact(slash(users.bruno, 'ligar', [], { locale: 'en-US' }));
  assert.equal(ligar.data.type, 4);
  assert.equal(ligar.data.data.flags, 64);
  assert.equal(ligar.data.data.components[0].components[0].url, `${BASE}/oauth/start`);
  assert.match(ligar.data.data.content, /Click/);

  const stranger = { id: '100000000000000077', username: 'x' };
  const notLinked = await interact(slash(stranger, 'servico', []));
  assert.match(notLinked.data.data.content, /\/ligar/);

  const add = await interact(slash(users.bruno, 'personagem', [{ name: 'adicionar', type: 1, options: [o('nome', 'BrunoBoss'), o('conta', 'Bruno#0001'), o('liga', 'Standard')] }]));
  assert.match(add.data.data.content, /BrunoBoss/);
  const taken = await interact(slash(users.bruno, 'personagem', [{ name: 'adicionar', type: 1, options: [o('nome', 'segundo'), o('conta', 'Bruno#0001'), o('liga', 'Standard')] }]));
  assert.match(taken.data.data.content, /outra pessoa/);

  const servico = (preco, moeda, tipo = 'boss') => interact(slash(users.bruno, 'servico', [o('tipo', tipo), o('titulo', 'Mato chefes'), o('preco', preco, 10), o('moeda', moeda), o('personagem', 'brunoboss')]));
  for (const [preco, moeda, tipo] of [['2 ex', 'exalted'], [2.005, 'exalted'], [0, 'exalted'], [2, 'gold'], [2, 'exalted', 'gold']]) {
    assert.match((await servico(preco, moeda, tipo)).data.data.content, /inválido/, `${preco} ${moeda} ${tipo}`);
  }
  const svc = await servico(2, 'exalted');
  assert.match(svc.data.data.content, /ID \d+/);
  const row = DB.raw.prepare('SELECT kind, type, amount, currency, qty, days, from_min, to_min, tz, price FROM services WHERE id = ?').get(Number(/ID (\d+)/.exec(svc.data.data.content)[1]));
  assert.deepEqual({ ...row }, { kind: 'service', type: 'boss', amount: 2, currency: 'exalted', qty: null, days: null, from_min: null, to_min: null, tz: null, price: '' }, 'Discord may skip the schedule');
  const card = JSON.parse(discordCalls(/channels\/800000000000000001\/messages/).at(-1).body).embeds[0];
  assert.equal(card.title, 'Mato chefes');
  assert.equal(card.fields[0].value, '**2** Exalted');
  assert.ok(!card.fields.some((x) => x.name.startsWith('Horário')), 'no schedule field');
  // /servico goes through the same per-kind cap.
  assert.match((await servico(2, 'exalted')).data.data.content, /ID \d+/);
  assert.equal((await servico(2, 'exalted')).data.data.content, 'Você já tem 2 serviços no ar. Apague um para anunciar outro.');

  // /pedir only looks at services: a newer bulk ad of the same character is skipped.
  const brunoLink = DB.raw.prepare("SELECT id FROM links WHERE character = 'BrunoBoss'").get().id;
  assert.equal((await call('POST', '/v1/services', { token: tokens.bruno, body: bulk(brunoLink) })).status, 200);
  const pedir = await interact(slash(users.ana, 'pedir', [o('personagem', 'BrunoBoss')]));
  assert.match(pedir.data.data.content, /@BrunoBoss .*Mato chefes.*\(2 Exalted\)/);
  const own = await interact(slash(users.bruno, 'pedir', [o('personagem', 'BrunoBoss')]));
  assert.match(own.data.data.content, /você mesmo/);

  const early = await interact(slash(users.ana, 'vouch', [o('usuario', users.bruno.id, 6), o('estrelas', 5, 4)]));
  assert.match(early.data.data.content, /cedo/);
  advance(HOUR);
  const v = await interact(slash(users.ana, 'vouch', [o('usuario', users.bruno.id, 6), o('estrelas', 5, 4), o('texto', 'Top')]));
  assert.match(v.data.data.content, /Avaliação enviada/);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM vouches WHERE source = 'discord'").get().n, 1);
  const none = await interact(slash(users.ana, 'vouch', [o('usuario', users.bruno.id, 6), o('estrelas', 5, 4)]));
  assert.match(none.data.data.content, /14 dias/);

  const rep = await interact(slash(users.caio, 'rep', [{ name: 'personagem', type: 1, options: [o('nome', 'brunoboss')] }]));
  assert.equal(rep.data.data.flags, undefined, 'public reply');
  assert.match(rep.data.data.embeds[0].description, /\*\*1\*\*/);
  const repUser = await interact(slash(users.caio, 'rep', [{ name: 'usuario', type: 1, options: [o('usuario', users.ana.id, 6)] }], { locale: 'en-US' }));
  assert.equal(repUser.data.data.embeds[0].title, 'Ana');
  assert.match(repUser.data.data.embeds[0].description, /Bronze/);
});

await test('discord: /conferir só equipe; botão aprovar marca conferido e dá o cargo', async () => {
  DB.raw.prepare('UPDATE links SET verified_at = NULL, verified_by = NULL WHERE id = ?').run(anaLink.id);
  const args = [o('usuario', users.ana.id, 6), o('personagem', 'ançelote_1')];
  const refused = await interact(slash(users.bruno, 'conferir', args));
  assert.match(refused.data.data.content, /equipe/);
  const r = await interact(slash(users.staff, 'conferir', args, { roles: [STAFF_ROLE] }));
  assert.equal(r.data.type, 4);
  assert.equal(r.data.data.flags, undefined, 'public for the ticket');
  const code = /GDE ([A-Z]{8})/.exec(r.data.data.content)[1];
  assert.match(r.data.data.content, /\n```\n(@\S+ )?GDE [A-Z]{8}\n```$/, 'whisper line ready to paste');
  const button = r.data.data.components[0].components[0];
  assert.deepEqual([button.custom_id, button.label], [`approve:${code}`, 'Aprovar']);
  const en = await interact(slash(users.staff, 'conferir', args, { roles: [STAFF_ROLE], locale: 'en-US' }));
  assert.equal(en.data.data.components[0].components[0].label, 'Aprovar', 'Portuguese for everyone');
  assert.match(en.data.data.content, /^<@\d+>, falta pouco:\n1\. Entre no jogo com \*\*.+\*\*\.\n2\. Copie a linha abaixo e cole no chat do jogo.+\.\n3\. Avise aqui quando mandar\.\nA linha vale por 30 minutos\.\n```/);
  const unknown = await interact(slash(users.staff, 'conferir', [o('usuario', users.ana.id, 6), o('personagem', 'Ninguem_Aqui')], { roles: [STAFF_ROLE] }));
  assert.equal(unknown.data.data.flags, 64, 'only staff sees it');
  assert.match(unknown.data.data.content, /^\*\*Ninguem\\_Aqui\*\* ainda não está cadastrado no app\. .+Meus personagens\. Depois, use \/conferir de novo\.$/);
  const unknownEn = await interact(slash(users.staff, 'conferir', [o('usuario', users.ana.id, 6), o('personagem', 'Ninguem_Aqui')], { roles: [STAFF_ROLE], locale: 'en-US' }));
  assert.match(unknownEn.data.data.content, /is not registered in the app yet\. .+My characters\. Then use \/conferir again\.$/);

  const click = (u, roles) => interact({ type: 3, id: '3', token: 't', locale: 'pt-BR', member: { user: { id: u.id }, roles }, data: { custom_id: `approve:${code}`, component_type: 2 } });
  const nonStaff = await click(users.bruno, []);
  assert.equal(nonStaff.data.data.flags, 64);
  assert.equal(DB.raw.prepare('SELECT verified_at FROM links WHERE id = ?').get(anaLink.id).verified_at, null);
  const ok = await click(users.staff, [STAFF_ROLE]);
  assert.equal(ok.data.type, 7);
  assert.deepEqual(ok.data.data.components, []);
  assert.match(ok.data.data.content, new RegExp(`foi conferido por <@${users.staff.id}>\\. <@${users.ana.id}>, abra o app em Serviços e clique em Atualizar`));
  assert.deepEqual(ok.data.data.allowed_mentions, { parse: [], users: [users.ana.id] }, 'pings the owner only');
  const link = DB.raw.prepare('SELECT verified_at, verified_by FROM links WHERE id = ?').get(anaLink.id);
  assert.deepEqual({ ...link }, { verified_at: clock, verified_by: users.staff.id });
  assert.equal(discordCalls(/members\/100000000000000001\/roles\/700000000000000002$/, 'PUT').length, 1);
  const me = await call('GET', '/v1/me', { token: tokens.ana });
  assert.equal(me.data.links.find((l) => l.id === anaLink.id).verified, true);
  const reuse = await click(users.staff, [STAFF_ROLE]);
  assert.match(reuse.data.data.content, /venceu/);
});

await test('discord: /banir bloqueia escrita e esconde; /desbanir; /desligar apaga tudo', async () => {
  const staff = { roles: [STAFF_ROLE] };
  const linkedOff = () => discordCalls(/members\/100000000000000002\/roles\/700000000000000001$/, 'DELETE').length;
  const linkedOn = () => discordCalls(/members\/100000000000000002\/roles\/700000000000000001$/, 'PUT').length;
  const offBefore = linkedOff();
  const ban = await interact(slash(users.staff, 'banir', [o('usuario', users.bruno.id, 6), o('motivo', 'golpe')], staff));
  assert.match(ban.data.data.content, /bloqueado/);
  assert.equal(linkedOff(), offBefore + 1, 'ban removes the roles');
  // The ban ends the session and takes the ads down.
  const w = await call('POST', '/v1/links', { token: tokens.bruno, body: { character: 'Outro', account: 'Bruno#0001', league: 'Standard' } });
  assert.equal(w.status, 401);
  for (const t of ['sessions', 'services']) {
    assert.equal(DB.raw.prepare(`SELECT COUNT(*) n FROM ${t} WHERE discord_id = ?`).get(users.bruno.id).n, 0, t);
  }
  advance(61e3);
  const list = await call('GET', '/v1/services?league=Standard');
  assert.ok(!list.data.services.some((s) => s.owner.id === users.bruno.id));
  const out = await interact(slash(users.bruno, 'desligar'));
  assert.match(out.data.data.content, /bloqueada/);
  const onBefore = linkedOn();
  await interact(slash(users.staff, 'desbanir', [o('usuario', users.bruno.id, 6)], staff));
  assert.equal(DB.raw.prepare('SELECT status FROM users WHERE discord_id = ?').get(users.bruno.id).status, 'ok');
  assert.equal(linkedOn(), onBefore + 1, 'unban gives the linked role back');

  const anaBronzeOff = () => discordCalls(/members\/100000000000000001\/roles\/700000000000000003$/, 'DELETE').length;
  const bronzeOffBefore = anaBronzeOff();
  // A received rating must survive /desligar: give bruno one before he leaves.
  const caioToBruno = DB.raw.prepare('INSERT INTO requests (service_id, provider_id, requester_id, character, title, qty, created_at) VALUES (NULL, ?, ?, ?, ?, NULL, ?) RETURNING id').get(users.bruno.id, users.caio.id, 'Bruno_X', 'Teste', clock);
  DB.raw.prepare("INSERT INTO vouches (request_id, provider_id, voter_id, stars, text, source, created_at) VALUES (?, ?, ?, 1, 'golpe', 'app', ?)").run(caioToBruno.id, users.bruno.id, users.caio.id, clock);
  const receivedBefore = DB.raw.prepare('SELECT COUNT(*) n FROM vouches WHERE provider_id = ?').get(users.bruno.id).n;
  const del = await interact(slash(users.bruno, 'desligar'));
  assert.match(del.data.data.content, /apagados/);
  for (const t of ['users', 'links', 'services', 'sessions']) {
    assert.equal(DB.raw.prepare(`SELECT COUNT(*) n FROM ${t} WHERE discord_id = ?`).get(users.bruno.id).n, 0, t);
  }
  assert.equal(DB.raw.prepare('SELECT COUNT(*) n FROM vouches WHERE voter_id = ?').get(users.bruno.id).n, 0, 'ratings he gave are gone');
  assert.equal(DB.raw.prepare('SELECT COUNT(*) n FROM vouches WHERE provider_id = ?').get(users.bruno.id).n, receivedBefore, 'ratings he received stay');
  assert.deepEqual((await call('GET', `/v1/rep/${users.ana.id}`)).data.rep, { count: 4, average: 4.8, tier: 'none' }, "bruno's vouch for ana is gone");
  assert.equal(anaBronzeOff(), bronzeOffBefore + 1, 'ana falls below Bronze and loses the role');
  assert.equal((await call('GET', '/v1/me', { token: tokens.bruno })).status, 401);
  await login(users.bruno);
  assert.equal(DB.raw.prepare('SELECT rep_total FROM users WHERE discord_id = ?').get(users.bruno.id).rep_total, receivedBefore, 'back with his ratings, the 1-star included');

  const apagar = await interact(slash(users.staff, 'apagar', [o('servico_id', anaService.id, 4)], staff));
  assert.match(apagar.data.data.content, /apagado/);
});

await test('oauth: /oauth/start recusa (429) quando há logins demais abertos e apaga os velhos', async () => {
  DB.raw.exec('DELETE FROM oauth_states');
  const put = DB.raw.prepare('INSERT INTO oauth_states (state, challenge, discord_id, created_at) VALUES (?, NULL, NULL, ?)');
  for (let i = 0; i < 50; i++) put.run(`old${i}`, clock - 11 * 60e3);
  for (let i = 0; i < 2000; i++) put.run(`new${i}`, clock - 60e3);
  const { challenge } = await pkce();
  const r = await call('GET', `/oauth/start?challenge=${challenge}`);
  assert.equal(r.status, 429);
  assert.match(r.text, /Too many sign-ins/);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM oauth_states WHERE state LIKE 'old%'").get().n, 0, 'old states deleted');
  assert.equal(DB.raw.prepare('SELECT COUNT(*) n FROM oauth_states').get().n, 2000, 'nothing written');
  DB.raw.exec("DELETE FROM oauth_states WHERE state = 'new0'");
  assert.equal((await call('GET', `/oauth/start?challenge=${challenge}`)).status, 302);
  assert.equal((await call('GET', `/oauth/start?challenge=${challenge}`)).status, 429);
  DB.raw.exec('DELETE FROM oauth_states');

  // One address cannot spend the global cap: 30 a day, then the busy page.
  DB.raw.exec("DELETE FROM limits WHERE kind = 'login'");
  const from = { headers: { 'cf-connecting-ip': '203.0.113.7' } };
  for (let i = 0; i < 30; i++) assert.equal((await call('GET', '/oauth/start', from)).status, 302);
  assert.equal((await call('GET', '/oauth/start', from)).status, 429);
  assert.equal((await call('GET', '/oauth/start', { headers: { 'cf-connecting-ip': '203.0.113.8' } })).status, 302);
  const keys = DB.raw.prepare("SELECT discord_id FROM limits WHERE kind = 'login'").all().map((r) => r.discord_id);
  assert.ok(keys.every((k) => k.startsWith('ip:') && !k.includes('203.0.113')), 'only a hash is kept');
  DB.raw.exec('DELETE FROM oauth_states');
});

// ---------- scheduled ----------

await test('cron: limpa vencidos e registra os comandos do servidor', async () => {
  DB.raw.prepare("INSERT INTO oauth_states (state, challenge, discord_id, created_at) VALUES ('old', NULL, NULL, ?)").run(clock - 2 * DAY);
  DB.raw.prepare("INSERT INTO verify_codes (code, link_id, staff_id, expires_at) VALUES ('ABCDEFGH', 1, 'x', ?)").run(clock - 1);
  DB.raw.prepare("INSERT INTO limits (discord_id, day, kind, count) VALUES ('x', '2000-01-01', 'link', 1)").run();
  DB.raw.prepare("INSERT INTO sessions (token_hash, discord_id, expires_at) VALUES ('h', 'x', ?)").run(clock - 1);
  DB.raw.prepare('UPDATE services SET expires_at = ? WHERE id = (SELECT MIN(id) FROM services)').run(clock - 1);
  const n = calls.length;
  await worker.scheduled({ cron: '0 6 * * *', scheduledTime: clock }, env, { waitUntil() {} });
  for (const [t, w] of [['oauth_states', "state = 'old'"], ['verify_codes', "code = 'ABCDEFGH'"], ['limits', "day = '2000-01-01'"], ['sessions', "token_hash = 'h'"], ['services', 'expires_at <= ' + clock]]) {
    assert.equal(DB.raw.prepare(`SELECT COUNT(*) n FROM ${t} WHERE ${w}`).get().n, 0, t);
  }
  const reg = calls.slice(n).filter((c) => c.method === 'PUT' && /\/applications\/500000000000000001\/guilds\/600000000000000001\/commands$/.test(c.url));
  assert.equal(reg.length, 1);
  const body = JSON.parse(reg[0].body);
  assert.deepEqual(body, JSON.parse(JSON.stringify(mod.COMMANDS)));
  const names = body.map((c) => c.name).sort();
  assert.deepEqual(names, ['apagar', 'banir', 'conferir', 'desbanir', 'desligar', 'liberar', 'ligar', 'pedir', 'personagem', 'remover-avaliacao', 'rep', 'servico', 'vouch']);
  const walk = (list) => list.every((c) => c.description.length <= 100 && c.description_localizations['en-US'] && /^[a-z_-]{1,32}$/.test(c.name) && walk(c.options || []));
  for (const c of body) {
    const req = (c.options || []).map((x) => x.required !== false);
    assert.ok(req.indexOf(false) === -1 || !req.slice(req.indexOf(false)).includes(true), `${c.name}: required options first`);
  }
  assert.ok(walk(body), 'names and en-US descriptions');
  const servico = body.find((c) => c.name === 'servico');
  const required = servico.options.map((x) => x.required !== false);
  assert.deepEqual(required, [true, true, true, true, true, false], 'required options come first');
  assert.deepEqual(servico.options.map((x) => x.name), ['tipo', 'titulo', 'preco', 'moeda', 'personagem', 'detalhes']);
  assert.deepEqual(servico.options[0].choices.map((x) => x.value), ['ascendancy', 'boss', 'atlas', 'maps', 'campaign', 'craft', 'other']);
  assert.ok(servico.options[0].choices.every((x) => x.name_localizations['en-US']), 'en-US names');
  assert.equal(servico.options[2].type, 10, 'preco is a NUMBER');
  assert.deepEqual(servico.options[3].choices.map((x) => x.value), ['exalted', 'chaos', 'divine', 'mirror']);
});

await test('discord: botão Pedir no post anota o pedido e devolve o sussurro', async () => {
  const press = (id, customId) => interact({ type: 3, id: '4', token: 't', locale: 'pt-BR', member: { user: { id }, roles: [] }, data: { custom_id: customId, component_type: 2 } });
  DB.raw.prepare("INSERT OR IGNORE INTO users (discord_id, name, status, created_at, updated_at) VALUES ('100000000000000055', 'Dani', 'ok', ?, ?)").run(clock, clock);
  const svc = DB.raw.prepare("SELECT s.id, l.character FROM services s JOIN links l ON l.id = s.link_id WHERE s.kind = 'service' AND s.expires_at > ? LIMIT 1").get(clock);
  const before = DB.raw.prepare('SELECT COUNT(*) AS n FROM requests WHERE requester_id = ?').get('100000000000000055').n;
  const r1 = await press('100000000000000055', `ask:${svc.id}`);
  assert.equal(r1.data.data.flags, 64, 'only the clicker sees it');
  assert.match(r1.data.data.content, new RegExp(`\\n\`\`\`\\n@${svc.character} Olá, quero contratar seu serviço ".+" por \\d+ \\w+ \\(Guia do Exilado\\)\\.\\n\`\`\``));
  assert.match(r1.data.data.content, /15 minutos/);
  const enPress = await interact({ type: 3, id: '4', token: 't', locale: 'en-US', member: { user: { id: '100000000000000055' }, roles: [] }, data: { custom_id: `ask:${svc.id}`, component_type: 2 } });
  assert.match(enPress.data.data.content, /^Pedido anotado\./, 'Portuguese even for en-US');
  assert.equal(DB.raw.prepare('SELECT COUNT(*) AS n FROM requests WHERE requester_id = ?').get('100000000000000055').n, before + 1, 'request recorded');
  await press('100000000000000055', `ask:${svc.id}`);
  assert.equal(DB.raw.prepare('SELECT COUNT(*) AS n FROM requests WHERE requester_id = ?').get('100000000000000055').n, before + 1, 'same ad twice = one request');
  const sell = DB.raw.prepare("SELECT s.id, s.min_qty FROM services s WHERE s.kind = 'sell' AND s.expires_at > ? LIMIT 1").get(clock);
  if (sell) {
    const r2 = await press('100000000000000055', `ask:${sell.id}`);
    assert.match(r2.data.data.content, new RegExp(`quero comprar ${sell.min_qty}x `), 'bulk asks for the minimum');
  }
  const stranger = await press('100000000000000066', `ask:${svc.id}`);
  assert.match(stranger.data.data.content, /\/ligar/);
  assert.match((await press('100000000000000055', 'ask:999999')).data.data.content, /./);
  assert.match((await press('100000000000000055', 'ask:x')).data.data.content, /./);
});

await test('sair: logout tira do ar os anúncios da pessoa', async () => {
  const t = await login(users.duda);
  const link = await call('POST', '/v1/links', { token: t, body: { character: 'Duda_Sai', account: 'Duda#0004', league: 'Standard' } });
  assert.equal(link.status, 200, link.text);
  const made = await call('POST', '/v1/services', { token: t, body: ad(link.data.link.id, { title: 'Some ao sair' }) });
  assert.equal(made.status, 200, made.text);
  const listed = () => call('GET', '/v1/services?league=Standard').then((r) => r.data.services.some((s) => s.id === made.data.service.id));
  assert.ok(await listed());
  assert.deepEqual((await call('POST', '/v1/logout', { token: t })).data, { ok: true });
  assert.equal(DB.raw.prepare('SELECT COUNT(*) n FROM services WHERE discord_id = ?').get(users.duda.id).n, 0);
  assert.ok(!(await listed()), 'gone from the list right away');
});

// ---------- hardening: rate limits, IP buckets, leagues, vouch rules, staff commands ----------

const fakeLimiter = (deny = () => false) => {
  const keys = [];
  return {
    keys,
    async limit({ key }) {
      keys.push(key);
      return { success: !deny(key) };
    },
  };
};
const STAFF = { roles: [STAFF_ROLE] };
const clearTable = (sql) => DB.raw.exec(sql);

await test('limite: sem binding não limita; binding negando dá 429 busy com Retry-After antes do D1', async () => {
  assert.equal((await call('GET', '/v1/services?league=Standard')).status, 200, 'no binding = no check');
  env.RL_PUBLIC = fakeLimiter(() => true);
  const q0 = DB.stats.queries;
  const pub = await call('GET', '/v1/services?league=Standard', { headers: { 'cf-connecting-ip': '198.51.100.4' } });
  assert.deepEqual([pub.status, pub.data, pub.headers.get('retry-after')], [429, { error: 'busy' }, '60']);
  assert.equal((await call('GET', `/v1/rep/${users.ana.id}`)).status, 429, '/v1/rep is public too');
  assert.equal(DB.stats.queries, q0, 'no D1 read when over the limit');
  assert.equal(env.RL_PUBLIC.keys[0], '198.51.100.4');
  const ping = await interact({ type: 1 });
  assert.equal(ping.status, 200, '/discord is not keyed by address');
  delete env.RL_PUBLIC;

  env.RL_AUTH = fakeLimiter((k) => k.startsWith('ip:'));
  const q1 = DB.stats.queries;
  const pre = await call('GET', '/v1/me', { token: tokens.ana });
  assert.deepEqual([pre.status, pre.data], [429, { error: 'busy' }]);
  assert.equal(DB.stats.queries, q1, 'the address check runs before the session lookup');
  env.RL_AUTH = fakeLimiter((k) => k.startsWith('u:'));
  const per = await call('GET', '/v1/me', { token: tokens.ana });
  assert.equal(per.status, 429);
  assert.ok(env.RL_AUTH.keys.includes(`u:${users.ana.id}`), 'then keyed by the Discord id');
  delete env.RL_AUTH;

  env.RL_OAUTH = fakeLimiter(() => true);
  const o1 = await call('GET', '/oauth/start');
  assert.deepEqual([o1.status, o1.headers.get('retry-after')], [429, '60']);
  assert.match(o1.text, /Too many sign-ins/, 'a page, not JSON, in the login window');
  assert.equal((await call('POST', '/oauth/claim', { body: {} })).data.error, 'busy');
  delete env.RL_OAUTH;
});

await test('limite: IPv6 conta pelo /64 (com :: e zeros à esquerda); IPv4 como está', async () => {
  env.RL_OAUTH = fakeLimiter();
  const key = async (ip) => {
    await call('GET', '/oauth/start', { headers: { 'cf-connecting-ip': ip } });
    return env.RL_OAUTH.keys.at(-1);
  };
  assert.equal(await key('2001:db8:1:2::1'), '2001:db8:1:2::/64');
  assert.equal(await key('2001:0DB8:0001:0002:ffff:eeee:dddd:9'), '2001:db8:1:2::/64');
  assert.equal(await key('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(await key('::1'), '0:0:0:0::/64');
  assert.equal(await key('::ffff:203.0.113.9'), '203.0.113.9');
  assert.equal(await key('203.0.113.10'), '203.0.113.10');
  assert.equal(await key('1:2:3::4::5'), 'unknown');
  assert.equal(await key('zz::1'), 'unknown');
  delete env.RL_OAUTH;
  // The daily login cap shares the bucket: another address in the same /64 is the same person.
  clearTable("DELETE FROM limits WHERE kind = 'login'");
  for (let i = 0; i < 30; i++) assert.equal((await call('GET', '/oauth/start', { headers: { 'cf-connecting-ip': `2001:db8:aa:bb::${i + 1}` } })).status, 302);
  assert.equal((await call('GET', '/oauth/start', { headers: { 'cf-connecting-ip': '2001:db8:aa:bb:1:2:3:4' } })).status, 429);
  assert.equal((await call('GET', '/oauth/start', { headers: { 'cf-connecting-ip': '2001:db8:aa:bc::1' } })).status, 302, 'next /64 is someone else');
  clearTable('DELETE FROM oauth_states');
});

await test('oauth: sem DISCORD_CLIENT_SECRET a entrada fecha (sem cair na chave pública); BASE_URL fixa o redirect', async () => {
  const secret = env.DISCORD_CLIENT_SECRET;
  delete env.DISCORD_CLIENT_SECRET;
  assert.equal((await call('GET', '/oauth/start')).status, 500);
  env.DISCORD_CLIENT_SECRET = secret;
  const res = await worker.fetch(new Request('https://evil.example/oauth/start', { headers: { 'cf-connecting-ip': '192.0.2.50' } }), env, { waitUntil() {} });
  assert.equal(new URL(res.headers.get('location')).searchParams.get('redirect_uri'), `${BASE}/oauth/callback`, 'Host header is ignored');
  const noBase = { ...env };
  delete noBase.BASE_URL;
  const res2 = await worker.fetch(new Request(`${BASE}/oauth/start`, { headers: { 'cf-connecting-ip': '192.0.2.51' } }), noBase, { waitUntil() {} });
  assert.equal(new URL(res2.headers.get('location')).searchParams.get('redirect_uri'), 'https://guia-servicos.zahduk.workers.dev/oauth/callback');
  clearTable('DELETE FROM oauth_states');
});

await test('lista: liga validada; liga inventada responde vazio sem ir ao D1; LEAGUES opcional restringe', async () => {
  for (const bad of ['Std  Dois', '-Liga', "'Liga", 'L', 'a'.repeat(41), 'Liga\u200b']) {
    assert.equal((await call('GET', `/v1/services?league=${encodeURIComponent(bad)}`)).status, 400, bad);
  }
  advance(61e3);
  await call('GET', '/v1/services?league=Standard');
  const q0 = DB.stats.queries;
  const made = await call('GET', `/v1/services?league=${encodeURIComponent('Liga Inventada 42')}`);
  assert.deepEqual([made.status, made.data.services], [200, []]);
  assert.equal(DB.stats.queries, q0, 'answered from the known-leagues memo');
  env.LEAGUES = 'Standard, Rise of the Abyssal';
  assert.equal((await call('GET', `/v1/services?league=${encodeURIComponent('Dawn of the Hunt')}`)).status, 400);
  assert.equal((await call('GET', '/v1/services?league=Standard')).status, 200);
  delete env.LEAGUES;
  // A call with credentials never reads or fills the shared edge copy.
  advance(61e3);
  const c0 = { ...cacheLog };
  assert.equal((await call('GET', '/v1/services?league=Standard&kind=sell', { token: tokens.ana })).status, 200);
  assert.deepEqual([cacheLog.match, cacheLog.put], [c0.match, c0.put]);
});

await test('vouch: conta nova com personagem conferido avalia; até 8 avaliações de quem não tem personagem conferido por prestador em 24 h; pedidos trazem kind', async () => {
  const provider = '100000000000000077';
  DB.raw.prepare("INSERT INTO users (discord_id, name, created_at, updated_at) VALUES (?, 'Prov', ?, ?)").run(provider, clock, clock);
  const reqFor = (requester, qty = null, at = clock - 20 * 60e3) =>
    DB.raw
      .prepare('INSERT INTO requests (service_id, provider_id, requester_id, character, title, qty, created_at) VALUES (999999, ?, ?, ?, ?, ?, ?) RETURNING id')
      .get(provider, requester, 'Prov_Char', 'Teste', qty, at).id;
  // 60 days old: young for the 90-day rule.
  const young = { id: String(BigInt(clock - 1420070400000 - 60 * DAY) << 22n), username: 'jovem' };
  const t = await login(young);
  const vote = (token, requestId) => call('POST', '/v1/vouches', { token, body: { requestId, stars: 5 } });
  const r1 = reqFor(young.id);
  assert.deepEqual((await vote(t, r1)).data, { error: 'young' }, 'no verified character yet');
  const link = (await call('POST', '/v1/links', { token: t, body: { character: 'Jovem_Ok', account: 'Jovem#0001', league: 'Standard' } })).data.link;
  verifyLink('id = ?', link.id);
  assert.equal((await vote(t, r1)).status, 200, 'a staff-verified character is enough');

  const reqs = await call('GET', '/v1/requests', { token: t });
  assert.equal(reqs.data.requests.find((r) => r.id === r1).kind, 'service', 'ad gone, no qty: service');
  reqFor(young.id, 3);
  assert.equal((await call('GET', '/v1/requests', { token: t })).data.requests.find((r) => r.qty === 3).kind, 'sale', 'ad gone, qty: sale');

  const fill = DB.raw.prepare("INSERT INTO vouches (request_id, provider_id, voter_id, stars, text, source, created_at) VALUES (?, ?, ?, 5, '', 'app', ?)");
  for (let i = 0; i < 8; i++) fill.run(reqFor(`30000000000000000${i}`), provider, `30000000000000000${i}`, clock);
  // Caio has a verified character: throwaway voters cannot lock real customers out.
  assert.ok(DB.raw.prepare('SELECT 1 FROM links WHERE discord_id = ? AND verified_at IS NOT NULL').get(users.caio.id));
  assert.equal((await vote(tokens.caio, reqFor(users.caio.id))).status, 200, 'verified voters always count');
  const hugo = { id: '100000000000000084', username: 'hugo' };
  const th = await login(hugo);
  const r2 = reqFor(hugo.id);
  const capped = await vote(th, r2);
  assert.deepEqual([capped.status, capped.data], [429, { error: 'limit' }], 'ninth weak vote in a day');
  advance(DAY + 1);
  assert.equal((await vote(await login(hugo), r2)).status, 200, 'rolling 24 h');
});

await test('pedidos: kind vem do anúncio (venda = sale, serviço = service)', async () => {
  const gil = { id: '100000000000000083', username: 'gil' };
  const g = await login(gil);
  const link = (await call('POST', '/v1/links', { token: g, body: { character: 'Gil_Vende', account: 'Gil#0001', league: 'Standard' } })).data.link;
  const sell = (await call('POST', '/v1/services', { token: g, body: bulk(link.id) })).data.service;
  const svc = (await call('POST', '/v1/services', { token: g, body: ad(link.id) })).data.service;
  const t = await login(users.caio);
  const a = await call('POST', '/v1/requests', { token: t, body: { serviceId: sell.id, qty: sell.minQty } });
  assert.equal(a.data.request.kind, 'sale', a.text);
  const b = await call('POST', '/v1/requests', { token: t, body: { serviceId: svc.id } });
  assert.equal(b.data.request.kind, 'service', b.text);
  const list = (await call('GET', '/v1/requests', { token: t })).data.requests;
  assert.equal(list.find((r) => r.id === a.data.request.id).kind, 'sale');
  assert.equal(list.find((r) => r.id === b.data.request.id).kind, 'service');
});

await test('discord: /remover-avaliacao por ID e por prestador + avaliador recalcula a reputação', async () => {
  const provider = '100000000000000077';
  const repNow = async () => (await call('GET', `/v1/rep/${provider}`)).data.rep.count;
  const start = await repNow();
  const one = DB.raw.prepare('SELECT request_id FROM vouches WHERE provider_id = ? AND voter_id = ?').get(provider, '100000000000000084').request_id;
  const refused = await interact(slash(users.caio, 'remover-avaliacao', [o('avaliacao_id', one, 4)]));
  assert.match(refused.data.data.content, /equipe/);
  const byId = await interact(slash(users.staff, 'remover-avaliacao', [o('avaliacao_id', one, 4)], STAFF));
  assert.match(byId.data.data.content, /1 avaliação removida/);
  assert.equal(await repNow(), start - 1);
  assert.equal(DB.raw.prepare('SELECT vouched FROM requests WHERE id = ?').get(one).vouched, 1, 'request stays rated');
  const pair = await interact(slash(users.staff, 'remover-avaliacao', [o('prestador', provider, 6), o('avaliador', '300000000000000001', 6)], STAFF));
  assert.match(pair.data.data.content, /removida/);
  assert.equal(await repNow(), start - 2);
  const none = await interact(slash(users.staff, 'remover-avaliacao', [o('prestador', provider, 6)], STAFF));
  assert.match(none.data.data.content, /inválido/);
  const gone = await interact(slash(users.staff, 'remover-avaliacao', [o('avaliacao_id', 987654, 4)], STAFF));
  assert.match(gone.data.data.content, /Não encontrei/);
});

await test('discord: /liberar solta personagem não conferido; /conferir aprovado tira o personagem de quem não provou', async () => {
  const eva = { id: '100000000000000081', username: 'eva' };
  const fabio = { id: '100000000000000082', username: 'fabio' };
  tokens.eva = await login(eva);
  tokens.fabio = await login(fabio);
  const squat = await call('POST', '/v1/links', { token: tokens.eva, body: { character: 'Nome_Bom', account: 'Eva#0001', league: 'Standard' } });
  assert.equal(squat.status, 200);
  assert.equal((await call('POST', '/v1/links', { token: tokens.fabio, body: { character: 'Nome_Bom', account: 'Fabio#0001', league: 'Standard' } })).status, 409);
  const freed = await interact(slash(users.staff, 'liberar', [o('personagem', 'nome_bom')], STAFF));
  assert.match(freed.data.data.content, /liberado/);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM links WHERE character_key = 'nome_bom'").get().n, 0);
  const mine = await call('POST', '/v1/links', { token: tokens.fabio, body: { character: 'Nome_Bom', account: 'Fabio#0001', league: 'Standard' } });
  assert.equal(mine.status, 200);
  verifyLink('id = ?', mine.data.link.id);
  assert.match((await interact(slash(users.staff, 'liberar', [o('personagem', 'Nome_Bom')], STAFF))).data.data.content, /já foi conferido/);

  await call('POST', '/v1/links', { token: tokens.eva, body: { character: 'Outro_Nome', account: 'Eva#0001', league: 'Standard' } });
  const args = [o('usuario', fabio.id, 6), o('personagem', 'Outro_Nome')];
  assert.match((await interact(slash(users.staff, 'conferir', args, STAFF))).data.data.content, /inválido/, 'account needed to take it over');
  const r = await interact(slash(users.staff, 'conferir', [...args, o('conta', 'Fabio#0001')], STAFF));
  const code = /GDE ([A-Z]{8})/.exec(r.data.data.content)[1];
  const ok = await interact({ type: 3, id: '3', token: 't', locale: 'pt-BR', member: { user: { id: users.staff.id }, roles: [STAFF_ROLE] }, data: { custom_id: `approve:${code}`, component_type: 2 } });
  assert.equal(ok.data.type, 7, ok.text);
  const link = DB.raw.prepare("SELECT discord_id, account, verified_by FROM links WHERE character_key = 'outro_nome'").get();
  assert.deepEqual({ ...link }, { discord_id: fabio.id, account: 'Fabio#0001', verified_by: users.staff.id });
});

await test('discord: /apagar e /banir apagam o cartão do anúncio no canal', async () => {
  const t = await login(users.duda);
  const link = (await call('POST', '/v1/links', { token: t, body: { character: 'Duda_Card', account: 'Duda#0004', league: 'Standard' } })).data.link;
  const made = await call('POST', '/v1/services', { token: t, body: ad(link.id, { title: 'Cartão some' }) });
  assert.equal(made.status, 200, made.text);
  const row = DB.raw.prepare('SELECT post_channel, post_message FROM services WHERE id = ?').get(made.data.service.id);
  assert.equal(row.post_channel, '800000000000000001');
  assert.match(row.post_message, /^\d{17,20}$/);
  await interact(slash(users.staff, 'apagar', [o('servico_id', made.data.service.id, 4)], STAFF));
  assert.equal(discordCalls(new RegExp(`/channels/800000000000000001/messages/${row.post_message}$`), 'DELETE').length, 1);

  const again = await call('POST', '/v1/services', { token: t, body: ad(link.id, { title: 'Outro cartão' }) });
  assert.equal(again.status, 200, again.text);
  const row2 = DB.raw.prepare('SELECT post_message FROM services WHERE id = ?').get(again.data.service.id);
  await interact(slash(users.staff, 'banir', [o('usuario', users.duda.id, 6), o('motivo', 'teste')], STAFF));
  assert.equal(discordCalls(new RegExp(`/messages/${row2.post_message}$`), 'DELETE').length, 1);
  await interact(slash(users.staff, 'desbanir', [o('usuario', users.duda.id, 6)], STAFF));
});

await test('antes do migrate-005: /apagar, /banir, /liberar e /conferir seguem funcionando', async () => {
  const old = fakeD1(fs.readFileSync(path.join(DIR, 'schema.sql'), 'utf8'));
  for (const [t, col] of [['services', 'post_channel'], ['services', 'post_message'], ['verify_codes', 'claimant_id'], ['verify_codes', 'account']]) old.raw.exec(`ALTER TABLE ${t} DROP COLUMN ${col}`);
  const realDb = env.DB;
  env.DB = old;
  try {
    const u = { id: '100000000000000091', username: 'ivo' };
    const t = await login(u);
    const link = (await call('POST', '/v1/links', { token: t, body: { character: 'Ivo_Antigo', account: 'Ivo#0001', league: 'Standard' } })).data.link;
    // autoVerify writes to the main fake DB, so verify here by hand.
    old.raw.prepare('UPDATE links SET verified_at = ? WHERE id = ?').run(clock, link.id);
    const made = await call('POST', '/v1/services', { token: t, body: ad(link.id, { title: 'Sem coluna' }) });
    assert.equal(made.status, 200, made.text);
    old.raw.prepare('UPDATE links SET verified_at = NULL WHERE id = ?').run(link.id);
    const r = await interact(slash(users.staff, 'conferir', [o('usuario', u.id, 6), o('personagem', 'Ivo_Antigo')], STAFF));
    const code = /GDE ([A-Z]{8})/.exec(r.data.data.content)[1];
    const ok = await interact({ type: 3, id: '3', token: 't', locale: 'pt-BR', member: { user: { id: users.staff.id }, roles: [STAFF_ROLE] }, data: { custom_id: `approve:${code}`, component_type: 2 } });
    assert.equal(ok.data.type, 7, ok.text);
    assert.match((await interact(slash(users.staff, 'apagar', [o('servico_id', made.data.service.id, 4)], STAFF))).data.data.content, /apagado/);
    assert.equal((await call('POST', '/v1/services', { token: t, body: ad(link.id, { title: 'Outro sem coluna' }) })).status, 200);
    assert.match((await interact(slash(users.staff, 'banir', [o('usuario', u.id, 6), o('motivo', 'teste')], STAFF))).data.data.content, /bloqueado/);
    assert.equal(old.raw.prepare('SELECT COUNT(*) n FROM services WHERE discord_id = ?').get(u.id).n, 0);
    await interact(slash(users.staff, 'desbanir', [o('usuario', u.id, 6)], STAFF));
    const t2 = await login(u);
    await call('POST', '/v1/links', { token: t2, body: { character: 'Ivo_Solto', account: 'Ivo#0001', league: 'Standard' } });
    assert.match((await interact(slash(users.staff, 'liberar', [o('personagem', 'Ivo_Solto')], STAFF))).data.data.content, /liberado/);
  } finally {
    env.DB = realDb;
  }
});

await test('discord: /conferir recusa personagem já conferido de outra pessoa', async () => {
  const held = DB.raw.prepare("SELECT character FROM links WHERE character_key = 'nome_bom'").get().character;
  const r = await interact(slash(users.staff, 'conferir', [o('usuario', '100000000000000081', 6), o('personagem', held), o('conta', 'Eva#0001')], STAFF));
  assert.match(r.data.data.content, /já está ligado a outra pessoa/);
});

await test('erros não vazam detalhes', async () => {
  const brokenEnv = { ...env, DB: { prepare() { throw new Error('SQL secret detail'); }, batch() { throw new Error('x'); } } };
  const res = await worker.fetch(new Request(`${BASE}/v1/rep/100000000000000001`), brokenEnv, { waitUntil() {} });
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: 'server' });
});

console.log(errors ? `\n${errors} de ${checked} teste(s) falharam.` : `servicos-worker: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
