// Usage: npm run test:castles
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire, registerHooks } from 'node:module';

const require = createRequire(import.meta.url);
const castles = require('../main/src/castles/castles.cjs');
const { CastlesHistory, localDay, DAY_MS } = require('../main/src/castles/castles-history.cjs');
const { CastlesWatcher, NotifyOnce, castlesUrl, parseReply, diffCastles, pickNotifications, pickAlerts, nearbyCaptures, followedLosses, cleanFollowed, AUTO_MIN_MS, MANUAL_MIN_MS, NO_WAR_MS, PROBE_MS, MAX_BYTES } = castles;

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

const flush = () => new Promise((r) => setImmediate(r));

function fakeClock() {
  let now = Date.UTC(2026, 11, 17, 15, 0, 0);
  let seq = 0;
  const timers = new Map();
  return {
    now: () => now,
    timers: {
      set: (fn, ms) => {
        const id = ++seq;
        timers.set(id, { at: now + ms, fn });
        return id;
      },
      clear: (id) => timers.delete(id),
    },
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        const next = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].fn();
        await flush();
      }
      now = end;
      await flush();
    },
  };
}

function row(index, extra = {}) {
  return { index, block_x: index % 10, block_y: Math.floor(index / 10), captured: '2026-12-17T10:00:00Z', faction: 'Ezomyte', account: `Player${index}#1234`, relative_strength: 0.5, commanders: 10, adjacent_castle_indices: [], flags: {}, ...extra };
}

function reply(rows) {
  return { data: rows, meta: { last_update: '2026-12-17T14:59:00Z' } };
}

function response(status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body ?? {});
  return { status, ok: status >= 200 && status < 300, headers: { get: () => null }, text: async () => text };
}

function setup({ wants = true, account = '', league = 'Conquerors of Wraeclast' } = {}) {
  const clock = fakeClock();
  const calls = [];
  const updates = [];
  let next = () => response(200, reply([row(1), row(2)]));
  const opts = { wants, account, league };
  const w = new CastlesWatcher({
    fetch: async (url, init) => {
      calls.push({ url, init, at: clock.now() });
      return next(url);
    },
    now: clock.now,
    timers: clock.timers,
    getLeague: () => opts.league,
    getAccount: () => opts.account,
    wants: () => opts.wants,
    onUpdate: (u) => updates.push(u),
  });
  return { w, clock, calls, updates, opts, setReply: (fn) => (next = fn) };
}

await test('endereço só no host e na pasta da API', () => {
  assert.equal(castlesUrl('Conquerors of Wraeclast'), 'https://web.poecdn.com/api/endgame-castles/Conquerors%20of%20Wraeclast');
  assert.equal(castlesUrl('HC SSF Conquerors of Wraeclast'), 'https://web.poecdn.com/api/endgame-castles/HC%20SSF%20Conquerors%20of%20Wraeclast');
  for (const bad of ['', '..', '.', 'a/b', 'x?y', 'x#y', 'é'.repeat(3), 'a'.repeat(81)]) assert.throws(() => castlesUrl(bad), undefined, bad);
});

await test('resposta válida vira lista de castelos', () => {
  const r = parseReply(reply([row(2, { flags: { under_attack: true, blood_moon: 1, quiet: false } }), row(1, { relative_strength: 1, adjacent_castle_indices: [2, 2, 1] })]));
  assert.equal(r.updatedAt, '2026-12-17T14:59:00.000Z');
  assert.deepEqual(r.castles.map((c) => c.index), [1, 2]);
  const [a, b] = r.castles;
  assert.deepEqual(a, { index: 1, x: 1, y: 0, captured: '2026-12-17T10:00:00.000Z', faction: 'Ezomyte', account: 'Player1#1234', strength: 1, commanders: 10, adjacent: [2], flags: [], underAttack: false, bloodMoon: false });
  assert.deepEqual(b.flags, ['under_attack', 'blood_moon']);
  assert.equal(b.underAttack, true);
  assert.equal(b.bloodMoon, true);
});

await test('linhas ruins saem, formato errado é recusado inteiro', () => {
  const r = parseReply(reply([row(1), row(2, { faction: 'Vaal' }), row(3, { relative_strength: 2 }), row(4, { captured: 'ontem' }), row(5, { index: 1.5 }), row(6, { account: 7 }), row(7, { adjacent_castle_indices: null }), row(1, { faction: 'Karui' })]));
  // A strange account keeps the castle with no owner name.
  assert.deepEqual(r.castles.map((c) => [c.index, c.faction, c.account]), [[1, 'Ezomyte', 'Player1#1234'], [6, 'Ezomyte', '']]);
  for (const bad of [null, [], { data: {} }, { data: 'x' }, { data: [row(1)], meta: 'x' }, { data: [{ index: 1 }] }]) assert.throws(() => parseReply(bad), /shape/);
});

await test('vizinhos ficam pelo index oficial quando falta um (79)', () => {
  const rows = [row(78, { adjacent_castle_indices: [79, 80] }), row(80, { adjacent_castle_indices: [78, 79, 81] }), row(81, { adjacent_castle_indices: [80] })];
  const r = parseReply(reply(rows));
  assert.deepEqual(r.castles.map((c) => c.index), [78, 80, 81]);
  const byIndex = new Map(r.castles.map((c) => [c.index, c]));
  assert.deepEqual(byIndex.get(78).adjacent, [80]);
  assert.deepEqual(byIndex.get(80).adjacent, [78, 81]);
  // Position 1 in the list is index 80, never "castle 79".
  assert.equal(r.castles[1].index, 80);
});

await test('diferença entre leituras: conquistado, perdido, atacado e "meu"', () => {
  const me = 'Zed#0001';
  const prev = parseReply(reply([row(1, { account: 'Zed#0001' }), row(2), row(3), row(4, { account: 'zed#0001' })])).castles;
  const next = parseReply(reply([row(1, { faction: 'Karui', account: 'Other#9', captured: '2026-12-17T14:00:00Z' }), row(2, { flags: { underAttack: true } }), row(3, { faction: 'Maraketh', account: 'ZED#0001' }), row(4, { account: 'zed#0001', flags: { siege: true } })])).castles;
  const ev = diffCastles(prev, next, me, 123);
  assert.deepEqual(
    ev.map((e) => [e.kind, e.index, e.faction, e.previousFaction ?? null, e.mine]),
    [
      ['lost', 1, 'Karui', 'Ezomyte', true],
      ['attacked', 2, 'Ezomyte', null, false],
      ['captured', 3, 'Maraketh', 'Ezomyte', true],
      ['attacked', 4, 'Ezomyte', null, true],
    ],
  );
  assert.ok(ev.every((e) => e.at === 123));
  assert.deepEqual(diffCastles([], next, me, 1), []);
  assert.deepEqual(diffCastles(next, next, me, 1), []);
  assert.equal(diffCastles(prev, next, '', 1).some((e) => e.mine), false);
  assert.equal(diffCastles(prev, next, 'Zed', 1).some((e) => e.mine), false);
});

await test('404 = liga sem guerra, confere de novo em 30 min', async () => {
  const { w, clock, calls, setReply } = setup();
  setReply(() => response(404, 'not found'));
  w.update();
  await clock.advance(0);
  assert.equal(w.view().status, 'no-war');
  assert.equal(calls.length, 1);
  assert.equal(w.view().nextAt, clock.now() + NO_WAR_MS);
  await clock.advance(NO_WAR_MS - 1);
  assert.equal(calls.length, 1);
  await clock.advance(1);
  assert.equal(calls.length, 2);
});

await test('pedido sem dados pessoais, sem seguir redirecionamento', async () => {
  const { w, clock, calls } = setup({ account: 'Zed#0001' });
  w.update();
  await clock.advance(0);
  const { url, init } = calls[0];
  assert.equal(url, 'https://web.poecdn.com/api/endgame-castles/Conquerors%20of%20Wraeclast');
  assert.equal(init.redirect, 'error');
  assert.ok(!JSON.stringify(init.headers).includes('Zed'));
  assert.ok(!/Cookie|Authorization/i.test(Object.keys(init.headers).join(',')));
});

await test('nunca consulta sozinho em menos de 5 min', async () => {
  const { w, clock, calls } = setup();
  w.update();
  await clock.advance(0);
  assert.equal(calls.length, 1);
  for (let i = 0; i < 20; i++) w.update();
  await clock.advance(AUTO_MIN_MS - 1);
  assert.equal(calls.length, 1);
  await clock.advance(1);
  assert.equal(calls.length, 2);
  await clock.advance(AUTO_MIN_MS * 3);
  assert.equal(calls.length, 5);
  const gaps = calls.slice(1).map((c, i) => c.at - calls[i].at);
  assert.ok(gaps.every((g) => g >= AUTO_MIN_MS), String(gaps));
});

await test('só consulta quando algo precisa', async () => {
  const { w, clock, calls, opts } = setup({ wants: false });
  w.update();
  await clock.advance(AUTO_MIN_MS * 3);
  assert.equal(calls.length, 0);
  assert.equal(w.view().nextAt, 0);
  opts.wants = true;
  w.update();
  await clock.advance(0);
  assert.equal(calls.length, 1);
  opts.wants = false;
  w.update();
  await clock.advance(AUTO_MIN_MS * 3);
  assert.equal(calls.length, 1);
});

await test('uma conferência quieta 20 s depois de abrir', async () => {
  const { w, clock, calls } = setup({ wants: false });
  w.start();
  await clock.advance(PROBE_MS - 1);
  assert.equal(calls.length, 0);
  await clock.advance(1);
  assert.equal(calls.length, 1);
  assert.equal(w.view().status, 'ok');
  await clock.advance(AUTO_MIN_MS * 4);
  assert.equal(calls.length, 1);
});

await test('atualizar agora no máximo uma vez por minuto', async () => {
  const { w, clock, calls } = setup({ wants: false });
  assert.equal(await w.refresh(), true);
  assert.equal(calls.length, 1);
  assert.equal(await w.refresh(), false);
  await clock.advance(MANUAL_MIN_MS - 1);
  assert.equal(await w.refresh(), false);
  assert.equal(calls.length, 1);
  await clock.advance(1);
  assert.equal(await w.refresh(), true);
  assert.equal(calls.length, 2);
});

await test('erro guarda a última leitura e tenta de novo com espera crescente', async () => {
  const { w, clock, calls, setReply } = setup();
  w.update();
  await clock.advance(0);
  assert.equal(w.view().castles.length, 2);
  setReply(() => response(200, { data: 'quebrado' }));
  await clock.advance(AUTO_MIN_MS);
  assert.equal(w.view().status, 'error');
  assert.equal(w.view().error, 'shape');
  assert.equal(w.view().castles.length, 2);
  setReply(() => {
    throw new Error('offline');
  });
  const before = calls.length;
  await clock.advance(AUTO_MIN_MS);
  assert.equal(calls.length, before + 1);
  assert.equal(w.view().error, 'network');
  assert.equal(w.view().nextAt - clock.now(), 10 * 60 * 1000);
  setReply(() => response(200, 'x'.repeat(MAX_BYTES + 1)));
  await clock.advance(10 * 60 * 1000);
  assert.equal(w.view().error, 'size');
  setReply(() => response(200, reply([row(1)])));
  await clock.advance(20 * 60 * 1000);
  assert.equal(w.view().status, 'ok');
  assert.equal(w.view().castles.length, 1);
});

await test('leitura nova manda os eventos com a conta do jogador', async () => {
  const { w, clock, updates, setReply } = setup({ account: 'Player1#1234' });
  w.update();
  await clock.advance(0);
  assert.deepEqual(updates[0].events, []);
  setReply(() => response(200, reply([row(1, { faction: 'Karui', account: 'X#1' }), row(2)])));
  await clock.advance(AUTO_MIN_MS);
  assert.deepEqual(updates[1].events.map((e) => [e.kind, e.mine]), [['lost', true]]);
});

await test('ligas com guerra: só as do trade com o nome da liga, uma vez por sessão', async () => {
  const { w, calls, setReply } = setup({ wants: false });
  setReply((url) => (url.includes('HC%20') ? response(404, '') : response(200, reply([row(1)]))));
  const list = await w.checkLeagues(['Standard', 'Conquerors of Wraeclast', 'HC Conquerors of Wraeclast', 'SSF Conquerors of Wraeclast', 'a/b Conquerors of Wraeclast']);
  assert.deepEqual(list, ['Conquerors of Wraeclast', 'SSF Conquerors of Wraeclast']);
  assert.equal(calls.length, 3);
  await w.checkLeagues(['Conquerors of Wraeclast']);
  assert.equal(calls.length, 3);
});

await test('um aviso por castelo e por acontecimento', () => {
  const once = new NotifyOnce();
  const list = parseReply(reply([row(1, { flags: { under_attack: true } }), row(2)])).castles;
  const ev = [
    { at: 1, kind: 'attacked', index: 1, faction: 'Ezomyte', account: 'Me#1', mine: true },
    { at: 1, kind: 'lost', index: 2, faction: 'Karui', previousFaction: 'Ezomyte', account: 'X#1', mine: true },
    { at: 1, kind: 'captured', index: 2, faction: 'Karui', previousFaction: 'Ezomyte', account: 'X#1', mine: false },
    { at: 1, kind: 'attacked', index: 2, faction: 'Karui', account: 'X#1', mine: false },
  ];
  assert.deepEqual(pickNotifications(ev, list, {}, once).map((e) => e.kind), ['attacked', 'lost']);
  assert.deepEqual(pickNotifications(ev, list, {}, once), []);
  const recaptured = parseReply(reply([row(1, { flags: { under_attack: true }, captured: '2026-12-17T16:00:00Z' }), row(2)])).castles;
  assert.deepEqual(pickNotifications(ev, recaptured, {}, once).map((e) => e.kind), ['attacked']);
  assert.deepEqual(pickNotifications(ev, list, { notifyAttack: false, notifyLost: false }, new NotifyOnce()), []);
  assert.deepEqual(pickNotifications(ev, list, { notifyAttack: false }, new NotifyOnce()).map((e) => e.kind), ['lost']);
});

function memStore(initial = null) {
  const s = { data: initial, writes: 0, read: () => s.data, write: (d) => ((s.data = JSON.parse(JSON.stringify(d))), s.writes++, true) };
  return s;
}

await test('histórico: placar do começo do dia vira na troca de data', () => {
  let now = new Date(2026, 11, 17, 23, 50).getTime();
  const store = memStore();
  const h = new CastlesHistory({ store, now: () => now });
  const L = 'Conquerors of Wraeclast';
  const a = parseReply(reply([row(1), row(2), row(3, { faction: 'Karui' })])).castles;
  h.record(L, [], a);
  assert.deepEqual(h.view(L).dayStart, { Ezomyte: 2, Maraketh: 0, Karui: 1 });
  const b = parseReply(reply([row(1), row(2, { faction: 'Maraketh' }), row(3, { faction: 'Karui' })])).castles;
  h.record(L, [], b);
  assert.deepEqual(h.view(L).dayStart, { Ezomyte: 2, Maraketh: 0, Karui: 1 });
  now = new Date(2026, 11, 18, 0, 5).getTime();
  assert.equal(h.view(L).dayStart, null);
  h.record(L, [], b);
  assert.deepEqual(h.view(L).dayStart, { Ezomyte: 1, Maraketh: 1, Karui: 1 });
  assert.equal(store.data.leagues[0][1].day, localDay(now));
  const again = new CastlesHistory({ store, now: () => now });
  assert.deepEqual(again.view(L).dayStart, { Ezomyte: 1, Maraketh: 1, Karui: 1 });
  // A league seen with a war in an earlier run: the tab button can show before the first answer.
  assert.deepEqual([again.has(L), again.has('Standard')], [true, false]);
});

await test('histórico: eventos das últimas 24 h, mais novos primeiro, com teto', () => {
  let now = Date.UTC(2026, 11, 17, 12);
  const store = memStore();
  const h = new CastlesHistory({ store, now: () => now });
  const L = 'Conquerors of Wraeclast';
  const ev = (at, index) => ({ at, kind: 'captured', index, faction: 'Karui', previousFaction: 'Ezomyte', account: 'A#1', mine: false });
  h.record(L, [ev(now, 1)], []);
  now += 60_000;
  h.record(L, [ev(now, 2), { bad: true }], []);
  assert.deepEqual(h.view(L).events.map((e) => e.index), [2, 1]);
  now += DAY_MS;
  h.record(L, [ev(now, 3)], []);
  assert.deepEqual(h.view(L).events.map((e) => e.index), [3]);
  h.record(L, Array.from({ length: 300 }, (_, i) => ev(now, 100 + i)), []);
  assert.equal(h.view(L).events.length, 200);
  assert.ok(!JSON.stringify(store.data).includes('block_x'));
});

await test('histórico: arquivo estranho não quebra nem vira protótipo', () => {
  const store = memStore({ leagues: [['__proto__', { day: '2026-12-17', dayStart: { Ezomyte: 1, Maraketh: 1, Karui: 1 }, events: [{ at: 1, kind: 'x' }] }], ['bad/name', {}], 'lixo'] });
  const h = new CastlesHistory({ store, now: () => Date.UTC(2026, 11, 17, 12) });
  assert.deepEqual(h.view('__proto__').events, []);
  assert.equal({}.Ezomyte, undefined);
  assert.equal(h.leagues.has('bad/name'), false);
  const broken = new CastlesHistory({ store: { read: () => { throw new Error('io'); }, write: () => true } });
  assert.deepEqual(broken.view('Conquerors of Wraeclast'), { events: [], dayStart: null });
});

await test('guerra chegou perto: vizinho do meu castelo trocou de dono, um aviso por captura', () => {
  const me = 'Me#1111';
  const before = parseReply(reply([row(1, { account: me, adjacent_castle_indices: [2, 4] }), row(2), row(3), row(4, { account: 'Friend#2222' })])).castles;
  const after = parseReply(reply([row(1, { account: me, adjacent_castle_indices: [2, 4] }), row(2, { faction: 'Karui', account: 'Bad#3333', captured: '2026-12-17T15:00:00Z' }), row(3, { faction: 'Karui', account: 'Far#4444' }), row(4, { account: me })])).castles;
  const near = nearbyCaptures(before, after, me);
  assert.deepEqual(near.map((a) => [a.index, a.faction, a.previousFaction, a.near]), [[2, 'Karui', 'Ezomyte', 1]]);
  assert.deepEqual(nearbyCaptures([], after, me), []);
  assert.deepEqual(nearbyCaptures(before, after, ''), []);
  const once = new NotifyOnce();
  assert.equal(pickAlerts(near, 'near', {}, once).length, 1);
  assert.equal(pickAlerts(near, 'near', {}, once).length, 0);
  assert.equal(pickAlerts(near, 'near', { notifyAttack: false }, new NotifyOnce()).length, 0);
  const many = [1, 2, 3].map((index) => ({ index, captured: 'x' }));
  const o2 = new NotifyOnce();
  assert.equal(pickAlerts(many, 'near', {}, o2).length, 1);
  assert.equal(pickAlerts(many, 'near', {}, o2).length, 0);
});

await test('amigo seguido perdeu castelo', () => {
  const before = parseReply(reply([row(1, { account: 'Lobo#4004' }), row(2, { account: 'Tala#3003' }), row(3, { account: 'Lobo#4004' })])).castles;
  const after = parseReply(reply([row(1, { account: 'X#1234', faction: 'Karui' }), row(2, { account: 'Tala#3003' }), row(3, { account: 'lobo#4004' })])).castles;
  const lost = followedLosses(before, after, ['lobo#4004', 'Tala#3003']);
  assert.deepEqual(lost.map((a) => [a.index, a.account, a.faction]), [[1, 'lobo#4004', 'Karui']]);
  assert.deepEqual(followedLosses(before, after, []), []);
  // Following yourself must not add a second alert on top of the own-castle "lost" one.
  assert.deepEqual(followedLosses(before, after, ['lobo#4004', 'Tala#3003'], 'LOBO#4004'), []);
  assert.equal(pickAlerts(lost, 'friend', { notifyLost: false }, new NotifyOnce()).length, 0);
  assert.equal(pickAlerts(lost, 'friend', {}, new NotifyOnce()).length, 1);
  assert.deepEqual(cleanFollowed(['Ana#1234', 'ana#1234', 'bad', 7, 'Bia#9999 ', 'x'.repeat(80) + '#1234']), ['Ana#1234', 'Bia#9999']);
  assert.deepEqual(cleanFollowed('Ana#1234'), []);
});

await test('leitura nova manda os vizinhos e amigos para os avisos', async () => {
  const { clock, w, updates, setReply: setNext } = setup({ account: 'Me#1111' });
  w.getFollowed = () => ['P2#1234'];
  setNext(() => response(200, reply([row(1, { account: 'Me#1111', adjacent_castle_indices: [2] }), row(2, { account: 'P2#1234' })])));
  w.update();
  await clock.advance(0);
  setNext(() => response(200, reply([row(1, { account: 'Me#1111', adjacent_castle_indices: [2] }), row(2, { account: 'Z#1234', faction: 'Karui' })])));
  await clock.advance(AUTO_MIN_MS);
  const last = updates.at(-1);
  assert.deepEqual(last.near.map((a) => a.index), [2]);
  assert.deepEqual(last.friends.map((a) => a.account), ['P2#1234']);
});

// Pure helpers of the tab (TypeScript, loaded straight from the renderer).
registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const data = await import('../renderer/src/web/castles/castles-data.ts');
const paint = await import('../renderer/src/web/castles/castles-paint.ts');

const C = (index, faction, extra = {}) => ({ index, x: index, y: 0, captured: '2026-12-17T10:00:00.000Z', faction, account: '', strength: 0.5, commanders: 10, adjacent: [], flags: [], underAttack: false, bloodMoon: false, ...extra });

await test('tamanho do castelo pelos comandantes', () => {
  assert.deepEqual([0, 19, 20, 299, 300, 5000].map(data.castleTier), [0, 0, 1, 1, 2, 2]);
});

await test('mais expostos usam o index oficial', () => {
  // 79 does not exist: a neighbour list pointing at 80 must find castle 80, not the 80th row.
  const list = [
    C(78, 'Ezomyte', { adjacent: [80, 81], strength: 0.9 }),
    C(80, 'Karui', { adjacent: [78], strength: 0.1, commanders: 500 }),
    C(81, 'Maraketh', { adjacent: [78, 82], strength: 0.3, commanders: 0 }),
    C(82, 'Ezomyte', { adjacent: [81], strength: 0.2 }),
    C(83, 'Karui', { adjacent: [], strength: 0 }),
  ];
  assert.deepEqual(data.exposed(list, 'Ezomyte').map((c) => c.index), [82, 78]);
  assert.equal(data.frontCount(list, 'Ezomyte'), 2);
  assert.deepEqual(data.enemyNeighbours(list[0], data.indexMap(list)).map((c) => c.index), [80, 81]);
});

await test('melhor alvo: só inimigos vizinhos, pelo index oficial', () => {
  // 79 does not exist: adjacency to 80 must find castle 80.
  const list = [
    C(78, 'Ezomyte', { adjacent: [80, 81] }),
    C(80, 'Karui', { adjacent: [78], strength: 0.9, commanders: 400 }),
    C(81, 'Maraketh', { adjacent: [78], strength: 0.1, commanders: 0 }),
    C(83, 'Karui', { adjacent: [], strength: 0, commanders: 0 }),
  ];
  const best = data.bestTargets(list, 'Ezomyte');
  assert.deepEqual(best.map((b) => b.castle.index), [81, 80]);
  assert.deepEqual(best[0].from.map((c) => c.index), [78]);
  assert.equal(best[0].join, null);
  assert.equal(best[0].split, null);
  assert.ok(Math.abs(best[0].score - (0.45 * 0.9 + 0.2 + 0.15 / 4)) < 1e-9);
  assert.deepEqual(data.bestTargets(list, 'Ezomyte', 1).map((b) => b.castle.index), [81]);
  assert.deepEqual(data.bestTargets([], 'Ezomyte'), []);
});

await test('melhor alvo: junta grupos seus e corta o inimigo', () => {
  // Line 1-2-3-4-5: Ezomyte 1 and 5 (plus 6 next to 5), Karui 2, 3, 4. Taking 3 joins nothing but splits Karui in 2.
  const list = [
    C(1, 'Ezomyte', { adjacent: [2] }),
    C(2, 'Karui', { adjacent: [1, 3] }),
    C(3, 'Karui', { adjacent: [2, 4, 7] }),
    C(4, 'Karui', { adjacent: [3, 5] }),
    C(5, 'Ezomyte', { adjacent: [4, 6] }),
    C(6, 'Ezomyte', { adjacent: [5] }),
    C(7, 'Ezomyte', { adjacent: [3] }),
  ];
  const byId = new Map(data.bestTargets(list, 'Ezomyte', 10).map((b) => [b.castle.index, b]));
  assert.deepEqual([...byId.keys()].sort(), [2, 3, 4]);
  assert.deepEqual(byId.get(3).split, [1, 1]);
  assert.equal(byId.get(3).join, null);
  assert.equal(byId.get(2).split, null);
  // A bridge between two of our groups: 10 joins group {1} with {11, 12}.
  const bridge = [C(1, 'Ezomyte', { adjacent: [10] }), C(10, 'Karui', { adjacent: [1, 11] }), C(11, 'Ezomyte', { adjacent: [10, 12] }), C(12, 'Ezomyte', { adjacent: [11] })];
  const b = data.bestTargets(bridge, 'Ezomyte')[0];
  assert.equal(b.castle.index, 10);
  assert.deepEqual(b.join, [2, 1]);
  assert.equal(b.from.length, 2);
  // Groups skip a castle when asked.
  const g = data.factionGroups(list, 'Karui', 3);
  assert.notEqual(g.get(2), g.get(4));
  assert.equal(g.has(3), false);
});

await test('linha de 24 h: capturas por hora, só as da facção e dentro do dia', () => {
  const now = Date.UTC(2026, 11, 17, 12, 0, 0);
  const at = (h) => new Date(now - h * 3600e3).toISOString();
  const list = [C(1, 'Karui', { captured: at(0.5) }), C(2, 'Karui', { captured: at(0.9) }), C(3, 'Karui', { captured: at(23.5) }), C(4, 'Karui', { captured: at(25) }), C(5, 'Ezomyte', { captured: at(1) }), C(6, 'Karui', { captured: 'lixo' })];
  const b = data.captureBuckets(list, 'Karui', now);
  assert.equal(b.length, 24);
  assert.equal(b[23], 2);
  assert.equal(b[0], 1);
  assert.equal(b.reduce((x, y) => x + y, 0), 3);
});

await test('busca, facção padrão e lista de amigos', () => {
  const list = [C(5, 'Karui', { account: 'Lobo#4004' }), C(48, 'Ezomyte', { account: 'Mar#8008' })];
  assert.deepEqual(data.findCastles(list, '48').map((c) => c.index), [48]);
  assert.deepEqual(data.findCastles(list, 'lobo').map((c) => c.index), [5]);
  assert.deepEqual(data.findCastles(list, '  '), []);
  const scores = [{ info: data.factionInfo('Maraketh') }];
  assert.equal(data.defaultFaction('', [], scores), 'Maraketh');
  assert.equal(data.defaultFaction('', [list[0]], scores), 'Karui');
  assert.equal(data.defaultFaction('Ezomyte', [list[0]], scores), 'Ezomyte');
  assert.deepEqual(data.addFollowed(['Ana#1234'], 'ana#1234').error, 'dupe');
  assert.deepEqual(data.addFollowed([], 'me#1111', 'Me#1111'), { list: [], error: 'self' });
  assert.deepEqual(data.addFollowed([], 'semnumero').error, 'bad');
  assert.deepEqual(data.addFollowed([], ' Bia#2222 ').list, ['Bia#2222']);
  assert.equal(data.addFollowed(Array.from({ length: 20 }, (_, i) => `P${i}#1234`), 'Zed#1234').error, 'full');
});

await test('mapa pintado: cada castelo tem lugar e território da própria facção', () => {
  const list = [C(0, 'Ezomyte', { x: 0, y: 0 }), C(1, 'Karui', { x: 6, y: 0 }), C(2, 'Karui', { x: 7, y: 1 })];
  const g = paint.paintGeo(list);
  assert.equal(g.pos.size, 3);
  assert.ok(g.dots[0].length > 0 && g.dots[2].length > 0 && g.dots[1].length === 0);
  const again = paint.paintGeo(list);
  assert.deepEqual(again.dots.map((d) => d.length), g.dots.map((d) => d.length));
  assert.deepEqual(paint.paintGeo([]).dots, [[], [], []]);
});

console.log(errors ? `\n${errors} de ${checked} teste(s) falharam.` : `castelos: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
