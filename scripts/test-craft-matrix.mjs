// Usage: node --no-warnings scripts/test-craft-matrix.mjs
// Every material and omen on every class and base, in every item state: checks the result of each use and that each one
// succeeds somewhere and is refused somewhere (with a message that exists in both languages).
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import * as E from '../renderer/src/web/craft/craft-engine.ts';

const root = path.resolve(import.meta.dirname, '..');
const load = (slug) => JSON.parse(fs.readFileSync(path.join(root, `renderer/public/data/craft/${slug}.json`), 'utf8'));
const index = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/craft/index.json'), 'utf8'));
const dict = (f) => new Set([...fs.readFileSync(path.join(root, 'renderer/src/web/i18n', f), 'utf8').matchAll(/'(craft\.err\.[\w.]+)'\s*:/g)].map((m) => m[1]));
const KEYS = { en: dict('en.ts'), pt: dict('pt-BR.ts') };
const cur = (id) => E.CURRENCIES.find((m) => m.id === id);
const omen = (id) => E.OMENS.find((o) => o.id === id);
let seed = 424242;
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const RANGE = /\((-?\d+(?:\.\d+)?)[—–-](-?\d+(?:\.\d+)?)\)/g;

const seen = new Map();
const mark = (k, ok) => {
  const s = seen.get(k) ?? { ok: 0, no: 0 };
  s[ok ? 'ok' : 'no']++;
  seen.set(k, s);
};
let uses = 0;

const sideCount = (it, g) => it.mods.filter((m) => m.row.gen === g).length;
const snap = (it) => JSON.stringify(it);

// Rules that hold after any successful use.
function check(it, d, ctx) {
  for (const g of [1, 2]) assert.ok(sideCount(it, g) <= E.sideMax(it, g), `${ctx}: lado ${g} passou do limite`);
  if (it.rarity === 'magic') assert.ok(it.mods.length <= 2, `${ctx}: mágico com mods demais`);
  if (it.rarity === 'normal') assert.equal(it.mods.length, 0, `${ctx}: normal com mods`);
  const fams = it.mods.filter((m) => !m.unrevealed).map((m) => m.row.fam);
  assert.equal(new Set(fams).size, fams.length, `${ctx}: família repetida`);
  assert.ok(it.mods.filter((m) => m.fractured).length <= 1, `${ctx}: dois fraturados`);
  if (!it.corrupted) assert.ok(it.mods.filter((m) => m.src === 'desecrated').length <= 1, `${ctx}: dois profanados`);
  for (const m of it.mods) {
    if (m.unrevealed) continue;
    if (m.src !== 'essence') assert.ok(m.row.lvl <= it.ilvl, `${ctx}: ${m.row.fam} nível ${m.row.lvl} > iLvl ${it.ilvl}`);
    const ranges = [...m.row.en.matchAll(RANGE)].map((x) => [Number(x[1]), Number(x[2])]);
    if (!it.sanctified) ranges.forEach(([a, b], i) => assert.ok(m.vals[i] >= Math.min(a, b) && m.vals[i] <= Math.max(a, b), `${ctx}: valor fora da faixa em ${m.row.fam}`));
  }
  assert.ok(it.socketed.length <= it.sockets, `${ctx}: soquetes`);
}

// What each material must have done on a success.
function post(before, r, d, mat, oms, ctx) {
  const it = r.item;
  const has = (e) => oms.some((o) => o.effect === e);
  const side = E.sideOf(oms);
  const n = (x) => x.mods.length;
  if (!has('putrefaction') && mat.action !== 'alchemy') {
    for (const m of before.mods.filter((x) => x.fractured)) assert.ok(it.mods.some((x) => x.uid === m.uid && x.fractured), `${ctx}: o fraturado saiu`);
  }
  for (const m of r.added) if (m.src === 'explicit') assert.ok(m.row.lvl >= mat.minLvl, `${ctx}: nível ${m.row.lvl} abaixo do mínimo ${mat.minLvl}`);
  switch (mat.action) {
    case 'transmute':
      assert.ok(it.rarity === 'magic' && n(it) === 1, ctx);
      break;
    case 'augment':
      assert.ok(it.rarity === 'magic' && n(it) === n(before) + 1, ctx);
      break;
    case 'regal':
      assert.ok(it.rarity === 'rare' && n(it) === n(before) + 1, ctx);
      if (side) assert.equal(r.added[0].row.gen, side, `${ctx}: Coronation no lado errado`);
      break;
    case 'alchemy':
      assert.ok(it.rarity === 'rare' && n(it) === 4, ctx);
      assert.ok(before.mods.every((m) => m.fractured === it.mods.some((x) => x.uid === m.uid)), `${ctx}: Alchemy manteve mod do mágico (ou perdeu o fraturado)`);
      if (side) assert.equal(sideCount(it, side), Math.min(3, E.sideMax(it, side)), `${ctx}: Alchemy com presságio sem 3 do lado`);
      break;
    case 'exalt':
      assert.equal(n(it), n(before) + (has('greater') ? 2 : 1), ctx);
      if (side) assert.ok(r.added.every((m) => m.row.gen === side), `${ctx}: Exaltation no lado errado`);
      break;
    case 'chaos': {
      assert.ok(n(it) === n(before) && r.removed.length === 1 && r.added.length === 1, ctx);
      if (side) assert.equal(r.removed[0].row.gen, side, `${ctx}: Erasure tirou do lado errado`);
      if (has('whittling')) {
        const low = Math.min(...before.mods.filter((m) => !m.fractured && (!side || m.row.gen === side)).map((m) => m.row.lvl));
        assert.equal(r.removed[0].row.lvl, low, `${ctx}: Whittling não tirou o de menor nível`);
      }
      break;
    }
    case 'annul':
      assert.equal(r.removed.length, has('greater') ? 2 : 1, ctx);
      if (side) assert.ok(r.removed.every((m) => m.row.gen === side), `${ctx}: Annulment no lado errado`);
      if (has('light')) assert.ok(r.removed.every((m) => m.src === 'desecrated'), `${ctx}: Light tirou mod comum`);
      break;
    case 'divine':
      assert.deepEqual(it.mods.map((m) => m.row.id), before.mods.map((m) => m.row.id), `${ctx}: Divine trocou mods`);
      if (has('sanctify')) assert.ok(it.sanctified, ctx);
      break;
    case 'fracture':
      assert.equal(it.mods.filter((m) => m.fractured).length, 1, ctx);
      assert.ok(it.mods.every((m) => !m.fractured || m.src !== 'desecrated'), `${ctx}: fraturou profanado`);
      break;
    case 'desecrate':
      if (has('putrefaction')) assert.ok(it.corrupted && it.mods.every((m) => m.unrevealed) && n(it) > 0, ctx);
      else {
        const u = r.added[0];
        assert.ok(u.unrevealed && n(it) === n(before) + 1 - r.removed.length, ctx);
        assert.ok(E.desecrateSides(d).includes(u.row.gen), `${ctx}: profanado num lado que a classe não tem`);
        if (side) assert.equal(u.row.gen, side, `${ctx}: Necromancy no lado errado`);
        // A mod only goes when every side the bone can use (class and omen) is full, and it comes from the side the new one takes.
        const usable = E.desecrateSides(d).filter((g) => !side || g === side);
        if (r.removed.length) {
          assert.ok(usable.every((g) => sideCount(before, g) >= E.sideMax(before, g)), `${ctx}: tirou mod com vaga sobrando`);
          assert.equal(r.removed[0].row.gen, u.row.gen, `${ctx}: tirou do outro lado`);
        } else assert.ok(usable.some((g) => sideCount(before, g) < E.sideMax(before, g)), ctx);
      }
      break;
    case 'essence':
      assert.ok(it.rarity === 'rare' && it.mods.some((m) => m.row.id === mat.row.id && m.src === 'essence'), `${ctx}: essência não garantiu o mod`);
      if (before.rarity === 'rare') assert.equal(r.removed.length, 1, `${ctx}: Perfect não tirou um mod`);
      if (side) assert.equal(r.removed[0].row.gen, side, `${ctx}: Crystallisation tirou do lado errado`);
      break;
    case 'flux':
      assert.ok(it.mods.some((m) => m.row.fam === mat.flux.to), `${ctx}: flux sem a resistência de destino`);
      break;
    case 'socket':
      assert.equal(it.socketed.length, before.socketed.length + 1, ctx);
      break;
  }
}

// Expected success (true), refusal (false) or "depends on the pool" (undefined) from the item state alone.
function expected(st, d, mat) {
  const it = st.item;
  if (it.corrupted || it.sanctified) return false;
  const r = it.rarity;
  switch (mat.action) {
    case 'transmute':
      return r === 'normal' ? undefined : false;
    case 'alchemy':
      return r === 'rare' ? false : undefined;
    case 'augment':
      return r === 'magic' && it.mods.length < 2 ? undefined : false;
    case 'regal':
      return r === 'magic' ? undefined : false;
    case 'exalt':
      return r !== 'rare' || it.mods.length >= E.totalMax(it) ? false : undefined;
    case 'chaos':
      return r === 'rare' ? undefined : false;
    case 'annul':
      return r === 'normal' ? false : undefined;
    case 'divine':
      return it.mods.length ? undefined : false;
    case 'fracture':
      return r !== 'rare' || it.mods.some((m) => m.fractured) || it.mods.filter((m) => m.src !== 'desecrated').length < 4 ? false : true;
    case 'desecrate':
      return r !== 'rare' || (mat.maxIlvl && it.ilvl > mat.maxIlvl) || it.mods.some((m) => m.src === 'desecrated') ? false : undefined;
    case 'essence':
      return ['lesser', 'normal', 'greater'].includes(mat.tier) ? (r === 'magic' ? undefined : false) : r === 'rare' ? undefined : false;
    case 'flux':
      return r === 'normal' ? false : undefined;
    case 'socket':
      return it.sockets > it.socketed.length ? undefined : false;
  }
  return undefined;
}

function use(st, d, mat, oms, label) {
  const before = snap(st.item);
  const r = E.apply(st.item, d, mat, oms, rnd);
  uses++;
  const ctx = `${d.slug} | ${st.item.base.name} | ilvl ${st.item.ilvl} | ${st.name} | ${mat.name}${oms.length ? ' + ' + oms.map((o) => o.name).join(' + ') : ''}`;
  assert.equal(snap(st.item), before, `${ctx}: o item original mudou`);
  const exp = oms.length ? (expected(st, d, mat) === false ? false : undefined) : expected(st, d, mat);
  if (exp !== undefined) assert.equal(r.ok, exp, `${ctx}: esperado ${exp ? 'funcionar' : 'recusar'} (${r.key ?? 'ok'})`);
  if (!r.ok) for (const lang of ['en', 'pt']) assert.ok(KEYS[lang].has(r.key), `${ctx}: aviso ${r.key} sem texto em ${lang}`);
  if (!r.ok) for (const v of Object.values(r.params ?? {})) assert.ok(typeof v === 'string' || Number.isFinite(v), `${ctx}: aviso ${r.key} com número inválido (${v})`);
  else {
    check(r.item, d, ctx);
    post(st.item, r, d, mat, oms, ctx);
  }
  mark(label, r.ok);
  return r;
}

// Item states every material is tried on.
function states(d, base, ilvl) {
  const fresh = { slug: d.slug, base, ilvl, rarity: 'normal', mods: [], sockets: E.defaultSockets(d), socketed: [], cap: E.rareCap(d) };
  const out = [{ name: 'normal', item: fresh }];
  const go = (it, m, oms = []) => {
    const r = E.apply(it, d, m, oms, rnd);
    return r.ok ? r.item : null;
  };
  const m1 = go(fresh, cur('transmute'));
  if (!m1) return out;
  out.push({ name: 'mágico 1', item: m1 });
  const m2 = go(m1, cur('augment'));
  if (m2) out.push({ name: 'mágico 2', item: m2 });
  const r3 = go(m1, cur('regal'));
  if (r3) out.push({ name: 'raro 2', item: r3 });
  const r4 = go(fresh, cur('alchemy'));
  if (!r4) return out;
  out.push({ name: 'raro 4', item: r4 });
  let full = r4;
  for (let i = 0; i < 4; i++) full = go(full, cur('exalt')) ?? full;
  out.push({ name: 'raro cheio', item: full });
  const fr = go(full, cur('fracture'));
  if (fr) {
    out.push({ name: 'raro cheio fraturado', item: fr });
    const open = go(fr, cur('annul'));
    if (open) out.push({ name: 'raro fraturado com vaga', item: open });
  }
  const bone = E.boneMaterials(d).find((b) => !b.maxIlvl || ilvl <= b.maxIlvl);
  if (bone) {
    const u = go(r4, bone);
    if (u) {
      out.push({ name: 'raro com profanado oculto', item: u });
      const opts = E.revealOptions(u, d, rnd);
      const rv = opts.length ? E.reveal(u, opts[0], rnd) : null;
      if (rv) out.push({ name: 'raro com profanado revelado', item: rv.item });
    }
  }
  out.push({ name: 'corrompido', item: { ...r4, corrupted: true } });
  const sc = go(r4, cur('divine'), [omen('om-sanct')]);
  if (sc) out.push({ name: 'santificado', item: sc });
  return out;
}

const SIDE = ['sinistral', 'dextral'];
const omenSets = (action) => {
  const list = E.OMENS.filter((o) => o.actions.includes(action));
  const sets = list.map((o) => [o]);
  // Pairs players stack: a side omen with Greater or Whittling, Light with Greater, side + lord.
  for (const a of list) for (const b of list) if (a.id < b.id && a.effect !== b.effect && !(SIDE.includes(a.effect) && SIDE.includes(b.effect))) sets.push([a, b]);
  return sets;
};

const t0 = Date.now();
const perClass = [];
for (const c of index.classes) {
  const d = load(c.slug);
  const mats = [...E.CURRENCIES, ...E.boneMaterials(d), ...E.essenceMaterials(d), ...E.alloyMaterials(d), ...E.FLUXES, ...E.socketMaterials(d)];
  const n0 = uses;
  d.bases.forEach((base, bi) => {
    // Every base: every currency in every state. First and last base: every material and omen, at three item levels.
    const deep = bi === 0 || bi === d.bases.length - 1;
    for (const ilvl of deep ? [45, 64, 82] : [82]) {
      for (const st of states(d, base, ilvl)) {
        for (const mat of deep ? mats : E.CURRENCIES) {
          const key = mat.action === 'essence' ? (mat.tier === 'alloy' ? 'alloy' : 'essência ' + mat.tier) : mat.action === 'socket' ? 'soquete' : mat.action === 'desecrate' ? 'osso ' + mat.name.split(' ')[0] : mat.id;
          use(st, d, mat, [], key);
          if (!deep) continue;
          for (const oms of omenSets(mat.action)) {
            const r = use(st, d, mat, oms, 'combo ' + oms.map((o) => o.id).join('+'));
            for (const o of oms) mark('omen ' + o.id, r.ok);
          }
        }
        const u = deep && E.firstUnrevealed(st.item);
        if (!u || st.item.corrupted) continue;
        const opts = E.revealOptions(st.item, d, rnd);
        assert.ok(opts.length >= 1 && opts.length <= 3, `${c.slug} ${st.name}: revelação com ${opts.length} opções`);
        for (const o of opts) {
          assert.equal(o.gen, u.row.gen, `${c.slug}: opção do lado errado`);
          assert.ok(!st.item.mods.some((m) => m.row.fam === o.fam), `${c.slug}: opção de família que o item já tem`);
          assert.ok(o.lvl <= ilvl && o.lvl >= (u.minLvl ?? 0), `${c.slug}: opção com nível fora`);
        }
        const rv = E.reveal(st.item, opts[0], rnd);
        assert.ok(rv && !rv.item.mods.some((m) => m.uid === u.uid), `${c.slug}: revelar falhou`);
        check(rv.item, d, `${c.slug} revelar`);
        mark('revelar', true);
      }
    }
  });
  perClass.push(`${c.slug} ${d.bases.length} bases · ${uses - n0} usos`);
}

// Lord omens guarantee one option of their lord among the three (weapon or jewellery, item level 65+).
for (const slug of ['Bows', 'Rings', 'Amulets', 'One_Hand_Maces']) {
  const d = load(slug);
  const base = { slug, base: d.bases.at(-1), ilvl: 82, rarity: 'normal', mods: [], sockets: 0, socketed: [], cap: E.rareCap(d) };
  const rare = E.apply(base, d, cur('alchemy'), [], rnd).item;
  for (const id of ['om-black', 'om-liege', 'om-sover']) {
    const o = omen(id);
    const bone = E.boneMaterials(d)[1];
    const r = E.apply(rare, d, bone, [o], rnd);
    assert.ok(r.ok, `${slug} ${o.name}`);
    for (let i = 0; i < 20; i++) assert.ok(E.revealOptions(r.item, d, rnd).some((x) => x.lord === o.effect), `${slug}: ${o.name} sem opção do lorde`);
    assert.equal(E.apply({ ...rare, ilvl: 60 }, d, bone, [o], rnd).key, 'craft.err.ilvlLow', `${slug}: ${o.name} com iLvl 60`);
  }
}

// Coverage: each currency, omen and material kind worked somewhere and was refused somewhere.
const problems = [];
const both = (k, label) => {
  const s = seen.get(k);
  if (!s?.ok || !s?.no) problems.push(`${label}: ${s?.ok ?? 0} ok / ${s?.no ?? 0} recusados`);
};
for (const m of E.CURRENCIES) both(m.id, m.name);
for (const o of E.OMENS.filter((x) => x.actions.some((a) => a !== 'reveal'))) both('omen ' + o.id, o.name);
for (const k of ['essência lesser', 'essência normal', 'essência greater', 'essência perfect', 'essência corrupted', 'alloy', 'soquete', 'osso Gnawed', 'osso Preserved', 'osso Ancient', 'osso Altered']) both(k, k);
for (const f of E.FLUXES) both(f.id, f.name);
assert.deepEqual(problems, [], 'cobertura');
const bases = index.classes.reduce((s, c) => s + c.bases, 0);
console.log([...seen].filter(([k]) => !k.startsWith('combo')).sort().map(([k, v]) => `  ${k}: ${v.ok} ok / ${v.no} recusados`).join('\n'));
console.log(`ok (matriz do craft) ${perClass.length} classes, ${bases} bases, ${uses} usos de material em ${((Date.now() - t0) / 1000).toFixed(1)} s`);
