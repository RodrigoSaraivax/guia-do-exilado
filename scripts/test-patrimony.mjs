// Usage: npm run test:patrimony
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const p = require('../main/src/patrimony/patrimony.cjs');
const store = require('../main/src/patrimony/patrimony-store.cjs');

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

const ICON = 'https://web.poecdn.com/gen/image/x/y/Divine.png';
const PAGES = {
  Currency: { rates: { exalted: 115 }, lines: { divine: { name: 'Divine Orb', value: 1 }, exalted: { name: 'Exalted Orb', value: 1 / 115 }, bad: { name: 'Broken', value: 'x' } } },
  Expedition: { rates: {}, lines: { flux: { name: 'Blazing Flux', value: 0.12 } } },
  UniqueAccessories: { rates: {}, lines: { a: { name: 'Headhunter', base: 'Heavy Belt', value: 41 }, b: { name: 'Headhunter', base: 'Runemastered Belt', value: 30 } } },
};

const listing = (tab, item) => ({ id: 'x', item, listing: { stash: { name: tab, x: 0, y: 0 } } });
const cur = (name, stack, tab = 'Moedas') => listing(tab, { typeLine: name, baseType: name, stackSize: stack, icon: ICON, rarity: 'Normal' });

// Fake trade client: a list of ids per search kind and recorded calls.
function fakeTrade({ totals = {}, fail } = {}) {
  const calls = [];
  const idsFor = (q, order) => {
    const cat = q.query.filters.type_filters?.filters?.category?.option || q.query.filters.type_filters?.filters?.rarity?.option || 'all';
    const total = totals[cat] ?? 3;
    const n = Math.min(100, total);
    const ids = Array.from({ length: n }, (_, i) => (cat + (order === 'asc' ? 'b' : 'a') + i).replace(/[^a-f0-9]/g, '') + i.toString(16).padStart(4, '0'));
    return { id: 'q' + cat.replace(/\W/g, ''), result: ids, total };
  };
  return {
    calls,
    async search(league, q, opts) {
      calls.push({ kind: 'search', q, opts });
      if (fail && fail.at === calls.length) throw fail.err;
      return idsFor(q, q.sort.price);
    },
    async fetchListings(ids, queryId, opts) {
      calls.push({ kind: 'fetch', ids, queryId, opts });
      if (fail && fail.at === calls.length) throw fail.err;
      return ids.map((id) => cur('Divine Orb', 2));
    },
  };
}

await test('busca: filtro de conta, status any e ordem pedida', () => {
  const q = p.buildQuery(p.SEARCHES[0], 'Exilado#1234', 'desc');
  assert.deepEqual(q.query.status, { option: 'any' });
  assert.deepEqual(q.query.filters.trade_filters, { filters: { account: { input: 'Exilado#1234' } } });
  assert.deepEqual(q.query.filters.type_filters, { filters: { category: { option: 'currency' } } });
  assert.deepEqual(q.sort, { price: 'desc' });
  q.query.filters.type_filters.filters.category.option = 'mudou';
  assert.equal(p.SEARCHES[0].filters.type_filters.filters.category.option, 'currency', 'a busca base não muda');
});

await test('conta: só Nome#1234', () => {
  assert.equal(p.cleanAccount(' Exilado#1234 '), 'Exilado#1234');
  for (const bad of ['Exilado', '#1234', 'a#12', 'Exi\nlado#1234', 'a#b#1234', 42]) assert.equal(p.cleanAccount(bad), '', String(bad));
});

await test('índice de preços: nome, únicos por base e pelo nome (o mais barato)', () => {
  const idx = p.buildPriceIndex(PAGES);
  assert.equal(idx.exPerDiv, 115);
  assert.equal(p.priceFor(idx, { name: 'Divine Orb', base: 'Divine Orb', unique: false }).div, 1);
  assert.equal(p.priceFor(idx, { name: 'Blazing Flux', base: 'Blazing Flux', unique: false }).kind, 'Expedition');
  assert.equal(p.priceFor(idx, { name: 'Headhunter', base: 'Heavy Belt', unique: true }).div, 41);
  assert.equal(p.priceFor(idx, { name: 'Headhunter', base: 'Other Belt', unique: true }).div, 30);
  assert.equal(p.priceFor(idx, { name: 'Broken', base: 'Broken', unique: false }), null, 'valor inválido fica fora');
  assert.equal(p.priceFor(idx, { name: 'Headhunter', base: 'Heavy Belt', unique: false }), null, 'nome de único não preça item comum');
});

await test('leitura do anúncio: aba, pilha, ícone só do CDN da GGG', () => {
  assert.deepEqual(p.readListing(cur('Exalted Orb', 40)), { name: 'Exalted Orb', base: 'Exalted Orb', unique: false, rarity: 'Normal', qty: 40, icon: ICON, tab: 'Moedas' });
  const u = p.readListing(listing('Únicos', { name: 'Headhunter', typeLine: 'Heavy Belt', baseType: 'Heavy Belt', rarity: 'Unique', icon: 'https://evil.example/x.png' }));
  assert.equal(u.unique, true);
  assert.equal(u.name, 'Headhunter');
  assert.equal(u.icon, '');
  assert.equal(p.readListing({ item: { typeLine: 'X' }, listing: {} }), null, 'sem aba não entra');
  assert.equal(p.readListing(cur('Divine Orb', -3)).qty, 1);
});

await test('soma por aba e por tipo; itens sem preço contados', () => {
  const idx = p.buildPriceIndex(PAGES);
  const items = p.aggregate(
    [cur('Divine Orb', 10), cur('Divine Orb', 5), cur('Exalted Orb', 230), cur('Blazing Flux', 10, 'Exp'), listing('Venda', { name: 'Glacier Coil', typeLine: 'Sapphire Ring', baseType: 'Sapphire Ring', rarity: 'Rare' }), listing('Venda', { name: 'Doom Grip', typeLine: 'Gauntlets', baseType: 'Gauntlets', rarity: 'Rare' })].map(p.readListing),
    idx,
  );
  assert.equal(items.length, 5, 'mesmo item na mesma aba vira uma linha');
  assert.equal(items.find((i) => i.name === 'Divine Orb').qty, 15);
  const s = p.summarize(items);
  assert.equal(Math.round(s.total * 100) / 100, 18.2);
  assert.equal(s.unpriced, 2);
  assert.equal(Math.round(s.byKind.Currency * 100) / 100, 17);
  assert.equal(s.byTab.Venda.unpriced, 2);
  assert.ok(items.some((i) => i.name === 'Glacier Coil' && i.base === 'Sapphire Ring'), 'raro mostra o nome dele');
  const off = p.summarize(items, ['Moedas']);
  assert.equal(Math.round(off.total * 100) / 100, 1.2, 'aba desmarcada fica fora do valor');
  assert.equal(off.byTab.Moedas.value, 17, 'mas a aba continua com o valor dela');
});

await test('leitura: buscas por tipo, segunda busca só passando de 100, anúncios de 10 em 10', async () => {
  const t = fakeTrade({ totals: { currency: 150, 'map.fragment': 20, unique: 5, all: 400 } });
  const seen = [];
  const r = await p.readStash({ trade: t, league: 'Standard', account: 'Exilado#1234', onProgress: (x) => seen.push(x.stage) });
  const searches = t.calls.filter((c) => c.kind === 'search');
  assert.deepEqual(searches.map((c) => c.q.sort.price), ['desc', 'asc', 'desc', 'desc', 'desc']);
  assert.ok(searches.every((c) => c.opts.reserve === p.RESERVE && c.opts.maxWaitMs === p.WAIT_MS && c.opts.noCache === true && c.opts.anonRetry === false));
  const fetches = t.calls.filter((c) => c.kind === 'fetch');
  assert.ok(fetches.every((c) => c.ids.length <= 10 && c.opts.reserve === p.RESERVE && c.opts.noCache === true && c.opts.anonRetry === false));
  assert.equal(r.partial, false);
  assert.equal(r.requests, t.calls.length);
  assert.ok(r.requests <= p.MAX_REQUESTS);
  assert.ok(seen.includes('search') && seen.includes('fetch'));
  assert.equal(r.unread, Math.max(0, 400 - r.listings.length));
});

await test('teto de pedidos: nunca passa e conta o que não foi lido', async () => {
  const t = fakeTrade({ totals: { currency: 1000, 'map.fragment': 1000, unique: 1000, all: 5000 } });
  const r = await p.readStash({ trade: t, league: 'Standard', account: 'Exilado#1234', budget: 20 });
  assert.equal(t.calls.length, 20);
  assert.equal(r.capped, true);
  assert.equal(r.unread, 5000 - r.listings.length);
  const full = fakeTrade({ totals: { currency: 1000, 'map.fragment': 1000, unique: 1000, all: 5000 } });
  await p.readStash({ trade: full, league: 'Standard', account: 'Exilado#1234' });
  assert.equal(full.calls.length, p.MAX_REQUESTS);
});

await test('erro do site (429) antes de ler itens: para, não repete e nada é devolvido', async () => {
  const err = Object.assign(new Error('limit'), { status: 429, retry: 30 });
  const t = fakeTrade({ fail: { at: 3, err } });
  await assert.rejects(p.readStash({ trade: t, league: 'Standard', account: 'Exilado#1234' }), (e) => e === err);
  assert.equal(t.calls.length, 3);
});

await test('erro do site no meio dos anúncios: devolve o que leu, marcado parcial, e não repete', async () => {
  const err = Object.assign(new Error('limit'), { status: 429, retry: 30 });
  // 4 searches (none passes 100) + 2 pages read, the 3rd page fails.
  const t = fakeTrade({ totals: { currency: 0, 'map.fragment': 0, unique: 0, all: 60 }, fail: { at: 7, err } });
  const r = await p.readStash({ trade: t, league: 'Standard', account: 'Exilado#1234' });
  assert.equal(t.calls.length, 7, 'nenhum pedido depois do erro');
  assert.equal(r.partial, true);
  assert.equal(r.error, err);
  assert.equal(r.listings.length, 20);
  assert.equal(r.unread, 60 - 20, 'o que faltou conta como não lido');
});

await test('cancelar no meio dos anúncios: não vira leitura parcial', async () => {
  const ctl = new AbortController();
  const t = fakeTrade({ totals: { currency: 30, all: 60 } });
  const orig = t.fetchListings;
  t.fetchListings = async (...a) => {
    const r = await orig(...a);
    ctl.abort();
    return r;
  };
  await assert.rejects(p.readStash({ trade: t, league: 'Standard', account: 'Exilado#1234', signal: ctl.signal }), (e) => e.code === 'cancelled');
});

await test('preços: sem a página Currency ou com menos da metade, a leitura não conta', () => {
  const page = { lines: {} };
  assert.equal(p.pricesUsable({ Currency: page, Runes: page }, 4), true);
  assert.equal(p.pricesUsable({ Runes: page, Essences: page, Ritual: page }, 4), false, 'sem Currency');
  assert.equal(p.pricesUsable({ Currency: page }, 4), false, 'menos da metade');
  assert.equal(p.pricesUsable(null, 4), false);
});

await test('cancelar: para antes do próximo pedido', async () => {
  const ctl = new AbortController();
  const t = fakeTrade();
  const orig = t.search;
  t.search = async (...a) => {
    const r = await orig(...a);
    ctl.abort();
    return r;
  };
  await assert.rejects(p.readStash({ trade: t, league: 'Standard', account: 'Exilado#1234', signal: ctl.signal }), (e) => e.code === 'cancelled');
  assert.equal(t.calls.length, 1);
});

await test('conta inválida: nenhum pedido', async () => {
  const t = fakeTrade();
  await assert.rejects(p.readStash({ trade: t, league: 'Standard', account: 'sem-numero' }), (e) => e.code === 'account');
  assert.equal(t.calls.length, 0);
});

await test('arquivo guardado: valida, corta e descarta o que não confere', () => {
  const good = { name: 'Divine Orb', base: 'Divine Orb', icon: ICON, qty: 3, price: 1, tab: 'Moedas', kind: 'Currency', unique: false };
  const raw = {
    v: store.VERSION,
    league: 'Standard',
    account: 'Exilado#1234',
    at: 5,
    pricesAt: 4,
    exPerDiv: 115,
    unread: 2,
    items: [good, { ...good, qty: -1 }, { ...good, icon: 'javascript:alert(1)' }, { ...good, kind: '<b>' }, { ...good, price: 'x' }, null, { ...good, tab: '' }],
    off: ['Moedas', 'Moedas', 7, 'x'.repeat(99)],
    history: [{ at: 3, div: 2 }, { at: 1, div: 1 }, { at: 'x', div: 1 }],
  };
  const s = store.cleanSaved(raw);
  assert.equal(s.items.length, 4);
  assert.equal(s.items[1].icon, '');
  assert.equal(s.items[2].kind, '');
  assert.equal(s.items[3].price, null);
  assert.deepEqual(s.off, ['Moedas']);
  assert.deepEqual(s.history.map((h) => h.at), [1, 3]);
  assert.equal(store.cleanSaved({ ...raw, v: 99 }), null);
  assert.equal(store.cleanSaved('lixo'), null);
  const big = store.cleanSaved({ ...raw, items: Array.from({ length: store.MAX_ITEMS + 50 }, () => good) });
  assert.equal(big.items.length, store.MAX_ITEMS);
  const huge = store.cleanSaved({ ...raw, exPerDiv: 1e12, items: [{ ...good, price: 1e15 }, { ...good, price: store.MAX_PRICE_DIV }] });
  assert.equal(huge.exPerDiv, 0, 'Exalted por Divine absurdo fica fora');
  assert.equal(huge.items[0].price, null, 'preço absurdo vira sem preço');
  assert.equal(huge.items[1].price, store.MAX_PRICE_DIV);
  assert.equal(s.partial, null);
  assert.deepEqual(store.cleanSaved({ ...raw, partial: { code: 'wait', retry: 30 } }).partial, { code: 'wait', retry: 30 });
  assert.equal(store.cleanSaved({ ...raw, partial: { code: '<b>', retry: 1 } }).partial, null);
  const tabs = store.cleanSaved({ ...raw, off: Array.from({ length: 100_000 }, (_, i) => 'Aba ' + i) });
  assert.equal(tabs.off.length, store.MAX_TABS, 'lista de abas enorme é cortada');
});

await test('leitura parcial ou com teto: guarda os itens, mas não vira ponto do gráfico', () => {
  const items = [{ name: 'Divine Orb', base: 'Divine Orb', icon: '', qty: 3, price: 1, tab: 'Moedas', kind: 'Currency', unique: false }];
  const base = { league: 'Standard', account: 'Exilado#1234', pricesAt: 0, exPerDiv: 0, unread: 0, capped: false, items };
  let s = store.nextSaved(null, { ...base, at: 1 });
  s = store.withTabs(s, ['Moedas']);
  assert.equal(s.history.length, 1);
  s = store.nextSaved(s, { ...base, at: 2, items: [{ ...items[0], tab: 'Outra' }], partial: { code: 'wait', retry: 30 } });
  assert.equal(s.history.length, 1, 'parcial não soma ponto');
  assert.deepEqual(s.partial, { code: 'wait', retry: 30 });
  assert.equal(s.items[0].tab, 'Outra', 'os itens lidos ficam guardados');
  assert.deepEqual(s.off, ['Moedas'], 'aba não alcançada continua desmarcada');
  s = store.nextSaved(s, { ...base, at: 3, capped: true });
  assert.equal(s.history.length, 1, 'com teto não soma ponto');
  assert.equal(s.partial, null);
  s = store.nextSaved(s, { ...base, at: 4 });
  assert.equal(s.history.length, 2, 'leitura completa soma ponto');
});

await test('histórico: um ponto por atualização, até 200, recomeça em outra liga', () => {
  const items = [{ name: 'Divine Orb', base: 'Divine Orb', icon: '', qty: 3, price: 1, tab: 'Moedas', kind: 'Currency', unique: false }, { name: 'Chaos Orb', base: 'Chaos Orb', icon: '', qty: 1, price: 2, tab: 'Outra', kind: 'Currency', unique: false }];
  let s = null;
  for (let i = 0; i < 205; i++) s = store.nextSaved(s, { league: 'Standard', account: 'Exilado#1234', at: i + 1, pricesAt: 0, exPerDiv: 0, unread: 0, capped: false, items });
  assert.equal(s.history.length, store.MAX_HISTORY);
  assert.equal(s.history.at(-1).div, 5);
  s = store.withTabs(s, ['Outra', 'Sumiu']);
  assert.deepEqual(s.off, ['Outra']);
  s = store.nextSaved(store.cleanSaved(s), { league: 'Standard', account: 'Exilado#1234', at: 999, pricesAt: 0, exPerDiv: 0, unread: 0, capped: false, items });
  assert.equal(s.history.at(-1).div, 3, 'aba desmarcada fica fora do ponto');
  s = store.nextSaved(s, { league: 'Outra Liga', account: 'Exilado#1234', at: 1000, pricesAt: 0, exPerDiv: 0, unread: 0, capped: false, items });
  assert.equal(s.history.length, 1);
  assert.deepEqual(s.off, []);
});

await test('trava de 30 min: conta da última leitura com itens e vale depois de reabrir', () => {
  const items = [{ name: 'Divine Orb', base: 'Divine Orb', icon: '', qty: 3, price: 1, tab: 'Moedas', kind: 'Currency', unique: false }];
  const base = { league: 'Standard', account: 'Exilado#1234', pricesAt: 0, exPerDiv: 0, unread: 0, capped: false, items };
  const CD = store.REFRESH_COOLDOWN_MS;
  assert.equal(CD, 30 * 60 * 1000);
  const t0 = 1_000_000_000;
  let s = store.nextSaved(null, { ...base, at: t0 });
  assert.equal(s.lockAt, t0, 'leitura completa trava');
  assert.equal(store.readyAt(s.lockAt, t0 + 60_000), t0 + CD);
  assert.equal(store.readyAt(s.lockAt, t0 + CD), 0, 'depois de 30 min libera');
  assert.equal(store.readyAt(0, t0), 0, 'sem leitura não trava');
  assert.equal(store.readyAt(t0 + 10 * CD, t0), t0 + CD, 'relógio voltado não estica a espera');
  assert.equal(store.cleanSaved(JSON.parse(JSON.stringify(s))).lockAt, t0, 'continua depois de reabrir o app');
  assert.equal(store.cleanSaved({ ...s, lockAt: 'x' }).lockAt, 0);
  s = store.nextSaved(s, { ...base, at: t0 + CD + 1, partial: { code: 'wait', retry: 30 } });
  assert.equal(s.lockAt, t0 + CD + 1, 'parcial com itens trava');
  s = store.nextSaved(s, { ...base, at: t0 + 3 * CD, items: [], partial: { code: 'error', retry: 0 } });
  assert.equal(s.lockAt, t0 + CD + 1, 'parcial sem itens não trava');
  s = store.nextSaved(s, { ...base, account: 'Outro#9999', at: t0 + 4 * CD, items: [], partial: { code: 'error', retry: 0 } });
  assert.equal(s.lockAt, t0 + CD + 1, 'trocar de conta não zera a trava');
  assert.equal(store.withTabs(s, []).lockAt, s.lockAt, 'marcar abas mantém a trava');
});

console.log(`${checked - errors}/${checked} ok`);
if (errors) process.exit(1);
