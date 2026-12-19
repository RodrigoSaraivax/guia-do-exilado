// Usage: node --no-warnings scripts/test-craft-tactics.mjs
// Classic PoE2 1.0 crafting routes, each with the way it works and the way it fails, repeated so random steps are seen many times.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import * as E from '../renderer/src/web/craft/craft-engine.ts';

const root = path.resolve(import.meta.dirname, '..');
const cache = new Map();
const load = (slug) => cache.get(slug) ?? cache.set(slug, JSON.parse(fs.readFileSync(path.join(root, `renderer/public/data/craft/${slug}.json`), 'utf8'))).get(slug);
const cur = (id) => E.CURRENCIES.find((m) => m.id === id);
const om = (...ids) => ids.map((id) => E.OMENS.find((o) => o.id === id));
let seed = 7;
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const RUNS = 300;

let passed = 0;
const failed = [];
function test(name, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    failed.push(`${name}\n  ${e.message.split("\n").slice(0, 4).join(" | ")}`);
  }
}

const fresh = (slug, ilvl = 82, base = -1) => {
  const d = load(slug);
  return { slug, base: d.bases.at(base), ilvl, rarity: 'normal', mods: [], sockets: E.defaultSockets(d), socketed: [], cap: E.rareCap(d) };
};
const ok = (r, what) => {
  assert.ok(r.ok, `${what}: recusado (${r.key})`);
  return r.item;
};
const apply = (it, slug, mat, omens = []) => E.apply(it, load(slug), mat, omens, rnd);
const top = (slug, fam, gen) => load(slug).mods.filter((r) => r.fam === fam && r.gen === gen && r.w > 0).sort((a, b) => b.lvl - a.lvl)[0];
const pick = (it, slug, fam, gen, as = 'normal') => ok(E.addManual(it, top(slug, fam, gen) ?? assert.fail(`${slug}: sem ${fam}`), rnd, as), `colocar ${fam}`);
const essence = (slug, name, gen) => [...E.essenceMaterials(load(slug)), ...E.alloyMaterials(load(slug))].find((m) => m.name === name && (!gen || m.row.gen === gen)) ?? assert.fail(`${slug}: sem ${name}`);
const side = (it, g) => it.mods.filter((m) => m.row.gen === g);
const sideFams = (slug, gen, n, skip = []) => [...new Set(load(slug).mods.filter((r) => r.gen === gen && r.w > 0 && r.lvl <= 82 && !skip.includes(r.fam)).map((r) => r.fam))].slice(0, n);
const full = (it, slug) => {
  while (it.mods.length < E.totalMax(it)) it = ok(apply(it, slug, cur('exalt')), 'exalt');
  return it;
};

// 1. The route the author described: fractured suffix, exalt suffixes, Dextral Crystallisation + a prefix Perfect Essence.
test('sufixo fraturado → Exalt com Dextral Exaltation → Dextral Crystallisation + Perfect Essence de prefixo', () => {
  const S = 'Body_Armours_str';
  const perfect = essence(S, 'Perfect Essence of the Body');
  assert.equal(perfect.row.gen, 1);
  let done = 0;
  for (let i = 0; i < RUNS; i++) {
    let it = pick(fresh(S), S, 'FireResistance', 2, 'fractured');
    it = pick(it, S, 'IncreasedLife', 1);
    it = ok(apply(it, S, cur('regal'), om('om-dex-coro')), 'Dextral Coronation');
    while (side(it, 2).length < 3) it = ok(apply(it, S, cur('exalt'), om('om-dex-exal')), 'Dextral Exaltation');
    const prefixesBefore = side(it, 1).length;
    const r = apply(it, S, perfect, om('om-dex-crys'));
    const out = ok(r, 'Dextral Crystallisation');
    assert.equal(r.removed[0].row.gen, 2, 'Dextral Crystallisation tirou um prefixo');
    assert.ok(!r.removed[0].fractured, 'tirou o fraturado');
    assert.ok(out.mods.some((m) => m.fractured && m.row.fam === 'FireResistance'));
    assert.ok(out.mods.some((m) => m.row.id === perfect.row.id && m.src === 'essence'));
    assert.equal(side(out, 1).length, prefixesBefore + 1);
    assert.equal(side(out, 2).length, 2);
    done++;
  }
  assert.equal(done, RUNS);
});

test('falha: Dextral Crystallisation com prefixos cheios (o prefixo da essência não cabe)', () => {
  const S = 'Body_Armours_str';
  let it = pick(fresh(S), S, 'FireResistance', 2, 'fractured');
  it = pick(it, S, 'ColdResistance', 2);
  for (const f of sideFams(S, 1, 3, ['IncreasedLife', 'MaximumLifeIncreasePercent'])) it = pick(it, S, f, 1);
  assert.equal(apply(it, S, essence(S, 'Perfect Essence of the Body'), om('om-dex-crys')).key, 'craft.err.noPrefix');
});

test('falha: Crystallisation não serve em essência comum, a comum não serve em raro e a Perfect não serve em mágico', () => {
  const S = 'Body_Armours_str';
  const it = ok(apply(fresh(S), S, cur('alchemy')), 'alchemy');
  assert.equal(apply(it, S, essence(S, 'Essence of the Body'), om('om-dex-crys')).key, 'craft.err.needMagic');
  assert.equal(apply(it, S, essence(S, 'Essence of the Body')).key, 'craft.err.needMagic');
  const magic = ok(apply(fresh(S), S, cur('transmute')), 'transmute');
  assert.equal(apply(magic, S, essence(S, 'Essence of the Body'), om('om-dex-crys')).key, 'craft.err.omen');
  assert.equal(apply(magic, S, essence(S, 'Perfect Essence of the Body')).key, 'craft.err.needRare');
});

test('Sinistral Crystallisation com Perfect Essence de sufixo, Alloy e essência corrompida: só sai prefixo', () => {
  for (const [S, name] of [['Gloves_int', 'Perfect Essence of Grounding'], ['Gloves_int', 'Swift Alloy'], ['Boots_dex', 'Essence of Horror']]) {
    const mat = essence(S, name);
    let worked = 0;
    for (let i = 0; i < RUNS / 3; i++) {
      const it = full(ok(apply(fresh(S), S, cur('alchemy')), 'alchemy'), S);
      const r = apply(it, S, mat, om('om-sin-crys'));
      if (!r.ok) {
        // Sinistral frees a prefix, but the essence mod is a suffix: on a full item it can't fit.
        assert.ok(['craft.err.noSuffix', 'craft.err.sameFamily'].includes(r.key), `${name}: ${r.key}`);
        continue;
      }
      worked++;
      assert.equal(r.removed[0].row.gen, 1, `${name}: Sinistral tirou sufixo`);
    }
    // On a full item the suffix essence never fits after a prefix is removed.
    assert.equal(worked, 0, `${name}: sufixo entrou num item com sufixos cheios`);
    const open = ok(apply(fresh(S), S, cur('alchemy'), om('om-sin-alch')), 'Sinistral Alchemy');
    const r = apply(open, S, mat, om('om-sin-crys'));
    if (!open.mods.some((m) => m.row.fam === mat.row.fam)) assert.equal(ok(r, name) && r.removed[0].row.gen, 1, name);
  }
});

// 2. Essence on a magic base.
test('Transmute + essência no mágico: vira raro, mantém o mod e garante o da essência', () => {
  const S = 'Rings';
  const ess = essence(S, 'Essence of Insulation');
  for (let i = 0; i < RUNS; i++) {
    const m = ok(apply(fresh(S), S, cur('transmute')), 'transmute');
    const r = apply(m, S, ess);
    if (m.mods[0].row.fam === 'FireResistance') {
      assert.equal(r.key, 'craft.err.sameFamily');
      continue;
    }
    const it = ok(r, 'essência');
    assert.equal(it.rarity, 'rare');
    assert.ok(it.mods.some((x) => x.uid === m.mods[0].uid), 'perdeu o mod do mágico');
    assert.equal(it.mods.length, 2);
    assert.equal(r.removed.length, 0);
  }
});

test('falha: essência acima do iLvl; segunda essência no mesmo item', () => {
  const S = 'Rings';
  const m = ok(apply(fresh(S, 30), S, cur('transmute')), 'transmute');
  assert.equal(apply(m, S, essence(S, 'Essence of Thawing')).key, 'craft.err.ilvlLow');
  let it = pick(fresh(S), S, 'IncreasedLife', 1);
  it = ok(apply(it, S, essence(S, 'Essence of Ruin')), 'essência');
  it = full(it, S);
  for (let i = 0; i < RUNS; i++) {
    const r = apply(it, S, essence(S, 'Swift Alloy'));
    if (!r.ok) assert.ok(['craft.err.essenceLimit', 'craft.err.noSuffix'].includes(r.key), r.key);
    else assert.ok(r.removed.some((x) => x.src === 'essence'), 'duas essências no item');
  }
});

// 3. Chaos with omens.
test('Chaos + Whittling tira o de menor nível (pulando o fraturado)', () => {
  const S = 'Bows';
  for (let i = 0; i < RUNS; i++) {
    const it = ok(apply(full(ok(apply(fresh(S), S, cur('alchemy')), 'alchemy'), S), S, cur('fracture')), 'fracture');
    const low = Math.min(...it.mods.filter((m) => !m.fractured).map((m) => m.row.lvl));
    const r = apply(it, S, cur('chaos'), om('om-whit'));
    ok(r, 'whittling');
    assert.equal(r.removed[0].row.lvl, low);
    assert.ok(!r.removed[0].fractured);
  }
});

test('Chaos + Sinistral/Dextral Erasure; falha quando o lado só tem o fraturado', () => {
  const S = 'Bows';
  for (let i = 0; i < RUNS; i++) {
    const it = ok(apply(fresh(S), S, cur('alchemy')), 'alchemy');
    for (const [id, g] of [['om-sin-eras', 1], ['om-dex-eras', 2]]) {
      const r = apply(it, S, cur('chaos'), om(id));
      if (!side(it, g).length) assert.equal(r.key, 'craft.err.noSideMods');
      else assert.equal(ok(r, id) && r.removed[0].row.gen, g);
    }
  }
  let it = pick(fresh(S), S, sideFams(S, 2, 1)[0], 2, 'fractured');
  it = pick(it, S, sideFams(S, 1, 1)[0], 1);
  it = ok(apply(it, S, cur('regal'), om('om-sin-coro')), 'Sinistral Coronation');
  assert.equal(apply(it, S, cur('chaos'), om('om-dex-eras')).key, 'craft.err.noSideMods');
});

// 4. Annulment with omens.
test('Sinistral + Greater Annulment tira 2 prefixos; falha com 1 prefixo; Dextral tira só sufixo', () => {
  const S = 'Amulets';
  for (let i = 0; i < RUNS; i++) {
    const it = ok(apply(fresh(S), S, cur('alchemy'), om('om-sin-alch')), 'Sinistral Alchemy');
    assert.equal(side(it, 1).length, Math.min(3, E.sideMax(it, 1)));
    const r = apply(it, S, cur('annul'), om('om-sin-ann', 'om-gr-ann'));
    assert.ok(ok(r, 'greater') && r.removed.length === 2 && r.removed.every((m) => m.row.gen === 1));
    const d = apply(it, S, cur('annul'), om('om-dex-ann'));
    assert.equal(ok(d, 'dextral') && d.removed[0].row.gen, 2);
  }
  // Last amulet base (Distorted) allows only 2 suffixes: Dextral Alchemy gives 2 suffixes + 2 prefixes.
  const it = ok(apply(fresh(S, 82, 0), S, cur('alchemy'), om('om-dex-alch')), 'Dextral Alchemy');
  assert.equal(side(it, 1).length, 1);
  const dist = ok(apply(fresh(S), S, cur('alchemy'), om('om-dex-alch')), 'Dextral Alchemy no Distorted');
  assert.equal(side(dist, 2).length, E.sideMax(dist, 2));
  assert.equal(apply(it, S, cur('annul'), om('om-sin-ann', 'om-gr-ann')).key, 'craft.err.noSideMods');
});

// 5. Finishing with Exalts.
test('Greater Exaltation com prefixos cheios põe os 2 no sufixo; Sinistral + Greater com 1 vaga falha', () => {
  const S = 'Quarterstaves';
  for (let i = 0; i < RUNS; i++) {
    const it = ok(apply(fresh(S), S, cur('alchemy'), om('om-sin-alch')), 'Sinistral Alchemy');
    const r = apply(it, S, cur('exalt'), om('om-gr-exal'));
    assert.ok(ok(r, 'greater') && r.added.length === 2 && r.added.every((m) => m.row.gen === 2));
  }
  let it = ok(apply(fresh(S), S, cur('alchemy'), om('om-dex-alch')), 'Dextral Alchemy');
  it = ok(apply(it, S, cur('exalt'), om('om-sin-exal')), 'Sinistral Exaltation');
  assert.equal(side(it, 1).length, 2);
  assert.ok(['craft.err.noPrefix', 'craft.err.full'].includes(apply(it, S, cur('exalt'), om('om-sin-exal', 'om-gr-exal')).key));
  const one = ok(apply(ok(apply(fresh(S), S, cur('alchemy'), om('om-dex-alch')), 'dex'), S, cur('exalt'), om('om-sin-exal')), 'sin');
  assert.equal(apply(ok(apply(one, S, cur('annul'), om('om-dex-ann')), 'dex ann'), S, cur('exalt'), om('om-sin-exal', 'om-gr-exal')).key, 'craft.err.noPrefix');
  const two = ok(apply(ok(apply(fresh(S), S, cur('alchemy'), om('om-dex-alch')), 'dex'), S, cur('exalt'), om('om-sin-exal', 'om-gr-exal')), 'Sinistral + Greater');
  assert.equal(side(two, 1).length, 3);
});

test('Perfect Transmute → Perfect Aug → Perfect Regal → Perfect Exalt: mods com nível ≥ 70/70/50/50', () => {
  const S = 'Wands';
  for (let i = 0; i < RUNS; i++) {
    let it = ok(apply(fresh(S), S, cur('transmute:perfect')), 'perfect transmute');
    assert.ok(it.mods[0].row.lvl >= 70);
    const a = apply(it, S, cur('augment:perfect'));
    if (a.ok) assert.ok(a.added[0].row.lvl >= 70);
    it = ok(apply(a.ok ? a.item : it, S, cur('regal:perfect')), 'perfect regal');
    const x = apply(it, S, cur('exalt:perfect'), om('om-gr-exal'));
    if (x.ok) assert.ok(x.added.every((m) => m.row.lvl >= 50));
  }
  assert.equal(apply(fresh(S, 45), S, cur('transmute:perfect')).key, 'craft.err.noPool');
});

// 6. Alchemy and Regal omens.
test('Alchemy em normal e em mágico (1.0), Dextral Alchemy 1+3, Dextral Coronation', () => {
  const S = 'Belts';
  for (let i = 0; i < RUNS; i++) {
    const m = ok(apply(fresh(S), S, cur('transmute')), 'transmute');
    const r = ok(apply(m, S, cur('alchemy'), om('om-dex-alch')), 'Dextral Alchemy no mágico');
    assert.ok(side(r, 2).length === 3 && side(r, 1).length === 1);
    assert.ok(!r.mods.some((x) => x.uid === m.mods[0].uid), 'manteve o mod do mágico');
    const c = apply(m, S, cur('regal'), om('om-dex-coro'));
    const added = ok(c, 'coronation').mods.find((x) => !m.mods.some((y) => y.uid === x.uid));
    assert.equal(added.row.gen, 2);
  }
  const rare = ok(apply(fresh(S), S, cur('alchemy')), 'alchemy');
  assert.equal(apply(rare, S, cur('alchemy')).key, 'craft.err.needNormalOrMagic');
  // A fractured modifier placed by hand on a magic item survives the Alchemy.
  const fr = pick(fresh(S), S, 'IncreasedLife', 1, 'fractured');
  const al = ok(apply(fr, S, cur('alchemy'), om('om-dex-alch')), 'alchemy com fraturado');
  assert.ok(al.mods.some((m) => m.fractured && m.uid === fr.mods[0].uid) && al.mods.length === 4 && side(al, 2).length === 3);
});

// 7. Abyss: bones, Necromancy, lord omens, Light, Putrefaction.
test('osso + Omen of the Liege em arco iLvl 82: a revelação sempre traz Amanamu, também ao rerrolar', () => {
  const S = 'Bows';
  const bone = E.boneMaterials(load(S)).find((b) => b.name === 'Preserved Jawbone');
  for (let i = 0; i < RUNS / 3; i++) {
    const it = ok(apply(fresh(S), S, cur('alchemy')), 'alchemy');
    const u = ok(apply(it, S, bone, om('om-liege')), 'liege');
    assert.ok(E.revealOptions(u, load(S), rnd).some((o) => o.lord === 'amanamu'));
    const again = E.revealOptions(u, load(S), rnd);
    assert.ok(again.some((o) => o.lord === 'amanamu'), 'rerrolar perdeu o lorde');
    const rv = E.reveal(u, again[0], rnd);
    assert.ok(rv && rv.item.mods.filter((m) => m.src === 'desecrated').length === 1);
  }
});

test('falha: lorde em armadura, lorde com iLvl 60, Gnawed acima de 64, segundo osso, Putrefaction em item profanado', () => {
  const body = ok(apply(fresh('Body_Armours_int'), 'Body_Armours_int', cur('alchemy')), 'alchemy');
  assert.equal(apply(body, 'Body_Armours_int', E.boneMaterials(load('Body_Armours_int'))[1], om('om-black')).key, 'craft.err.omenLord');
  const S = 'Rings';
  const bones = E.boneMaterials(load(S));
  const low = ok(apply(fresh(S, 60), S, cur('alchemy')), 'alchemy');
  assert.equal(apply(low, S, bones[1], om('om-sover')).key, 'craft.err.ilvlLow');
  const high = ok(apply(fresh(S, 65), S, cur('alchemy')), 'alchemy');
  assert.equal(apply(high, S, bones[0]).key, 'craft.err.maxIlvl');
  const once = ok(apply(high, S, bones[1]), 'osso');
  assert.equal(apply(once, S, bones[2]).key, 'craft.err.hasDesecrated');
  assert.equal(apply(once, S, bones[1], om('om-putre')).key, 'craft.err.hasDesecrated');
});

test('cetro: osso funciona, mas presságio de lorde recusa (o cetro não tem mods de lorde)', () => {
  const S = 'Sceptres';
  const it = ok(apply(fresh(S), S, cur('alchemy')), 'alchemy');
  const bone = E.boneMaterials(load(S))[1];
  ok(apply(it, S, bone), 'osso no cetro');
  for (const id of ['om-black', 'om-liege', 'om-sover']) assert.equal(apply(it, S, bone, om(id)).key, 'craft.err.noDesecratedSide', id);
});

test('armadura só tem profanado no sufixo: Sinistral Necromancy recusa, Dextral e sem presságio vão no sufixo', () => {
  const S = 'Body_Armours_int';
  const rib = E.boneMaterials(load(S)).find((b) => b.name === 'Preserved Rib');
  for (let i = 0; i < RUNS; i++) {
    const it = ok(apply(fresh(S), S, cur('alchemy')), 'alchemy');
    assert.equal(apply(it, S, rib, om('om-sin-necro')).key, 'craft.err.noDesecratedSide');
    assert.equal(ok(apply(it, S, rib), 'rib').mods.find((m) => m.unrevealed).row.gen, 2);
    assert.equal(ok(apply(it, S, rib, om('om-dex-necro')), 'dextral').mods.find((m) => m.unrevealed).row.gen, 2);
  }
});

test('osso em item cheio tira um mod aleatório do mesmo lado (PoE2DB) e nunca o fraturado', () => {
  for (const S of ['Amulets', 'Helmets_int']) {
    const bone = E.boneMaterials(load(S))[1];
    for (let i = 0; i < RUNS / 2; i++) {
      const it = ok(apply(full(ok(apply(fresh(S), S, cur('alchemy')), 'alchemy'), S), S, cur('fracture')), 'fracture');
      const r = apply(it, S, bone);
      ok(r, 'osso cheio');
      assert.equal(r.removed.length, 1);
      assert.ok(!r.removed[0].fractured);
      assert.equal(r.item.mods.length, E.totalMax(it));
      assert.equal(r.added[0].row.gen, r.removed[0].row.gen);
      if (S === 'Helmets_int') assert.equal(r.removed[0].row.gen, 2, 'elmo: tirou prefixo para profanado');
    }
  }
});

test('Omen of Light: Annul tira só o profanado e dá para profanar de novo; sem profanado falha', () => {
  const S = 'Rings';
  const bone = E.boneMaterials(load(S)).find((b) => b.name === 'Ancient Collarbone');
  for (let i = 0; i < RUNS; i++) {
    let it = ok(apply(fresh(S), S, cur('alchemy')), 'alchemy');
    assert.equal(apply(it, S, cur('annul'), om('om-light')).key, 'craft.err.noDesecrated');
    it = ok(apply(it, S, bone), 'osso');
    const opts = E.revealOptions(it, load(S), rnd);
    assert.ok(opts.every((o) => o.lvl >= 40), 'Ancient com opção abaixo do nível 40');
    it = E.reveal(it, opts[0], rnd).item;
    const r = apply(it, S, cur('annul'), om('om-light'));
    assert.ok(ok(r, 'light') && r.removed[0].src === 'desecrated' && r.item.mods.length === 4);
    ok(apply(r.item, S, bone), 'profanar de novo');
  }
});

test('Putrefaction: até 6 ocultos, corrompe e trava o item', () => {
  for (const S of ['Bows', 'Body_Armours_str', 'Ruby']) {
    const it = ok(apply(fresh(S), S, cur('alchemy')), 'alchemy');
    const r = ok(apply(it, S, E.boneMaterials(load(S)).at(-1), om('om-putre')), 'putrefaction');
    assert.ok(r.corrupted && r.mods.every((m) => m.unrevealed));
    assert.equal(r.mods.length, Math.min(6, E.totalMax(r)), S);
    assert.equal(apply(r, S, cur('exalt')).key, 'craft.err.corrupted');
  }
});

test('Altered Collarbone pode oferecer modificador Otherworldly no anel', () => {
  const S = 'Rings';
  const alt = E.boneMaterials(load(S)).find((b) => b.altered);
  const other = new Set((load(S).sources ?? []).filter((s) => s.id === 'otherworldly').flatMap((s) => s.rows.map((r) => r.fam)));
  let hits = 0;
  for (let i = 0; i < RUNS; i++) {
    const u = ok(apply(ok(apply(fresh(S), S, cur('alchemy')), 'alchemy'), S, alt), 'altered');
    if (E.revealOptions(u, load(S), rnd).some((o) => other.has(o.fam))) hits++;
  }
  assert.ok(alt && other.size && hits > 0, `nenhuma opção Otherworldly em ${RUNS} revelações`);
});

// 8. Fracture and the end of the craft.
test('Fracturing nunca fratura profanado; 3 comuns + 1 profanado não bastam', () => {
  const S = 'Rings';
  const bone = E.boneMaterials(load(S))[1];
  for (let i = 0; i < RUNS; i++) {
    let it = ok(apply(fresh(S), S, cur('alchemy')), 'alchemy');
    it = ok(apply(it, S, bone), 'osso');
    it = E.reveal(it, E.revealOptions(it, load(S), rnd)[0], rnd).item;
    const f = ok(apply(it, S, cur('fracture')), 'fracture');
    assert.ok(f.mods.find((m) => m.fractured).src !== 'desecrated');
    assert.equal(apply(f, S, cur('fracture')).key, 'craft.err.alreadyFractured');
    const three = ok(apply(it, S, cur('annul'), om('om-light')), 'light');
    const withD = ok(apply(ok(apply(three, S, cur('annul')), 'annul'), S, bone), 'osso');
    assert.equal(apply(withD, S, cur('fracture')).key, 'craft.err.fractureNeed4');
  }
});

test('Essence of the Breach: mod fraturado; recusa se já tem fraturado', () => {
  const S = 'Rings';
  const breach = essence(S, 'Essence of the Breach');
  for (let i = 0; i < RUNS / 10; i++) {
    const it = ok(apply(fresh(S), S, cur('alchemy')), 'alchemy');
    const r = apply(it, S, breach);
    if (!r.ok) {
      assert.equal(r.key, 'craft.err.noPrefix');
      continue;
    }
    assert.ok(r.item.mods.find((m) => m.row.id === breach.row.id).fractured);
    assert.equal(apply(r.item, S, cur('fracture')).key, 'craft.err.alreadyFractured');
    assert.equal(apply(ok(apply(it, S, cur('fracture')), 'fracture'), S, breach).key, 'craft.err.alreadyFractured');
  }
});

test('Divine + Sanctification: 78% a 122% arredondado para cima, e o item trava', () => {
  const S = 'Rings';
  for (let i = 0; i < RUNS; i++) {
    const it = ok(apply(fresh(S), S, cur('alchemy')), 'alchemy');
    const s = ok(apply(it, S, cur('divine'), om('om-sanct')), 'sanctify');
    s.mods.forEach((m, k) =>
      m.vals.forEach((v, j) => {
        const o = it.mods[k].vals[j];
        const [a, b] = [Math.ceil(o * 0.78), Math.ceil(o * 1.22)].sort((x, y) => x - y);
        assert.ok(v >= a && v <= b, `${o} → ${v}`);
      }),
    );
    for (const id of ['exalt', 'chaos', 'divine', 'annul']) assert.equal(apply(s, S, cur(id)).key, 'craft.err.sanctified');
  }
  const magic = ok(apply(fresh(S), S, cur('transmute')), 'transmute');
  assert.equal(apply(magic, S, cur('divine'), om('om-sanct')).key, 'craft.err.needRare');
});

// 9. Jewels, flux and sockets.
test('joia: Transmute → Aug → Regal → Exalt chega a 2+2 e para', () => {
  for (const S of ['Ruby', 'Emerald', 'Sapphire', 'Diamond', 'Time-Lost_Ruby', 'Time-Lost_Diamond']) {
    for (let i = 0; i < RUNS / 10; i++) {
      let it = ok(apply(fresh(S), S, cur('transmute')), 'transmute');
      it = ok(apply(it, S, cur('augment')), 'aug');
      it = ok(apply(it, S, cur('regal')), 'regal');
      it = ok(apply(it, S, cur('exalt')), 'exalt');
      assert.ok(side(it, 1).length === 2 && side(it, 2).length === 2, S);
      assert.equal(apply(it, S, cur('exalt')).key, 'craft.err.full');
    }
  }
});

test('Flux troca uma resistência pela do flux; recusa se já tem a de destino ou não tem resistência', () => {
  const S = 'Rings';
  const blaze = E.FLUXES.find((f) => f.id === 'flux:fire');
  for (let i = 0; i < RUNS; i++) {
    const it = pick(fresh(S), S, 'ColdResistance', 2);
    const r = ok(apply(it, S, blaze), 'flux');
    assert.ok(r.mods.some((m) => m.row.fam === 'FireResistance') && !r.mods.some((m) => m.row.fam === 'ColdResistance'));
    assert.equal(apply(pick(it, S, 'FireResistance', 1 + 1), S, blaze).key, 'craft.err.sameFamily');
  }
  assert.equal(apply(pick(fresh(S), S, 'IncreasedLife', 1), S, blaze).key, 'craft.err.noResist');
});

test('runas: corpo com 2 soquetes; Serle\'s Triumph dá +1 sufixo e só 1 por item; soquetes cheios recusam', () => {
  const S = 'Body_Armours_str';
  const d = load(S);
  const serle = E.socketMaterials(d).find((m) => m.socket.fam === E.SERLE_FAM);
  let it = fresh(S);
  assert.equal(it.sockets, 2);
  assert.ok(serle, 'sem Serle');
  it = ok(apply(it, S, serle), 'serle');
  assert.equal(apply(it, S, serle).key, 'craft.err.limited');
  assert.equal(E.sideMax({ ...it, rarity: 'rare' }, 2), 4);
  const rune = E.socketMaterials(d).find((m) => !E.isBound(m.socket));
  it = ok(apply(it, S, rune), 'runa');
  assert.equal(apply(it, S, rune).key, 'craft.err.socketsFull');
});

if (failed.length) {
  console.log(failed.join('\n'));
  console.log(`táticas de craft: ${failed.length} de ${passed + failed.length} falharam`);
  process.exit(1);
}
console.log(`ok (táticas de craft) ${passed} táticas, até ${RUNS} repetições cada`);
