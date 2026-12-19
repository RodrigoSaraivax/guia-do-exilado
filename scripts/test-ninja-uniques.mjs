// Usage: npm run test:ninja-uniques
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { TradeClient, TradeError } = require('../main/src/trade/trade.cjs');

let errors = 0;
let checked = 0;
const test = async (name, fn) => {
  checked++;
  try {
    await fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${String(err.message).split('\n').join('\n  ')}`);
  }
};

// The real constructor needs Electron: only the methods under test, without the price timer.
const client = (answer) => {
  const t = Object.create(TradeClient.prototype);
  t.prices = new Map();
  t.watchPrices = () => {};
  t.urls = [];
  t.http = async (url) => {
    t.urls.push(url);
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return t;
};

const PAGE = {
  core: { primary: 'divine', rates: { exalted: 150, chaos: 26 } },
  lines: [
    { detailsId: 'temporalis-silk-robe', name: 'Temporalis', baseType: 'Silk Robe', icon: 'https://web.poecdn.com/a.png', primaryValue: 699.4, listingCount: 5, sparkLine: { totalChange: 12, data: [null, null, 1, 5, 12] } },
    { detailsId: 'temporalis-runemastered-silk-robe', name: 'Temporalis', baseType: 'Runemastered Silk Robe', icon: '', primaryValue: 1113, listingCount: 1, sparkLine: { totalChange: 0, data: [null, null, null, null, 0] } },
    { detailsId: 'no-price', name: 'X', baseType: 'Y' },
  ],
};

await test('únicos vêm da página de anúncios e cada base é uma linha', async () => {
  const t = client(PAGE);
  const r = await t.ninja('Conquerors of Wraeclast', 'UniqueArmours');
  assert.match(t.urls[0], /\/poe2\/api\/economy\/stash\/current\/item\/overview\?league=Conquerors%20of%20Wraeclast&type=UniqueArmours$/);
  assert.deepEqual(Object.keys(r.lines), ['temporalis-silk-robe', 'temporalis-runemastered-silk-robe']);
  const a = r.lines['temporalis-silk-robe'];
  assert.equal(a.base, 'Silk Robe');
  assert.equal(a.value, 699.4);
  assert.equal(a.listings, 5);
  assert.equal(a.change, 12);
  assert.deepEqual(a.spark, [1, 5, 12]);
  assert.deepEqual(r.lines['temporalis-runemastered-silk-robe'].spark, []);
  assert.equal(r.rates.exalted, 150);
});

await test('categoria sem anúncios na liga (404) vem vazia, sem erro', async () => {
  const t = client(new TradeError('404', { status: 404 }));
  const r = await t.ninja('Conquerors of Wraeclast', 'UniqueRelics');
  assert.deepEqual(r.lines, {});
});

await test('outro erro do site continua sendo erro', async () => {
  const t = client(new TradeError('500', { status: 500 }));
  await assert.rejects(() => t.ninja('Conquerors of Wraeclast', 'UniqueJewels'));
});

await test('categoria desconhecida não pede nada', async () => {
  const t = client(PAGE);
  assert.equal(await t.ninja('Conquerors of Wraeclast', 'UniqueNothing'), null);
  assert.equal(t.urls.length, 0);
});

console.log(errors ? `${errors} de ${checked} testes falharam.` : `únicos do poe.ninja: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
