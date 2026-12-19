// Usage: npm run test:runes
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';

// The app imports TypeScript files without extension (also from the parent folder).
registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const rn = await import('../renderer/src/web/runes/runes-logic.ts');

const root = path.resolve(import.meta.dirname, '..');
let errors = 0;
let checked = 0;
const ok = (cond, msg) => {
  checked++;
  if (!cond && ++errors <= 30) console.log('ERRO: ' + msg);
};
const same = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);

same(rn.parseQuick('3x Greater Orb of Augmentation'), { qty: 3, text: 'Greater Orb of Augmentation' }, '3x Nome');
same(rn.parseQuick('  3 x  aug '), { qty: 3, text: 'aug' }, '3 x nome');
same(rn.parseQuick('10xchaos'), { qty: 10, text: 'chaos' }, '10xnome');
same(rn.parseQuick('x2 divine'), { qty: 2, text: 'divine' }, 'x2 nome');
same(rn.parseQuick('divine x2'), { qty: 2, text: 'divine' }, 'nome x2');
same(rn.parseQuick('4 regal'), { qty: 4, text: 'regal' }, 'número e nome');
same(rn.parseQuick('1x Uncut Skill Gem (Level 19)'), { qty: 1, text: 'Uncut Skill Gem (Level 19)' }, 'gema com nível');
same(rn.parseQuick('Warding Rune of Nourishment'), { qty: 1, text: 'Warding Rune of Nourishment' }, 'sem quantidade');
same(rn.parseQuick('0x chaos'), { qty: 1, text: 'chaos' }, 'quantidade zero vira 1');
same(rn.parseQuick(''), { qty: 1, text: '' }, 'vazio');
same([rn.clampQty(5000), rn.clampQty(-2), rn.clampQty('7'), rn.clampQty(2.9), rn.clampQty(NaN)], [rn.MAX_QTY, 1, 7, 2, 1], 'limites da quantidade');

const defs = [
  { name: 'Greater Orb of Augmentation', cat: 'Currency', qty: [1, 3] },
  { name: 'Warding Rune of Nourishment', cat: 'Runes', qty: [1] },
  { name: 'Warding Rune of Reinforcement', cat: 'Runes', qty: [1] },
  { name: 'Uncut Skill Gem (Level 19)', cat: 'UncutGems', qty: [1] },
  { name: 'Greater Orb of Augmentation', cat: 'Currency', qty: [3] },
];
const lines = [
  { name: 'Greater Orb of Augmentation', cat: 'Currency', div: 0.002, image: 'aug.png' },
  { name: 'warding rune of reinforcement', cat: 'Runes', div: 0.05, image: 'wr.png' },
  { name: 'Uncut Skill Gem (Level 19)', cat: 'UncutGems', div: 0.3, image: '' },
  { name: 'Divine Orb', cat: 'Currency', div: 1, image: 'div.png' },
  { name: 'Mirror Shard', cat: 'Fragments', div: 5, image: '' },
  { name: 'Broken', cat: 'Currency', div: 0, image: '' },
];
const rows = rn.buildRows(defs, lines);
same(rows.map((r) => [r.name, r.div, r.known]), [
  ['Greater Orb of Augmentation', 0.002, true],
  ['Warding Rune of Nourishment', null, true],
  ['Warding Rune of Reinforcement', 0.05, true],
  ['Uncut Skill Gem (Level 19)', 0.3, true],
  ['Divine Orb', 1, false],
], 'linhas: conhecidas, sem repetir, extras só das mesmas categorias e com preço');

same(rn.visibleRows(rows, '').map((r) => r.name), ['Uncut Skill Gem (Level 19)', 'Warding Rune of Reinforcement', 'Greater Orb of Augmentation', 'Warding Rune of Nourishment'], 'lista sem busca');
same(rn.visibleRows(rows, 'warding NOUR').map((r) => r.name), ['Warding Rune of Nourishment'], 'busca por palavras');
same(rn.visibleRows(rows, 'divine').map((r) => r.name), ['Divine Orb'], 'busca acha item fora da lista');
same(rn.visibleRows(rows, '3x aug').map((r) => r.name), ['Greater Orb of Augmentation'], 'busca com quantidade');
const pt = (en) => ({ 'Greater Orb of Augmentation': 'Orbe de Aumento Maior' })[en] ?? en;
same(rn.visibleRows(rows, 'orbe aumento', pt).map((r) => r.name), ['Greater Orb of Augmentation'], 'busca pelo nome em português');
same(rn.visibleRows(rows, 'órbe AUMÊNTO', pt).map((r) => r.name), ['Greater Orb of Augmentation'], 'busca sem acento');
same(rn.visibleRows(rows, 'nada disso').length, 0, 'busca sem resultado');

const qm = (q, gn) => rn.quickMatch(rows, q, gn)?.name ?? null;
same(qm('3x warding reinf'), 'Warding Rune of Reinforcement', 'enter: uma só');
same(qm('warding rune'), null, 'enter: ambígua');
same(qm('1x Warding Rune of Nourishment'), 'Warding Rune of Nourishment', 'enter: nome inteiro');
same(qm('3x orbe de aumento maior', pt), 'Greater Orb of Augmentation', 'enter: nome inteiro em português');
same(qm('o'), null, 'enter: várias, conhecidas e extras');
same(qm('divine'), 'Divine Orb', 'enter: item fora da lista, único');
same(qm('3x'), null, 'enter: só quantidade');
const two = rn.buildRows([{ name: 'Rune of Reach', cat: 'Runes', qty: [1] }], [{ name: 'Rune of Reach', cat: 'Runes', div: 1, image: '' }, { name: 'Greater Rune of Reach', cat: 'Runes', div: 2, image: '' }]);
same(rn.quickMatch(two, 'reach')?.name ?? null, 'Rune of Reach', 'enter: só uma conhecida entre as achadas');
// poe.ninja lists Sagas in Ritual and Alloys in Verisium: the reward keeps its category and still gets the price.
const moved = rn.buildRows(
  [{ name: "Vorana's Saga", cat: 'Expedition', qty: [1] }, { name: 'Adaptive Alloy', cat: 'Currency', qty: [1] }],
  [{ name: "Vorana's Saga", cat: 'Ritual', div: 0.12, image: '' }, { name: 'Adaptive Alloy', cat: 'Verisium', div: 0.3, image: '' }, { name: 'Omen of Light', cat: 'Ritual', div: 1, image: '' }],
);
same(moved.map((r) => [r.name, r.cat, r.div, r.known]), [["Vorana's Saga", 'Expedition', 0.12, true], ['Adaptive Alloy', 'Currency', 0.3, true]], 'preço: saga e liga em outra página do poe.ninja');

let picks = rn.addPick([], 'Greater Orb of Augmentation', 3);
picks = rn.addPick(picks, 'Warding Rune of Reinforcement', 1);
picks = rn.addPick(picks, 'Warding Rune of Nourishment', 1);
let totals = rn.pickTotals(picks, rows);
same(totals.map((t) => [t.name, t.qty, t.total]), [
  ['Greater Orb of Augmentation', 3, 0.006],
  ['Warding Rune of Reinforcement', 1, 0.05],
  ['Warding Rune of Nourishment', 1, null],
], 'totais');
same(rn.bestPick(totals), 'Warding Rune of Reinforcement', 'melhor escolha');
picks = rn.setPickQty(picks, 'Greater Orb of Augmentation', 30);
same(rn.bestPick(rn.pickTotals(picks, rows)), 'Greater Orb of Augmentation', 'quantidade muda a melhor escolha');
picks = rn.addPick(picks, 'Greater Orb of Augmentation', 2);
same(picks.length, 3, 'mesma recompensa não repete');
same(picks[0], { name: 'Greater Orb of Augmentation', qty: 2 }, 'adicionar de novo troca a quantidade');
same(rn.removePick(picks, 'Warding Rune of Nourishment').map((p) => p.name), ['Greater Orb of Augmentation', 'Warding Rune of Reinforcement'], 'tirar');
same(rn.bestPick(rn.pickTotals([{ name: 'Warding Rune of Nourishment', qty: 1 }], rows)), null, 'sem preço, sem melhor');
let many = [];
for (let i = 0; i < rn.MAX_PICKS + 3; i++) many = rn.addPick(many, 'R' + i, 1);
same([many.length, many[0].name], [rn.MAX_PICKS, 'R3'], 'limite de escolhas (sai a mais antiga)');
const frozen = Object.freeze([{ name: 'A', qty: 1 }]);
rn.addPick(frozen, 'B', 1);
rn.setPickQty(frozen, 'A', 5);
same(frozen, [{ name: 'A', qty: 1 }], 'não muda a lista original');

const rates = { exalted: 400, chaos: 25 };
same([rn.toCore(0.5, rates, 'exalted'), rn.toCore(0.5, rates, 'chaos'), rn.toCore(0.5, rates, 'divine'), rn.toCore(0.5, {}, 'exalted'), rn.toCore(null, rates, 'exalted')], [200, 12.5, 0.5, null, null], 'moeda principal');
same([rn.formatAmount(0.0039, 'en-US'), rn.formatAmount(3.456, 'en-US'), rn.formatAmount(12.34, 'en-US'), rn.formatAmount(1234.5, 'pt-BR')], ['0.0039', '3.46', '12.3', '1.235'], 'formato do preço');

const file = path.join(root, 'renderer/public/data/runeshape-rewards.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const CATS = new Set(['Runes', 'Currency', 'UncutGems', 'Expedition']);
ok(typeof data._source === 'string' && data._source.includes('poe2db'), 'lista: fonte anotada');
ok(Array.isArray(data.rewards) && data.rewards.length >= 50, 'lista: recompensas');
const names = new Set();
for (const r of data.rewards) {
  ok(typeof r.name === 'string' && r.name.trim() === r.name && r.name.length > 2, `lista: nome ${JSON.stringify(r.name)}`);
  ok(CATS.has(r.cat), `lista: categoria do poe.ninja em ${r.name} (${r.cat})`);
  ok(Array.isArray(r.qty) && r.qty.length > 0 && r.qty.every((q) => Number.isInteger(q) && q >= 1), `lista: quantidades de ${r.name}`);
  ok(!/\sx\d+$/.test(r.name), `lista: quantidade presa no nome (${r.name})`);
  ok(!names.has(r.cat + r.name), `lista: repetida (${r.name})`);
  names.add(r.cat + r.name);
}
for (const n of ['Warding Rune of Nourishment', 'Warding Rune of Reinforcement', 'Greater Orb of Augmentation', 'Uncut Skill Gem (Level 19)']) {
  ok(data.rewards.some((r) => r.name === n), `lista: falta ${n} (visto no jogo)`);
}

console.log(errors ? `${errors} erro(s) em ${checked} conferências` : `ok: ${checked} conferências`);
process.exit(errors ? 1 : 0);
