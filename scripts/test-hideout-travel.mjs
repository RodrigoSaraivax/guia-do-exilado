// Usage: npm run test:travel
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { TradeClient } = require('../main/src/trade/trade.cjs');

function fakeClient(loggedIn = true) {
  const c = Object.create(TradeClient.prototype);
  c.log = () => {};
  c.spentTokens = new Set();
  c.hasLogin = async () => loggedIn;
  c.calls = [];
  c.http = async (url, init) => {
    c.calls.push({ url, init });
    return { success: true };
  };
  return c;
}

const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.abc_DEF-123.sig';

{
  const c = fakeClient();
  const r = await c.travelToHideout(TOKEN);
  assert.deepEqual(r, { success: true });
  assert.equal(c.calls.length, 1, 'um pedido por clique');
  const { url, init } = c.calls[0];
  assert.equal(url, 'https://pathofexile2.com/api/trade/whisper');
  assert.equal(init.method, 'POST');
  assert.deepEqual(init.body, { token: TOKEN });
  assert.equal(init.requireLogin, true, 'só com login');
  assert.equal(init.maxWaitMs, 0, 'não espera na fila (o código vence rápido)');
  assert.equal(init.gate, 'travel');
}

for (const bad of ['', 'curto', 'tem espaço no meio do token', '<script>alert(1)</script>xxxxxxxx', null, 42]) {
  const c = fakeClient();
  await assert.rejects(() => c.travelToHideout(bad), undefined, `recusa ${String(bad)}`);
  assert.equal(c.calls.length, 0, 'código inválido não vai ao site');
}

{
  const c = fakeClient(false);
  await assert.rejects(() => c.travelToHideout(TOKEN), (err) => err.code === 'login', 'sem login pede para entrar');
  assert.equal(c.calls.length, 0, 'sem login nada vai ao site');
}

{
  // Seller in another league: the site answers 400 and the token stays good (debug.log of 10/12/2026).
  const c = fakeClient();
  c.http = async () => {
    throw Object.assign(new Error('Invalid query; You must be online in the same league as the seller in order to secure and purchase the item'), { status: 400 });
  };
  await assert.rejects(() => c.travelToHideout(TOKEN), (err) => err.code === 'league' && err.status === 400 && !/Invalid query/.test(err.message), 'outra liga: aviso próprio');
  c.http = async () => {
    throw Object.assign(new Error('Invalid query'), { status: 400 });
  };
  await assert.rejects(() => c.travelToHideout(TOKEN), (err) => err.code !== 'league', 'outro 400 segue como antes');
}

{
  // The button only goes away when the site really used the token.
  const { travelSpent } = await import('../renderer/src/web/background/trade-site.ts');
  assert.equal(travelSpent({ ok: false, error: 'x', status: 400, code: 'league' }), false, 'outra liga mantém o botão');
  assert.equal(travelSpent({ ok: false, error: 'x', status: 400 }), true, 'outro 400 gasta o convite');
  assert.equal(travelSpent({ ok: false, error: 'x', status: 429 }), false, 'espera mantém o botão');
  assert.equal(travelSpent({ ok: true, data: { success: true } }), true, 'viagem feita gasta o convite');
}

console.log('viagem ao hideout: 15 testes OK');
