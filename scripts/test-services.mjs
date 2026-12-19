// Usage: npm run test:services
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const m = require('../main/src/services/services-model.cjs');
const { setLang } = require('../main/src/app/lang.cjs');

let checked = 0;
let errors = 0;
async function test(name, fn) {
  checked++;
  try {
    await fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${String(err.message).split('\n').join('\n  ')}`);
  }
}

const badInput = (fn) => assert.throws(fn, (e) => e instanceof m.ServiceError && e.code === 'bad_input');
const BASE = 'https://guia-servicos.zahduk.workers.dev';

await test('personagem: aceita letras com acento, números e _', () => {
  assert.deepEqual(m.validateLink('Exilado_Ção9', 'Nome#1234', 'Standard'), { character: 'Exilado_Ção9', account: 'Nome#1234', league: 'Standard' });
  assert.equal(m.validateLink('  Brasa  ', 'a#0001', "Hardcore Conquerors of Wraeclast").character, 'Brasa');
});

await test('personagem: recusa curto, longo, espaço e símbolo', () => {
  for (const c of ['ab', 'a'.repeat(24), 'dois nomes', 'Nome-1', 'x@y', '/kick', '']) badInput(() => m.validateLink(c, 'Nome#1234', 'Standard'));
});

await test('conta e liga: regras do servidor', () => {
  for (const a of ['Nome', 'Nome#123', 'No me#1234', '#1234', 'a'.repeat(33) + '#1234']) badInput(() => m.validateLink('Brasa', a, 'Standard'));
  for (const l of ['S', 'Liga/Nova', 'a'.repeat(41), '']) badInput(() => m.validateLink('Brasa', 'Nome#1234', l));
  assert.equal(m.needLeague("Dawn of the Hunt - SSF"), 'Dawn of the Hunt - SSF');
});

const SCHED = { days: 62, fromMin: 1140, toMin: 1380, tz: -180 };
const svc = (o = {}) => ({ linkId: 1, kind: 'service', type: 'boss', title: 'Arbiter of Ash', amount: 2, currency: 'divine', eta: '30m', needs: '', ...SCHED, details: '', ...o });
const bulk = (o = {}) => ({ linkId: 1, kind: 'sell', type: 'gold', title: 'Chaos Orb', amount: 0.3, currency: 'exalted', qty: 500, minQty: 50, ...SCHED, details: '', ...o });

await test('serviço: limpa e confere título, preço, prazo, horário e detalhes', () => {
  const ok = m.validateService(svc({ linkId: '7', title: '  Arbiter\u0000 of   Ash ', amount: '1.5', needs: ' 3 chaves ' }));
  assert.deepEqual(ok, { linkId: 7, kind: 'service', type: 'boss', title: 'Arbiter of Ash', amount: 1.5, currency: 'divine', eta: '30m', needs: '3 chaves', ...SCHED, details: '' });
  for (const t of ['atlas', 'campaign', 'ascendancy', 'maps', 'craft', 'other']) assert.equal(m.validateService(svc({ type: t })).type, t);
  badInput(() => m.validateService(svc({ type: 'pvp' })));
  badInput(() => m.validateService(svc({ type: 'gold' })));
  badInput(() => m.validateService(svc({ linkId: 0 })));
  badInput(() => m.validateService(svc({ title: 'ab' })));
  badInput(() => m.validateService(svc({ title: 'a'.repeat(61) })));
  badInput(() => m.validateService(svc({ details: 'x'.repeat(301) })));
  badInput(() => m.validateService(svc({ needs: 'x'.repeat(81) })));
  badInput(() => m.validateService(svc({ eta: '2h' })));
  badInput(() => m.validateService(svc({ eta: undefined })));
  badInput(() => m.validateService(svc({ kind: 'trade' })));
  badInput(() => m.validateService(null));
  // Service fields never carry a quantity.
  assert.equal('qty' in m.validateService(svc({ qty: 5, minQty: 1 })), false);
});

await test('preço: maior que 0, até 1 milhão, 2 casas, só as 4 moedas', () => {
  for (const a of [0.01, 1, 2.5, 999999.99, 1e6]) assert.equal(m.validateService(svc({ amount: a })).amount, a);
  for (const a of [0, -1, 0.001, 1.234, 1e6 + 1, NaN, Infinity, '', 'dois', '1e3', null]) badInput(() => m.validateService(svc({ amount: a })));
  for (const c of ['exalted', 'chaos', 'divine', 'mirror']) assert.equal(m.validateService(svc({ currency: c })).currency, c);
  for (const c of ['gold', 'Divine', '', undefined]) badInput(() => m.validateService(svc({ currency: c })));
});

await test('em quantidade: categoria, quantidade e mínimo', () => {
  const ok = m.validateService(bulk({ eta: '15m', needs: 'nada' }));
  assert.deepEqual(ok, { linkId: 1, kind: 'sell', type: 'gold', title: 'Chaos Orb', amount: 0.3, currency: 'exalted', qty: 500, minQty: 50, ...SCHED, details: '' });
  badInput(() => m.validateService(bulk({ kind: 'buy', type: 'waystone' })));
  assert.equal(m.needKind('sell'), 'sell');
  badInput(() => m.needKind('buy'));
  for (const t of ['abyss', 'gold', 'bases', 'expedition', 'relic', 'fragment', 'gem', 'tablet', 'trial', 'waystone', 'other']) assert.equal(m.validateService(bulk({ type: t })).type, t);
  badInput(() => m.validateService(bulk({ type: 'boss' })));
  for (const q of [0, -1, 1.5, 100001, '', null]) badInput(() => m.validateService(bulk({ qty: q, minQty: 1 })));
  for (const n of [0, 501, 2.5, null]) badInput(() => m.validateService(bulk({ minQty: n })));
  assert.equal(m.validateService(bulk({ qty: 100000, minQty: 100000 })).minQty, 100000);
  assert.equal(m.validateService(bulk({ qty: '10', minQty: '1' })).qty, 10);
});

await test('horário: dias, minutos e fuso obrigatórios pelo app', () => {
  assert.deepEqual(m.validateService(svc({ days: 127, fromMin: 1320, toMin: 120, tz: 840 })).days, 127);
  assert.equal(m.validateService(svc({ tz: -720 })).tz, -720);
  for (const d of [0, 128, 1.5, null]) badInput(() => m.validateService(svc({ days: d })));
  for (const t of [-1, 1440, 3.5, undefined]) {
    badInput(() => m.validateService(svc({ fromMin: t })));
    badInput(() => m.validateService(svc({ toMin: t })));
  }
  for (const z of [-721, 841, 1.5, undefined]) badInput(() => m.validateService(svc({ tz: z })));
});

await test('serviço: sem links, comandos ou menções', () => {
  for (const t of ['veja https://x.y', 'www.site.net', 'entra discord.gg/abc', 'loja.com/item', '/kick Nome', '@Nome oi']) badInput(() => m.validateService(svc({ type: 'other', title: t })));
  badInput(() => m.validateService(svc({ details: 'http://golpe' })));
  badInput(() => m.validateService(svc({ needs: 'loja.net' })));
  badInput(() => m.validateService(bulk({ title: 'compra em site.com' })));
  for (const d of ['loja.net', 'meusite.gg agora', 'bit.ly/x', 'bit . ly barato', 'entra no discord .gg/abc', 'discord . gg abc', 'chama @everyone', 'oi @here', 'vendo.shop']) {
    badInput(() => m.validateService(svc({ details: d })));
  }
  for (const d of ['Feito. Me chama, 1.5 div', 'T15+ e ato 3.', 'Craft.Rápido', 'boss.']) {
    assert.equal(m.validateService(svc({ details: d })).details, d);
  }
});

await test('filtro de links: igual ao do Worker', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../cloudflare/servicos/worker.js', import.meta.url), 'utf8');
  const worker = /const LINK_RE =\s*(\/.+\/[a-z]*);/.exec(src)[1];
  assert.equal(worker, String(m.LINK_RE));
});

await test('avaliação: 1 a 5 estrelas inteiras', () => {
  assert.deepEqual(m.validateVouch(3, 5, ' ótimo '), { requestId: 3, stars: 5, text: 'ótimo' });
  for (const s of [0, 6, 2.5, '4', null]) {
    if (s === '4') assert.equal(m.validateVouch(3, s, '').stars, 4);
    else badInput(() => m.validateVouch(3, s, ''));
  }
  badInput(() => m.validateVouch(-1, 5, ''));
});

await test('ids: só inteiros positivos', () => {
  assert.equal(m.cleanId(5), 5);
  assert.equal(m.cleanId('12'), 12);
  for (const v of [0, -1, 1.5, '1e3', '../1', 'abc', {}, Number.MAX_SAFE_INTEGER + 2]) assert.equal(m.cleanId(v), 0);
});

await test('corpo: no máximo 4 KB', () => {
  assert.equal(m.bodyOf({ a: 1 }), '{"a":1}');
  badInput(() => m.bodyOf({ a: 'x'.repeat(5000) }));
});

await test('sussurro: texto certo nos dois idiomas', () => {
  assert.equal(m.buildWhisper('BrasaViva', 'Trial 4', 'pt', 2, 'divine'), '@BrasaViva Olá, quero contratar seu serviço "Trial 4" por 2 Divine (Guia do Exilado).');
  assert.equal(m.buildWhisper('BrasaViva', 'Trial 4', 'en'), '@BrasaViva Hi, I want to hire your "Trial 4" service (Guia do Exilado).');
});

await test('sussurro: quebra de linha, aspas e comando no título não escapam', () => {
  const w = m.buildWhisper('Brasa', 'ok"\n/kick Fulano\r\n@outro', 'pt');
  assert.ok(w.startsWith('@Brasa '));
  assert.ok(!/[\r\n\u2028\u2029]/.test(w));
  assert.equal((w.match(/"/g) || []).length, 2);
  assert.ok(w.includes('ok /kick Fulano @outro'));
  assert.ok(!m.buildWhisper('Brasa', 'a\u2028b', 'en').includes('\u2028'));
});

await test('sussurro: personagem inválido não gera nada', () => {
  for (const c of ['/kick', 'Nome Dois', '@Nome', 'ab', 'x'.repeat(24), 'a\nb', '']) assert.equal(m.buildWhisper(c, 'Trial', 'pt'), '');
});

await test('sussurro: título longo cabe em 256', () => {
  const w = m.buildWhisper('x'.repeat(23), 'T'.repeat(400), 'pt');
  assert.ok(w.length <= m.WHISPER_MAX, `tamanho ${w.length}`);
  assert.ok(w.includes('…'));
  assert.ok(w.startsWith('@'));
  assert.ok(m.buildWhisper('x'.repeat(23), 'T'.repeat(400), 'en').length <= 256);
});

await test('sussurro em quantidade: anúncio de venda vira "quero comprar"', () => {
  assert.equal(m.buildBulkWhisper('BrasaViva', 'sell', 'Chaos Orb', 50, 0.3, 'exalted', 'pt'), '@BrasaViva Olá, quero comprar 50x Chaos Orb por 15 Exalted (Guia do Exilado).');
  assert.equal(m.buildBulkWhisper('BrasaViva', 'sell', 'Chaos Orb', 50, 0.3, 'exalted', 'en'), '@BrasaViva Hi, I want to buy 50x Chaos Orb for 15 Exalted (Guia do Exilado).');
  assert.equal(m.buildBulkWhisper('BrasaViva', 'sell', 'Breach Tablet', 3, 1.25, 'mirror', 'en'), '@BrasaViva Hi, I want to buy 3x Breach Tablet for 3.75 Mirror (Guia do Exilado).');
  assert.equal(m.buildBulkWhisper('BrasaViva', 'sell', 'Chaos Orb', 3, 0.33, 'chaos', 'pt'), '@BrasaViva Olá, quero comprar 3x Chaos Orb por 0,99 Chaos (Guia do Exilado).');
});

await test('sussurro em quantidade: entrada ruim não gera nada e não escapa da linha', () => {
  for (const args of [['/kick', 'sell', 'X', 1, 1, 'divine'], ['Brasa', 'service', 'X', 1, 1, 'divine'], ['Brasa', 'buy', 'X', 1, 1, 'divine'], ['Brasa', 'sell', 'X', 0, 1, 'divine'], ['Brasa', 'sell', 'X', 1.5, 1, 'divine'], ['Brasa', 'sell', 'X', 1, 0, 'divine'], ['Brasa', 'sell', 'X', 1, 1, 'gold']]) {
    assert.equal(m.buildBulkWhisper(...args, 'pt'), '', String(args));
  }
  const w = m.buildBulkWhisper('Brasa', 'sell', 'ok"\n/kick Fulano', 2, 1, 'divine', 'pt');
  assert.ok(w.startsWith('@Brasa ') && !/[\r\n"]/.test(w));
  const long = m.buildBulkWhisper('x'.repeat(23), 'sell', 'T'.repeat(400), 100000, 999999.99, 'mirror', 'en');
  assert.ok(long.length <= m.WHISPER_MAX && long.includes('…'), `tamanho ${long.length}`);
});

await test('pedido em quantidade: entre o mínimo e o total do anúncio', () => {
  const s = { kind: 'sell', qty: 100, minQty: 10 };
  assert.equal(m.needDealQty(s, 10), 10);
  assert.equal(m.needDealQty(s, 100), 100);
  for (const q of [9, 101, 0, 5.5, null, undefined, 'x']) badInput(() => m.needDealQty(s, q));
  assert.equal(m.needDealQty({ kind: 'service' }, 999), null);
  const listing = { kind: 'sell', character: 'Brasa', title: 'Rune', amount: 2, currency: 'exalted', qty: 10, minQty: 2 };
  assert.equal(m.whisperFor(listing, 'pt', 4), '@Brasa Olá, quero comprar 4x Rune por 8 Exalted (Guia do Exilado).');
  assert.equal(m.whisperFor({ ...listing, kind: 'buy' }, 'pt', 4), '', 'no whisper for the dropped buy side');
  assert.equal(m.whisperFor({ kind: 'service', character: 'Brasa', title: 'Trial' }, 'en', null), '@Brasa Hi, I want to hire your "Trial" service (Guia do Exilado).');
});

await test('PKCE: desafio = base64url(sha256(verificador))', () => {
  const v = m.makeVerifier();
  assert.match(v, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(v, m.makeVerifier());
  assert.equal(m.challengeOf(v), crypto.createHash('sha256').update(v).digest('base64url'));
  // RFC 7636 appendix B example.
  assert.equal(m.challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});

await test('login: só a página done do nosso Worker conta', () => {
  assert.equal(m.doneState(`${BASE}/oauth/done?state=abcdefgh12345678`, BASE), 'abcdefgh12345678');
  assert.equal(m.doneState(`http://guia-servicos.zahduk.workers.dev/oauth/done?state=abcdefgh12345678`, BASE), '');
  assert.equal(m.doneState(`https://evil.example/oauth/done?state=abcdefgh12345678`, BASE), '');
  assert.equal(m.doneState(`${BASE}/oauth/donex?state=abcdefgh12345678`, BASE), '');
  assert.equal(m.doneState(`${BASE}/oauth/done?state=<script>`, BASE), '');
  assert.equal(m.doneState('não é url', BASE), '');
});

await test('resposta: lista suja vira só anúncios válidos', () => {
  const good = { id: 1, kind: 'service', type: 'boss', title: 'Arbiter\nof Ash', amount: 2, currency: 'divine', qty: 9, minQty: 1, eta: '30m', needs: 'x'.repeat(100), schedule: { ...SCHED }, details: 'x'.repeat(500), league: 'Standard', character: 'Brasa', verified: 'yes', owner: { id: '123', name: 'brasa' }, rep: { count: 3, average: 9, tier: 'mythic' }, createdAt: 1, expiresAt: 2, price: 'velho' };
  const r = m.cleanServices({
    services: [good, { ...good, id: 'x' }, { ...good, type: 'pvp' }, { ...good, type: 'gold' }, { ...good, character: '/kick' }, { ...good, owner: { id: 'abc' } }, { ...good, amount: 0 }, { ...good, currency: 'gold' }, null, 'lixo', { __proto__: { id: 2 } }],
    at: 'ontem',
  });
  assert.equal(r.services.length, 1);
  const s = r.services[0];
  assert.equal(s.title, 'Arbiter of Ash');
  assert.equal(s.details.length, 300);
  assert.equal(s.needs.length, 80);
  assert.equal(s.qty, null);
  assert.equal(s.minQty, null);
  assert.equal('price' in s, false);
  assert.equal(s.verified, false);
  assert.deepEqual(s.schedule, SCHED);
  assert.deepEqual(s.rep, { count: 3, average: null, tier: 'none' });
  assert.ok(r.at > 0);
  assert.deepEqual(m.cleanServices('lixo').services, []);
  assert.equal(m.cleanServices({ services: Array.from({ length: 300 }, (_, i) => ({ ...good, id: i + 1 })) }).services.length, 100);
});

await test('resposta: anúncio em quantidade e horário sujo', () => {
  const good = { id: 5, kind: 'sell', type: 'gold', title: 'Chaos Orb', amount: 0.3, currency: 'exalted', qty: 500, minQty: 50, eta: '1h', needs: 'algo', schedule: null, details: '', league: 'Standard', character: 'Brasa', verified: true, owner: { id: '1', name: 'b' }, rep: null, createdAt: 1, expiresAt: 2 };
  const [s] = m.cleanServices({ services: [good] }).services;
  assert.equal(s.kind, 'sell');
  assert.equal(s.eta, null);
  assert.equal(s.needs, '');
  assert.equal(s.schedule, null);
  const bad = [{ ...good, type: 'boss' }, { ...good, qty: 0 }, { ...good, minQty: 501 }, { ...good, qty: null }, { ...good, kind: 'buy' }, { ...good, kind: 'buy', type: 'other' }];
  assert.equal(m.cleanServices({ services: bad }).services.length, 0);
  for (const sc of [{ ...SCHED, days: 0 }, { ...SCHED, fromMin: 1440 }, { ...SCHED, tz: 900 }, { ...SCHED, toMin: '10' }, 'x']) {
    assert.equal(m.cleanServices({ services: [{ ...good, schedule: sc }] }).services[0].schedule, null);
  }
  // A reply without kind is an old service.
  const { kind, ...old } = { ...good, type: 'boss' };
  assert.equal(m.cleanServices({ services: [old] }).services[0].kind, 'service');
});

await test('resposta: me, pedidos e claim', () => {
  const me = m.cleanMe({ user: { id: '42', name: 'eu\u0007' }, links: [{ id: 1, character: 'Brasa', account: 'a#0001', league: 'Standard', verified: true, verifiedAt: 5 }, { id: 2, character: 'x y' }], services: 'nada', rep: null });
  assert.equal(me.user.name, 'eu');
  assert.equal(me.links.length, 1);
  assert.deepEqual(me.services, []);
  assert.deepEqual(me.rep, { count: 0, average: null, tier: 'none' });
  assert.throws(() => m.cleanMe({ user: { id: 'abc' } }), (e) => e.code === 'server');
  const reqs = m.cleanRequests({ requests: [{ id: 3, serviceId: null, character: 'Brasa', title: 't', createdAt: 9, canVouch: 1, vouched: true }, { id: 0 }] });
  assert.deepEqual(reqs, [{ id: 3, serviceId: null, character: 'Brasa', title: 't', qty: null, kind: null, createdAt: 9, canVouch: false, vouched: true }]);
  assert.equal(m.cleanRequests({ requests: [{ id: 4, qty: 20 }] })[0].qty, 20);
  assert.equal(m.cleanRequests({ requests: [{ id: 5, kind: 'sale' }] })[0].kind, 'sale');
  assert.equal(m.cleanRequests({ requests: [{ id: 6, kind: 'service' }] })[0].kind, 'service');
  assert.equal(m.cleanRequests({ requests: [{ id: 7, kind: 'buy' }] })[0].kind, null);
  assert.equal(m.cleanClaim({ token: 'A'.repeat(43), user: { id: '1', name: 'n' } }).token, 'A'.repeat(43));
  assert.throws(() => m.cleanClaim({ token: 'curto' }), (e) => e.code === 'server');
  assert.throws(() => m.cleanClaim({ token: 'a b'.repeat(20) }), (e) => e.code === 'server');
});

await test('erros: código do servidor ou pelo status, texto nos dois idiomas', () => {
  assert.equal(m.codeOf(409, { error: 'taken' }), 'taken');
  assert.equal(m.codeOf(409, { error: 'full_service' }), 'full_service');
  assert.equal(m.codeOf(409, { error: 'full_sell' }), 'full_sell');
  assert.match(m.errorText('full_service'), /2 serviços/);
  assert.match(m.errorText('full_sell'), /4 vendas/);
  assert.equal(m.codeOf(401, null), 'login');
  assert.equal(m.codeOf(429, { error: 'qualquer' }), 'limit');
  assert.equal(m.codeOf(500, '<html>'), 'server');
  assert.equal(new m.ServiceError('inventado').code, 'server');
  setLang('pt-BR');
  const pt = m.errorText('focus');
  setLang('en');
  const en = m.errorText('focus');
  setLang('pt-BR');
  assert.equal(pt, 'Abra o jogo para sussurrar.');
  assert.equal(en, 'Open the game to whisper.');
  for (const c of ['bad_input', 'login', 'banned', 'not_found', 'taken', 'limit', 'full_service', 'full_sell', 'too_soon', 'self', 'already', 'server', 'offline', 'busy', 'failed', 'cancelled']) assert.ok(m.errorText(c).length > 5, c);
});

console.log(errors ? `\n${errors} de ${checked} teste(s) falharam.` : `serviços: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
