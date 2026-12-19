// Usage: node scripts/test-craft-classes.mjs [runs per class and ilvl]
// Random full crafts on every class, checking the rules after each step, plus roll frequencies against the weights.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import * as E from '../renderer/src/web/craft/craft-engine.ts';

const root = path.resolve(import.meta.dirname, '..');
const RUNS = Number(process.argv[2] ?? 20);
const load = (slug) => JSON.parse(fs.readFileSync(path.join(root, `renderer/public/data/craft/${slug}.json`), 'utf8'));
const index = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/craft/index.json'), 'utf8'));
const cur = (id) => E.CURRENCIES.find((m) => m.id === id);
let seed = 987654321;
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const RANGE = /\((-?\d+(?:\.\d+)?)[—–-](-?\d+(?:\.\d+)?)\)/g;

function check(it, d, where) {
  const ctx = `${d.slug} ${it.base.name} ilvl ${it.ilvl} (${where})`;
  const side = (g) => it.mods.filter((m) => m.row.gen === g).length;
  for (const g of [1, 2]) assert.ok(side(g) <= E.sideMax(it, g), `${ctx}: lado ${g} passou do limite`);
  if (it.rarity === 'magic') assert.ok(it.mods.length <= 2 && side(1) <= 1 && side(2) <= 1, `${ctx}: mágico com mods demais`);
  if (it.rarity === 'normal') assert.equal(it.mods.length, 0, `${ctx}: normal com mods`);
  const fams = it.mods.filter((m) => !m.unrevealed).map((m) => m.row.fam);
  assert.equal(new Set(fams).size, fams.length, `${ctx}: família repetida`);
  const own = new Set([...d.mods, ...d.essences, ...(d.alloys ?? []), ...d.desecrated].map((r) => r.fam + '|' + r.gen));
  for (const m of it.mods) {
    if (m.unrevealed) continue;
    assert.ok(own.has(m.row.fam + '|' + m.row.gen), `${ctx}: modificador de outra classe (${m.row.fam})`);
    if (m.src === 'explicit') assert.ok(m.row.lvl <= it.ilvl, `${ctx}: ${m.row.fam} nível ${m.row.lvl} acima do iLvl`);
    const ranges = [...m.row.en.matchAll(RANGE)].map((x) => [Number(x[1]), Number(x[2])]);
    ranges.forEach(([a, b], i) => assert.ok(m.vals[i] >= Math.min(a, b) && m.vals[i] <= Math.max(a, b), `${ctx}: valor fora da faixa em ${m.row.fam}`));
  }
  assert.ok(it.socketed.length <= it.sockets && it.sockets <= E.maxSockets(d), `${ctx}: soquetes`);
}

const stats = {};
const count = (k) => (stats[k] = (stats[k] ?? 0) + 1);

function step(it, d, mat, omens = []) {
  const r = E.apply(it, d, mat, omens, rnd);
  count((r.ok ? 'ok:' : 'recusado:') + mat.action);
  if (!r.ok) return it;
  check(r.item, d, mat.name);
  if (mat.action === 'chaos' || mat.action === 'annul') {
    for (const m of it.mods.filter((x) => x.fractured)) assert.ok(r.item.mods.some((x) => x.uid === m.uid), `${d.slug}: ${mat.name} tirou o fraturado`);
  }
  return r.item;
}

function craftOnce(d, ilvl) {
  const base = d.bases[Math.floor(rnd() * d.bases.length)];
  let it = { slug: d.slug, base, ilvl, rarity: 'normal', mods: [], sockets: E.defaultSockets(d), socketed: [], cap: E.rareCap(d) };
  const sockets = E.socketMaterials(d).filter((s) => !E.isBound(s.socket));
  for (let i = 0; i < it.sockets && sockets.length; i++) it = step(it, d, sockets[Math.floor(rnd() * sockets.length)]);
  it = step(it, d, cur('transmute'));
  it = step(it, d, cur('augment'));
  it = step(it, d, cur('regal'));
  for (let i = 0; i < 4; i++) it = step(it, d, cur(rnd() < 0.3 ? 'exalt:greater' : 'exalt'));
  if (it.mods.length >= E.totalMax(it)) assert.equal(E.apply(it, d, cur('exalt'), [], rnd).key, 'craft.err.full', `${d.slug}: exalt num item cheio`);
  for (let i = 0; i < 4; i++) it = step(it, d, cur('chaos'));
  it = step(it, d, cur('fracture'));
  it = step(it, d, cur('annul'));
  it = step(it, d, cur('divine'));
  const omenId = rnd() < 0.5 ? 'om-sin-exal' : 'om-dex-exal';
  const omen = E.OMENS.find((o) => o.id === omenId);
  it = step(it, d, cur('exalt'), [omen]);
  const ess = E.essenceMaterials(d).filter((m) => m.row.lvl <= ilvl);
  if (ess.length) it = step(it, d, ess[Math.floor(rnd() * ess.length)]);
  const alloys = E.alloyMaterials(d).filter((m) => m.row.lvl <= ilvl);
  if (alloys.length) it = step(it, d, alloys[Math.floor(rnd() * alloys.length)]);
  const bones = E.boneMaterials(d).filter((b) => !b.maxIlvl || ilvl <= b.maxIlvl);
  if (bones.length) {
    it = step(it, d, cur('annul'));
    it = step(it, d, bones[0]);
    if (it.mods.some((m) => m.unrevealed)) {
      const opts = E.revealOptions(it, d, rnd);
      assert.ok(opts.length >= 1 && opts.length <= 3, `${d.slug}: revelação sem opções`);
      for (const o of opts) assert.ok(d.desecrated.some((r) => r.fam === o.fam) || d.mods.some((r) => r.fam === o.fam), `${d.slug}: opção de outra classe`);
      const rv = E.reveal(it, opts[0], rnd);
      assert.ok(rv, `${d.slug}: revelar falhou`);
      it = rv.item;
      check(it, d, 'revelar');
      count('ok:reveal');
    }
  }
  for (const f of E.FLUXES) it = step(it, d, f);
  return it;
}

// Roll frequency: Orb of Transmutation on a normal item should follow weight / total weight.
function frequency(d, ilvl, n = 20000) {
  const item = { slug: d.slug, base: d.bases[0], ilvl, rarity: 'normal', mods: [], sockets: 0, socketed: [], cap: E.rareCap(d) };
  const expected = E.poolGroups(item, d, { rarity: 'magic' }).groups;
  assert.ok(Math.abs(expected.reduce((s, g) => s + g.chance, 0) - 1) < 1e-9, `${d.slug}: chances não somam 100%`);
  const seen = new Map();
  for (let i = 0; i < n; i++) {
    const m = E.apply(item, d, cur('transmute'), [], rnd).item.mods[0].row;
    seen.set(m.fam + '|' + m.gen, (seen.get(m.fam + '|' + m.gen) ?? 0) + 1);
  }
  let worst = 0;
  for (const g of expected) {
    // Families PoE2DB has no weight for (placeholder 1) are too rare for a normal-approximation check.
    if (g.chance * n < 5) continue;
    const got = (seen.get(g.fam + '|' + g.gen) ?? 0) / n;
    const sd = Math.sqrt((g.chance * (1 - g.chance)) / n) || 1;
    worst = Math.max(worst, Math.abs(got - g.chance) / sd);
  }
  assert.ok(worst < 5, `${d.slug}: frequência longe do peso (${worst.toFixed(1)} desvios)`);
  return worst;
}

const t0 = Date.now();
for (const c of index.classes) {
  const d = load(c.slug);
  for (const ilvl of [20, 45, 68, 82, 86]) for (let i = 0; i < RUNS; i++) craftOnce(d, ilvl);
  const worst = frequency(d, 82);
  console.log(`ok ${c.slug.padEnd(26)} ${E.categoryOf(c).padEnd(9)} ${String(d.bases.length).padStart(2)} bases · pior desvio ${worst.toFixed(1)}`);
}
console.log('passos:', Object.entries(stats).sort().map(([k, v]) => `${k}=${v}`).join(' '));
console.log(`${index.classes.length} classes, ${RUNS * 5} crafts cada, em ${((Date.now() - t0) / 1000).toFixed(1)} s`);
