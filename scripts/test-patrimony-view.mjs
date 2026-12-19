// Usage: npm run test:patrimony-view
import assert from 'node:assert/strict';
import path from 'node:path';
import { registerHooks } from 'node:module';

// The app imports TypeScript files without extension.
registerHooks({
  resolve: (spec, ctx, next) => (spec.startsWith('./') && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const v = await import('../renderer/src/web/patrimony/patrimony-view.ts');

let checked = 0;
let errors = 0;
function test(name, fn) {
  checked++;
  try {
    fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${String(err.message).split('\n').join('\n  ')}`);
  }
}

const row = (name, qty, price, tab, kind, extra = {}) => ({ name, base: name, icon: '', qty, price, tab, kind, unique: false, ...extra });
const ITEMS = [
  row('Divine Orb', 10, 1, 'Moedas', 'Currency', { icon: 'div.png' }),
  row('Exalted Orb', 230, 1 / 115, 'Moedas', 'Currency', { icon: 'ex.png' }),
  row('Essence of Abrasion', 20, 0.25, 'Essências', 'Essences', { icon: 'ess.png' }),
  row('Glacier Coil', 1, null, 'Venda', ''),
  row('Storm Bite', 1, null, 'Essências', ''),
];

test('itemTotal: preço vezes quantidade, sem preço vale 0', () => {
  assert.equal(v.itemTotal(ITEMS[0]), 10);
  assert.equal(v.itemTotal(ITEMS[3]), 0);
});

test('kindGroup: sem preço ou sem tipo cai em sem preço', () => {
  assert.equal(v.kindGroup(ITEMS[0]), 'Currency');
  assert.equal(v.kindGroup(ITEMS[3]), v.UNPRICED);
  assert.equal(v.kindGroup(row('X', 1, 2, 'T', '')), v.UNPRICED);
});

test('tabRows: soma por aba, ícone do item mais valioso e aba desmarcada', () => {
  const t = v.tabRows(ITEMS, ['Venda']);
  assert.deepEqual(t.map((x) => x.name), ['Moedas', 'Essências', 'Venda']);
  assert.equal(t[0].value, 12);
  assert.equal(t[0].icon, 'div.png');
  assert.equal(t[1].items, 2);
  assert.equal(t[1].unpriced, 1);
  assert.equal(t[2].on, false);
  assert.ok(t.every((x) => !('best' in x)));
});

test('tabRows: empate de valor ordena pelo nome', () => {
  const t = v.tabRows([row('A', 1, 1, 'Zeta', 'Currency'), row('B', 1, 1, 'Alfa', 'Currency')], []);
  assert.deepEqual(t.map((x) => x.name), ['Alfa', 'Zeta']);
});

test('chips: aba desmarcada fica fora do total e dos tipos', () => {
  const all = v.chips(ITEMS, []);
  assert.equal(all.total, 17);
  const off = v.chips(ITEMS, ['Essências']);
  assert.equal(off.total, 12);
  assert.deepEqual(off.kinds.map((c) => c.id), ['Currency']);
  assert.equal(off.kinds[0].count, 2);
});

test('chips: sem preço conta só as abas marcadas', () => {
  assert.equal(v.chips(ITEMS, []).unpriced, 2);
  assert.equal(v.chips(ITEMS, ['Venda']).unpriced, 1);
  assert.equal(v.chips(ITEMS, ['Venda', 'Essências']).unpriced, 0);
});

test('chips: tipos do mais valioso para o menos', () => {
  assert.deepEqual(v.chips(ITEMS, []).kinds.map((c) => c.id), ['Currency', 'Essences']);
});

test('sparkPoints: 0 e 1 ponto não desenham', () => {
  assert.equal(v.sparkPoints([]), '');
  assert.equal(v.sparkPoints([5]), '');
});

test('sparkPoints: 2 pontos vão de uma ponta à outra', () => {
  assert.equal(v.sparkPoints([1, 3]), '0,54 400,4');
  assert.equal(v.sparkPoints([3, 1]), '0,4 400,54');
});

test('sparkPoints: valores iguais ficam embaixo (sem dividir por zero)', () => {
  assert.equal(v.sparkPoints([7, 7, 7]), '0,54 200,54 400,54');
});

test('activeKind: tipo que sumiu volta para todos', () => {
  const on = v.chips(ITEMS, []);
  assert.equal(v.activeKind('Essences', on), 'Essences');
  assert.equal(v.activeKind('Essences', v.chips(ITEMS, ['Essências'])), '');
  assert.equal(v.activeKind('', on), '');
});

test('activeKind: sem preço só fica marcado enquanto houver item sem preço', () => {
  assert.equal(v.activeKind(v.UNPRICED, v.chips(ITEMS, [])), v.UNPRICED);
  assert.equal(v.activeKind(v.UNPRICED, v.chips(ITEMS, ['Venda', 'Essências'])), '');
});

console.log(`${checked - errors}/${checked} ok`);
if (errors) process.exit(1);
