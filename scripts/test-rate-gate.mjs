// Usage: npm run test:rate-gate
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { TradeClient, TradeError, RateGate } = require('../main/src/trade/trade.cjs');

let errors = 0;
let checked = 0;
const realNow = Date.now;
let clock = 1_000_000;
Date.now = () => clock;
const test = async (name, fn) => {
  checked++;
  clock = 1_000_000;
  try {
    await fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${String(err.message).split('\n').join('\n  ')}`);
  }
};

const fill = (gate, n) => {
  for (let i = 0; i < n; i++) gate.record();
};

function fakeClient() {
  const c = Object.create(TradeClient.prototype);
  c.log = () => {};
  c.cache = new Map();
  c.gates = {
    search: new RateGate([{ max: 5, period: 10 }, { max: 15, period: 60 }]),
    fetch: new RateGate([{ max: 12, period: 4 }, { max: 16, period: 12 }]),
    exchange: new RateGate([{ max: 5, period: 15 }, { max: 10, period: 90 }]),
  };
  c.calls = [];
  c.httpOrAnonymous = async (url, init) => {
    c.calls.push(init.gate);
    c.gates[init.gate].record();
    return { id: 'q', result: [], total: 0 };
  };
  return c;
}

await test('livre: não espera', () => {
  const g = new RateGate([{ max: 5, period: 10 }]);
  fill(g, 4);
  assert.equal(g.waitMs(), 0);
});

await test('cheio: espera até o pedido mais antigo sair da janela', () => {
  const g = new RateGate([{ max: 2, period: 10 }]);
  g.record();
  clock += 3000;
  g.record();
  assert.equal(g.waitMs(), 7000);
  clock += 7000;
  assert.equal(g.waitMs(), 0);
});

await test('peekMs dá a mesma resposta e não muda as listas', () => {
  const g = new RateGate([{ max: 2, period: 10 }, { max: 3, period: 60 }]);
  fill(g, 2);
  clock += 11_000;
  const before = g.rules.map((r) => r.hits.length);
  assert.equal(g.peekMs(), 0);
  assert.deepEqual(g.rules.map((r) => r.hits.length), before);
  g.record();
  assert.equal(g.peekMs(), 49_000);
  assert.equal(g.peekMs(), g.waitMs());
});

await test('sync: troca as regras pelas do site e soma os pedidos que ele contou', () => {
  const g = new RateGate([{ max: 99, period: 99 }]);
  g.sync(new Headers({ 'x-rate-limit-rules': 'Ip', 'x-rate-limit-ip': '3:10:60,10:60:300', 'x-rate-limit-ip-state': '3:10:0,1:60:0' }));
  assert.deepEqual(g.rules.map((r) => [r.max, r.period, r.hits.length]), [[3, 11, 3], [10, 61, 1]]);
  assert.equal(g.waitMs(), 11_000);
});

await test('sync: o mesmo limite guarda os pedidos já anotados', () => {
  const g = new RateGate([]);
  const h = new Headers({ 'x-rate-limit-rules': 'Ip', 'x-rate-limit-ip': '5:10:60', 'x-rate-limit-ip-state': '1:10:0' });
  g.sync(h);
  g.record();
  g.record();
  g.sync(h);
  assert.equal(g.rules[0].hits.length, 3);
});

await test('sync: restrito bloqueia pelo tempo pedido', () => {
  const g = new RateGate([{ max: 5, period: 10 }]);
  g.sync(new Headers({ 'x-rate-limit-rules': 'Ip,Account', 'x-rate-limit-ip': '5:10:60', 'x-rate-limit-ip-state': '6:10:60', 'x-rate-limit-account': '8:10:60', 'x-rate-limit-account-state': '1:10:0' }));
  assert.equal(g.rules.length, 2);
  assert.equal(g.waitMs(), 60_000);
  assert.equal(g.peekMs(), 60_000);
});

await test('sync sem cabeçalhos não muda nada', () => {
  const g = new RateGate([{ max: 5, period: 10 }]);
  g.sync(new Headers({}));
  assert.equal(g.rules[0].max, 5);
});

await test('busca: anúncios sem vaga recusam antes de gastar a busca', async () => {
  const c = fakeClient();
  fill(c.gates.fetch, 12);
  await assert.rejects(c.search('Standard', { q: 1 }), (err) => err instanceof TradeError && err.retry === 4);
  assert.equal(c.calls.length, 0);
  assert.equal(c.gates.search.rules[0].hits.length, 0, 'nenhuma vaga de busca usada');
});

await test('busca: limite de buscas cheio recusa na hora', async () => {
  const c = fakeClient();
  fill(c.gates.search, 5);
  await assert.rejects(c.search('Standard', { q: 1 }), (err) => err.retry === 10);
  assert.equal(c.calls.length, 0);
});

await test('busca: espera curta (< 1,5 s) segue normalmente', async () => {
  const c = fakeClient();
  fill(c.gates.fetch, 12);
  clock += 3000; // fetch window frees in 1 s
  await c.search('Standard', { q: 1 });
  assert.deepEqual(c.calls, ['search']);
});

await test('busca do upgrader não usa a checagem (espera própria)', async () => {
  const c = fakeClient();
  fill(c.gates.fetch, 12);
  await c.search('Standard', { q: 2 }, { maxWaitMs: 15_000 });
  assert.deepEqual(c.calls, ['search']);
});

await test('busca em cache não é recusada', async () => {
  const c = fakeClient();
  await c.search('Standard', { q: 3 });
  fill(c.gates.fetch, 12);
  await c.search('Standard', { q: 3 });
  assert.equal(c.calls.length, 1);
});

await test('noCache: leitura do patrimônio não grava no cache do price check', async () => {
  const c = fakeClient();
  c.cache.set('search:Standardprice', { at: clock, value: { id: 'p' } });
  await c.search('Standard', { q: 9 }, { noCache: true, maxWaitMs: 15_000 });
  c.httpOrAnonymous = async () => ({ result: [{ id: 'a' }] });
  await c.fetchListings(['ab'], 'q1', { noCache: true });
  assert.deepEqual([...c.cache.keys()], ['search:Standardprice']);
  await c.search('Standard', { q: 9 }, { maxWaitMs: 15_000 });
  assert.equal(c.cache.size, 2, 'sem noCache continua gravando');
});

await test('troca: só olha o limite da troca', async () => {
  const c = fakeClient();
  fill(c.gates.fetch, 12);
  await c.exchange('Standard', { e: 1 });
  fill(c.gates.exchange, 4);
  await assert.rejects(c.exchange('Standard', { e: 2 }), (err) => err.retry === 15);
  assert.deepEqual(c.calls, ['exchange']);
});

await test('reserva: a leitura longa deixa vagas livres em cada regra', () => {
  const g = new RateGate([{ max: 5, period: 10 }, { max: 15, period: 60 }]);
  fill(g, 3);
  assert.equal(g.waitMs(2), 10_000, 'com reserva 2, 3 de 5 já é cheio');
  assert.equal(g.waitMs(), 0, 'sem reserva (price check) continua livre');
  assert.equal(g.peekMs(Date.now(), 2), 10_000);
  assert.equal(g.peekMs(), 0);
});

await test('reserva: regra pequena ainda deixa um pedido passar', () => {
  const g = new RateGate([{ max: 2, period: 10 }]);
  assert.equal(g.waitMs(5), 0);
  g.record();
  assert.equal(g.waitMs(5), 10_000);
});

await test('reserva: bloqueio do site vale para todos', () => {
  const g = new RateGate([{ max: 5, period: 10 }]);
  g.blockedUntil = clock + 30_000;
  assert.equal(g.waitMs(2), 30_000);
});

await test('http: espera cancelada para na hora e não gasta vaga', async () => {
  const c = Object.create(TradeClient.prototype);
  c.log = () => {};
  c.hostBlockedUntil = new Map();
  c.hasLogin = async () => false;
  c.gates = { fetch: new RateGate([{ max: 1, period: 10 }]) };
  Date.now = realNow;
  c.gates.fetch.record();
  const ctl = new AbortController();
  const p = c.http('https://pathofexile2.com/api/trade/fetch/ab?query=q&realm=poe2', { gate: 'fetch', maxWaitMs: 60_000, signal: ctl.signal });
  setTimeout(() => ctl.abort(), 20);
  await assert.rejects(p, (err) => err instanceof TradeError && err.code === 'cancelled');
  assert.equal(c.gates.fetch.rules[0].hits.length, 1);
});

await test('janela de verificação: só a página da checagem e as do Cloudflare', async () => {
  const { isSiteUrl } = require('../main/src/trade/trade-check-window.cjs');
  const ok = ['https://pathofexile2.com/api/trade/data/static', 'https://pathofexile2.com/api/trade/data/static?x=1', 'https://pathofexile2.com/cdn-cgi/challenge-platform/h/b', 'https://challenges.cloudflare.com/turnstile/v0/x'];
  const no = ['http://pathofexile2.com/api/trade/data/static', 'https://pathofexile2.com/login', 'https://pathofexile2.com/trade/search/poe2/Standard', 'https://pathofexile2.com.attacker.io/api/trade/data/static', 'https://evilpathofexile2.com/api/trade/data/static', 'https://www.pathofexile.com/api/trade/data/static', 'not a url'];
  for (const u of ok) assert.equal(isSiteUrl(u), true, u);
  for (const u of no) assert.equal(isSiteUrl(u), false, u);
});

await test('login vencido: com anonRetry false o pedido não sai de novo sem login', async () => {
  const c = Object.create(TradeClient.prototype);
  const sent = [];
  c.http = async (url, init) => {
    sent.push(!!init.forceAnonymous);
    throw Object.assign(new TradeError('401'), { status: 401, authExpired: true });
  };
  await assert.rejects(c.httpOrAnonymous('u', { gate: 'search' }, false), (e) => e.authExpired);
  assert.deepEqual(sent, [false]);
  sent.length = 0;
  await assert.rejects(c.httpOrAnonymous('u', { gate: 'search' }));
  assert.deepEqual(sent, [false, true], 'os outros chamadores continuam repetindo sem login');
});

await test('anúncios: noCache sempre pede e anonRetry chega no pedido', async () => {
  const c = fakeClient();
  c.spentTokens = new Set();
  const retries = [];
  c.httpOrAnonymous = async (url, init, anonRetry = true) => {
    c.calls.push(init.gate);
    retries.push(anonRetry);
    return { result: [{ id: 'a' }] };
  };
  await c.fetchListings(['ab12'], 'q1');
  await c.fetchListings(['ab12'], 'q1');
  assert.equal(c.calls.length, 1, 'sem noCache usa a memória');
  await c.fetchListings(['ab12'], 'q1', { noCache: true, anonRetry: false });
  assert.equal(c.calls.length, 2);
  assert.deepEqual(retries, [true, false]);
});

await test('poe.ninja com watch false não fica renovando em segundo plano', async () => {
  const c = Object.create(TradeClient.prototype);
  c.prices = new Map();
  let timers = 0;
  c.watchPrices = () => timers++;
  c.downloadPrices = async (entry) => (entry.value = { at: Date.now(), lines: {} });
  await c.ninja('Standard', 'Currency', false, { watch: false });
  assert.equal(timers, 0);
  assert.equal(c.prices.get('Standard:Currency').interest, 0);
  await c.ninja('Standard', 'Currency');
  assert.equal(timers, 1);
  assert.ok(c.prices.get('Standard:Currency').interest > 0);
});

await test('checagem de login tem limite próprio e respeita bloqueio do site', async () => {
  Date.now = () => clock;
  const c = Object.create(TradeClient.prototype);
  c.hostBlockedUntil = new Map();
  c.gates = { search: new RateGate([{ max: 5, period: 10 }]), auth: new RateGate([{ max: 3, period: 10 }]) };
  assert.equal(c.beginAuthCheck(), true, 'livre');
  assert.equal(c.gates.search.waitMs(), 0, 'não gasta vaga do price check');
  fill(c.gates.auth, 2);
  assert.equal(c.beginAuthCheck(), false, 'limite próprio');
  clock += 11_000;
  c.hostBlockedUntil.set('pathofexile2.com', clock + 5000);
  assert.equal(c.beginAuthCheck(), false, 'host bloqueado');
  clock += 6000;
  c.gates.search.blockedUntil = clock + 5000;
  assert.equal(c.beginAuthCheck(), false, 'busca bloqueada (429)');
  clock += 6000;
  assert.equal(c.beginAuthCheck(), true, 'liberado');
  c.endAuthCheck({ status: 429, headers: new Headers({ 'retry-after': '30' }) });
  assert.ok(c.gates.auth.blockedUntil >= clock + 30_000);
});

await test('busca ao vivo espera 429 do site, da busca e das páginas', async () => {
  Date.now = () => clock;
  const c = Object.create(TradeClient.prototype);
  c.hostBlockedUntil = new Map();
  c.gates = { search: new RateGate([{ max: 5, period: 10 }]), fetch: new RateGate([{ max: 12, period: 4 }]) };
  assert.ok(c.liveBlockedUntil() <= clock);
  c.gates.search.blockedUntil = clock + 9000;
  assert.equal(c.liveBlockedUntil(), clock + 9000, 'busca');
  c.gates.fetch.blockedUntil = clock + 12_000;
  c.hostBlockedUntil.set('pathofexile2.com', clock + 3000);
  assert.equal(c.liveBlockedUntil(), clock + 12_000);
});

Date.now = realNow;
console.log(`${checked - errors}/${checked} ok`);
if (errors) process.exit(1);
