// Usage: node scripts/test-craft-engine.mjs
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import * as E from '../renderer/src/web/craft/craft-engine.ts';

const root = path.resolve(import.meta.dirname, '..');
const data = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/craft/Bows.json'), 'utf8'));
const base = data.bases.find((b) => b.name === 'Fanatic Bow') ?? data.bases[data.bases.length - 1];
const fresh = () => ({ slug: data.slug, base, ilvl: 82, rarity: 'normal', mods: [], sockets: 2, socketed: [] });
const cur = (id) => E.CURRENCIES.find((m) => m.id === id);
let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);

let r = E.apply(fresh(), data, cur('transmute'), [], rnd);
assert.ok(r.ok && r.item.rarity === 'magic' && r.item.mods.length === 1);
assert.equal(E.apply(r.item, data, cur('transmute'), [], rnd).ok, false);
const a = E.apply(r.item, data, cur('augment'), [], rnd);
assert.ok(a.ok && a.item.mods.length === 2 && new Set(a.item.mods.map((m) => m.row.gen)).size === 2);
const g = E.apply(a.item, data, cur('regal'), [], rnd);
assert.ok(g.ok && g.item.rarity === 'rare' && g.item.mods.length === 3);
let it = g.item;
for (let i = 0; i < 3; i++) { const x = E.apply(it, data, cur('exalt'), [], rnd); assert.ok(x.ok, 'exalt ' + i); it = x.item; }
assert.equal(it.mods.length, 6);
assert.equal(E.apply(it, data, cur('exalt'), [], rnd).key, 'craft.err.full');
assert.ok([1, 2].every((s) => it.mods.filter((m) => m.row.gen === s).length === 3));
assert.equal(new Set(it.mods.map((m) => m.row.fam)).size, 6);
const c = E.apply(it, data, cur('chaos'), [], rnd); assert.ok(c.ok && c.item.mods.length === 6 && c.removed.length === 1 && c.added.length === 1);
const n = E.apply(it, data, cur('annul'), [], rnd); assert.ok(n.ok && n.item.mods.length === 5);
const d = E.apply(it, data, cur('divine'), [], rnd); assert.ok(d.ok && d.rerolled);
const f = E.apply(it, data, cur('fracture'), [], rnd); assert.ok(f.ok && f.item.mods.filter((m) => m.fractured).length === 1);
const om = E.OMENS.find((o) => o.id === 'om-sin-exal');
let t = E.apply(fresh(), data, cur('alchemy'), [], rnd).item;
const before = t.mods.filter((m) => m.row.gen === 1).length;
if (before < 3) { const s2 = E.apply(t, data, cur('exalt'), [om], rnd); assert.ok(s2.ok && s2.added[0].row.gen === 1); }
for (let i = 0; i < 50; i++) { const x = E.apply(fresh(), data, cur('transmute:perfect'), [], rnd); if (x.ok) assert.ok(x.item.mods[0].row.lvl >= 70); }
const mats = E.essenceMaterials(data);
assert.ok(mats.length > 5, 'essências');
const es = mats.find((m) => m.tier === 'normal' && m.row.lvl <= 82);
let mg = E.apply(fresh(), data, cur('transmute'), [], rnd).item;
if (mg.mods.some((m) => m.row.fam === es.row.fam)) mg.mods = [];
const er = E.apply(mg, data, es, [], rnd); assert.ok(er.ok && er.item.rarity === 'rare' && er.item.mods.some((m) => m.row.fam === es.row.fam), 'essência');
const pg = E.poolGroups(E.apply(fresh(), data, cur('transmute'), [], rnd).item, data);
assert.ok(Math.abs(pg.groups.reduce((s, x) => s + x.chance, 0) - 1) < 1e-9);
const wp = data.mods.filter((m) => m.gen === 1 && m.lvl <= 82).reduce((s, m) => s + m.w, 0);
const bones = E.boneMaterials(data);
assert.deepEqual(bones.map((b) => b.name), ['Gnawed Jawbone', 'Preserved Jawbone', 'Ancient Jawbone']);
let rr = E.apply(fresh(), data, cur('alchemy'), [], rnd).item;
assert.equal(E.apply(rr, data, bones[0], [], rnd).key, 'craft.err.maxIlvl');
const ds = E.apply(rr, data, bones[1], [], rnd);
assert.ok(ds.ok && ds.item.mods.filter((m) => m.unrevealed).length === 1 && ds.item.mods.length === 5);
assert.equal(E.apply(ds.item, data, bones[1], [], rnd).key, 'craft.err.hasDesecrated');
const opts = E.revealOptions(ds.item, data, rnd);
assert.ok(opts.length >= 1 && opts.length <= 3 && new Set(opts.map((o) => o.fam)).size === opts.length);
const rv = E.reveal(ds.item, opts[0], rnd);
assert.ok(rv && !rv.item.mods.some((m) => m.unrevealed) && rv.added.row.src === undefined && rv.item.mods.length === 5);
const om2 = E.OMENS.find((o) => o.id === 'om-black');
const dl = E.apply(rr, data, bones[1], [om2], rnd);
if (dl.ok) assert.ok(E.revealOptions(dl.item, data, rnd).some((o) => o.lord === 'kurgal'));
const light = E.OMENS.find((o) => o.id === 'om-light');
assert.equal(E.apply(rr, data, cur('annul'), [light], rnd).key, 'craft.err.noDesecrated');
assert.ok(E.apply(rv.item, data, cur('annul'), [light], rnd).removed[0].src === 'desecrated');
const put = E.apply(rr, data, bones[1], [E.OMENS.find((o) => o.id === 'om-putre')], rnd);
assert.ok(put.ok && put.item.corrupted && put.item.mods.length === 6 && put.item.mods.every((m) => m.unrevealed));
assert.equal(E.apply(put.item, data, cur('exalt'), [], rnd).key, 'craft.err.corrupted');
const alloys = E.alloyMaterials(data);
assert.ok(alloys.length >= 3, 'alloys do arco');
{
  let r4 = E.apply(fresh(), data, cur('alchemy'), [], rnd).item;
  const al = alloys.find((a) => a.row.lvl <= 82 && !r4.mods.some((m) => m.row.fam === a.row.fam));
  const ar = E.apply(r4, data, al, [], rnd);
  assert.ok(ar.ok && ar.removed.length === 1 && ar.item.mods.some((m) => m.row.fam === al.row.fam), 'alloy');
  assert.equal(E.apply(fresh(), data, al, [], rnd).key, 'craft.err.needRare');
}
const socks = E.socketMaterials(data);
assert.ok(socks.length > 20 && E.maxSockets(data) === 3);
let si = fresh();
for (let i = 0; i < 2; i++) { const x = E.apply(si, data, socks.find((s) => !E.isBound(s.socket)), [], rnd); assert.ok(x.ok); si = x.item; }
assert.equal(si.socketed.length, 2);
assert.equal(E.apply(si, data, socks[0], [], rnd).key, 'craft.err.socketsFull');
assert.equal(E.apply({ ...fresh(), sockets: 0 }, data, socks[0], [], rnd).key, 'craft.err.noSockets');
{
  const ring = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/craft/Rings.json'), 'utf8'));
  const row = (fam, lvl) => ring.mods.filter((m) => m.fam === fam && m.gen === 2).sort((a, b) => b.lvl - a.lvl)[lvl];
  const it0 = { slug: 'Rings', base: ring.bases[0], ilvl: 82, rarity: 'rare', mods: [], sockets: 0, socketed: [] };
  const mk = (r, v) => ({ uid: Math.random(), row: r, vals: [v], src: 'explicit', fractured: false });
  it0.mods = [mk(row('ColdResistance', 0), 40), mk(row('LightningResistance', 0), 38)];
  const f = E.apply(it0, ring, E.FLUXES.find((x) => x.id === 'flux:fire'), [], rnd);
  assert.ok(f.ok && f.item.mods.length === 2 && f.item.mods.filter((m) => m.row.fam === 'FireResistance').length === 1, 'flux fogo (uma conversão; a família não duplica)');
  assert.equal(E.apply({ ...it0, mods: [mk(row('FireResistance', 0), 40)] }, ring, E.FLUXES.find((x) => x.id === 'flux:fire'), [], rnd).key, 'craft.err.noResist');
  const bones = E.boneMaterials(ring);
  const alt = bones.find((b) => b.altered);
  assert.ok(alt, 'altered collarbone no anel');
  const dres = E.apply({ ...it0, mods: [] }, ring, alt, [], rnd);
  assert.ok(dres.ok && dres.item.mods[0].altered);
  assert.ok(E.revealOptions(dres.item, ring, rnd).length >= 1);
}
{
  const mg = E.apply(fresh(), data, cur('transmute'), [], rnd).item;
  assert.equal(E.apply(mg, data, cur('annul'), [], rnd).item.rarity, 'normal', 'annul tira o último mod do mágico');
  const ring2 = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/craft/Rings.json'), 'utf8'));
  const rw = (fam) => ring2.mods.filter((m) => m.fam === fam && m.gen === 2).sort((a, b) => b.lvl - a.lvl)[0];
  const mk2 = (r, v) => ({ uid: Math.random(), row: r, vals: [v], src: 'explicit', fractured: false });
  const fx = E.apply({ slug: 'Rings', base: ring2.bases[0], ilvl: 82, rarity: 'rare', mods: [mk2(rw('ColdResistance'), 40), mk2(rw('LightningResistance'), 38)], sockets: 0, socketed: [] }, ring2, E.FLUXES.find((x) => x.id === 'flux:fire'), [], rnd);
  assert.ok(fx.ok && fx.item.mods.filter((m) => m.row.fam === 'FireResistance').length === 1, 'flux não duplica a família');
  const full = E.apply(E.apply(fresh(), data, cur('alchemy'), [], rnd).item, data, bones[1], [], rnd).item;
  for (let i = 0; i < 20; i++) { const fr = E.apply(full, data, cur('fracture'), [], rnd); if (fr.ok) assert.ok(!fr.item.mods.find((m) => m.fractured).unrevealed, 'fratura em não revelado'); }
}
console.log('peso total de prefixos até iLvl 82:', wp);
console.log('motor OK');

{
  const astrid = socks.find((s) => s.socket.fam === E.ASTRID_FAM);
  const serle = socks.find((s) => s.socket.fam === E.SERLE_FAM);
  assert.ok(astrid && serle, 'runas presas existem');
  const s1 = E.apply({ ...fresh(), sockets: 3 }, data, astrid, [], rnd);
  assert.ok(s1.ok);
  assert.equal(E.apply(s1.item, data, astrid, [], rnd).key, 'craft.err.limited', 'Astrid só 1');
  assert.ok(E.apply(s1.item, data, serle, [], rnd).ok, 'Astrid + Serle cabem juntas');
  assert.equal(E.essenceMax(fresh()), 1);
  assert.equal(E.essenceMax(s1.item), 2);
  assert.equal(E.apply(fresh(), data, serle, [], rnd).ok, true);
  const s2 = E.apply(E.apply(fresh(), data, serle, [], rnd).item, data, serle, [], rnd);
  assert.equal(s2.key, 'craft.err.limited', 'Serle só 1');
  const rare = (it) => ({ ...it, rarity: 'rare' });
  assert.equal(E.sideMax(rare(s1.item), 2), 3, 'Astrid não dá sufixo extra');
  assert.equal(E.totalMax(rare(s1.item)), 6);
  const sr = E.apply(fresh(), data, serle, [], rnd).item;
  assert.equal(E.sideMax(rare(sr), 2), 4, 'Serle dá +1 sufixo');
  assert.equal(E.sideMax(rare(sr), 1), 3, 'Serle não mexe nos prefixos');
}
console.log('ok (runas presas)');

{
  let full = { ...fresh(), rarity: 'rare', mods: [] };
  for (let i = 0; i < 6; i++) { const x = E.apply(full, data, cur('exalt'), [], rnd); assert.ok(x.ok, 'exalt cheio ' + i); full = x.item; }
  assert.equal(full.mods.length, 6);
  const c = E.chaosPoolItem(full);
  assert.equal(c.mods.length, 5, 'Chaos tira um modificador antes de sortear');
  assert.equal(full.mods.length, 6, 'o item original não muda');
  assert.ok(E.poolGroups(c, data, { rarity: 'rare' }).totalWeight > 0, 'raro cheio ainda mostra chances no Chaos');
  console.log('ok (chaos)');
}

{
  // Base implicits shift the prefix/suffix cap of a rare.
  const load = (slug) => JSON.parse(fs.readFileSync(path.join(root, `renderer/public/data/craft/${slug}.json`), 'utf8'));
  const ring = load('Rings');
  const amu = load('Amulets');
  const on = (d, name, rarity = 'rare') => ({ slug: d.slug, base: d.bases.find((b) => b.name === name), ilvl: 82, rarity, mods: [], sockets: 0, socketed: [] });
  const caps = (d, name) => [E.sideMax(on(d, name), 1), E.sideMax(on(d, name), 2)];
  assert.deepEqual(caps(ring, 'Ruby Ring'), [3, 3]);
  assert.deepEqual(caps(ring, 'Dusk Ring'), [4, 2]);
  assert.deepEqual(caps(ring, 'Gloam Ring'), [2, 4]);
  assert.deepEqual(caps(ring, 'Penumbra Ring'), [5, 1]);
  assert.deepEqual(caps(ring, 'Tenebrous Ring'), [1, 5]);
  assert.deepEqual(caps(amu, 'Twisted Amulet'), [2, 3]);
  assert.deepEqual(caps(amu, 'Distorted Amulet'), [3, 2]);
  assert.deepEqual(caps(amu, 'Absent Amulet'), [2, 2]);
  assert.equal(E.totalMax(on(amu, 'Absent Amulet')), 4);
  assert.equal(E.sideMax(on(ring, 'Tenebrous Ring', 'magic'), 1), 1, 'mágico continua 1+1');
  const sin = E.OMENS.find((o) => o.id === 'om-sin-exal');
  const dex = E.OMENS.find((o) => o.id === 'om-dex-exal');
  const fill = (d, name, omen, n) => {
    let it = on(d, name);
    for (let i = 0; i < n; i++) { const x = E.apply(it, d, cur('exalt'), [omen], rnd); assert.ok(x.ok, name + ' exalt ' + i); it = x.item; }
    return it;
  };
  const gloam = fill(ring, 'Gloam Ring', sin, 2);
  const no3 = E.apply(gloam, ring, cur('exalt'), [sin], rnd);
  assert.equal(no3.key, 'craft.err.noPrefix', 'Gloam Ring não aceita o 3º prefixo');
  assert.equal(no3.params.n, 2);
  let g4 = gloam;
  for (let i = 0; i < 4; i++) { const x = E.apply(g4, ring, cur('exalt'), [dex], rnd); assert.ok(x.ok, 'Gloam sufixo ' + i); g4 = x.item; }
  assert.equal(g4.mods.filter((m) => m.row.gen === 2).length, 4, 'Gloam Ring aceita 4 sufixos');
  assert.equal(E.apply(g4, ring, cur('exalt'), [], rnd).key, 'craft.err.full');
  let pen = on(ring, 'Penumbra Ring');
  for (let i = 0; i < 6; i++) { const x = E.apply(pen, ring, cur('exalt'), [], rnd); assert.ok(x.ok, 'Penumbra exalt ' + i); pen = x.item; }
  assert.deepEqual([1, 2].map((s) => pen.mods.filter((m) => m.row.gen === s).length), [5, 1], 'Penumbra fica 5+1');
  for (let i = 0; i < 20; i++) { const c = E.apply(pen, ring, cur('chaos'), [], rnd); assert.ok(c.ok && c.item.mods.filter((m) => m.row.gen === 2).length <= 1 && c.item.mods.length === 6, 'Chaos respeita 5+1'); }
  assert.ok(E.apply(on(ring, 'Tenebrous Ring', 'normal'), ring, cur('transmute'), [], rnd).ok, 'Transmutation no Tenebrous');
  for (let i = 0; i < 20; i++) { const a = E.apply(on(ring, 'Tenebrous Ring', 'normal'), ring, cur('alchemy'), [], rnd); assert.ok(a.ok && a.item.mods.filter((m) => m.row.gen === 1).length <= 1, 'Alchemy no Tenebrous: no máximo 1 prefixo'); }
  const put = E.apply(on(ring, 'Penumbra Ring'), ring, E.boneMaterials(ring)[1], [E.OMENS.find((o) => o.id === 'om-putre')], rnd);
  assert.ok(put.ok && put.item.mods.length === 6 && put.item.mods.filter((m) => m.row.gen === 1).length === 5, 'Putrefaction enche 5+1');
  const prefEss = E.essenceMaterials(ring).find((m) => (m.tier === 'perfect' || m.tier === 'corrupted') && m.row.gen === 1 && m.row.lvl <= 82 && !gloam.mods.some((x) => x.row.fam === m.row.fam));
  if (prefEss) {
    const pe = E.apply(gloam, ring, prefEss, [], rnd);
    assert.ok(pe.ok && pe.removed[0].row.gen === 1 && pe.item.mods.filter((m) => m.row.gen === 1).length === 2, 'essência Perfect troca um prefixo no Gloam');
  }
  console.log('ok (implícitos da base)');
}

{
  // Augments: the cap comes from the socketed text, and the Augment page fills the weapon list.
  const names = new Set(data.sockets.map((s) => s.name.en));
  for (const n of ["Thrud's Might", "Jiquani's Soul Core of Targeting", 'Passion of Aldur', 'Rune of Vitality']) assert.ok(names.has(n), n + ' no arco');
  assert.ok(data.sockets.every((s) => s.en && s.pt && s.fam), 'augment com efeito nos dois idiomas');
  const serle = data.sockets.find((s) => s.fam === E.SERLE_FAM);
  const it = { ...fresh(), rarity: 'rare', socketed: [serle] };
  assert.equal(E.sideBonus(it, 2), 1);
  assert.equal(E.sideBonus(it, 1), 0);
  const fake = { name: { en: 'x', pt: 'x' }, fam: 'x', en: '-1 Prefix Modifier allowed, +2 Suffix Modifiers allowed', pt: '' };
  assert.deepEqual([E.sideMax({ ...it, socketed: [fake] }, 1), E.sideMax({ ...it, socketed: [fake] }, 2)], [2, 5], 'efeito lido do texto, sem família fixa');
  console.log('ok (augments)');
}

{
  // Gloves: own class with one socket and the glove-only runes (Kolr's Hunt).
  const gloves = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/craft/Gloves_dex.json'), 'utf8'));
  assert.ok(gloves.bases.length > 10 && gloves.mods.length > 50, 'luvas com bases e modificadores');
  assert.equal(E.defaultSockets(gloves), 1);
  const kolr = E.socketMaterials(gloves).find((m) => m.name === "Kolr's Hunt");
  assert.ok(kolr && kolr.socket.pt, "Kolr's Hunt nas luvas, nos dois idiomas");
  const item = { ...fresh(), base: gloves.bases[0], sockets: 1, socketed: [] };
  const r = E.apply(item, gloves, kolr, [], rnd);
  assert.ok(r.ok && r.item.socketed.length === 1, "encaixa Kolr's Hunt");
  assert.ok(!E.apply(r.item, gloves, kolr, [], rnd).ok, 'luva cheia recusa a segunda runa');
  console.log('ok (luvas)');
}

{
  // Picking a modifier from the pool: rarity rises only as needed and the caps still hold.
  const p1 = data.mods.filter((r) => r.gen === 1 && r.w > 0 && r.lvl <= 82);
  const s1 = data.mods.filter((r) => r.gen === 2 && r.w > 0 && r.lvl <= 82);
  const distinct = (rows) => rows.filter((r, i) => rows.findIndex((x) => x.fam === r.fam) === i);
  const [pa, pb, pc, pd] = distinct(p1);
  let it = fresh();
  let r = E.addManual(it, pa, rnd);
  assert.ok(r.ok && r.item.rarity === 'magic' && r.item.mods.length === 1, 'normal + 1 mod = mágico');
  assert.equal(it.mods.length, 0, 'item original não muda');
  r = E.addManual(r.item, s1[0], rnd);
  assert.ok(r.ok && r.item.rarity === 'magic', 'mágico com 1+1 continua mágico');
  r = E.addManual(r.item, pb, rnd);
  assert.ok(r.ok && r.item.rarity === 'rare', 'segundo prefixo vira raro');
  assert.ok(!E.addManual(r.item, pb, rnd).ok, 'mesma família recusada');
  r = E.addManual(r.item, pc, rnd);
  assert.ok(r.ok, 'terceiro prefixo');
  const full = E.addManual(r.item, pd, rnd);
  assert.ok(!full.ok && full.key === 'craft.err.noPrefix', 'quarto prefixo recusado');
  const high = data.mods.find((x) => x.lvl > 20 && x.w > 0);
  assert.ok(!E.addManual({ ...fresh(), ilvl: 10 }, high, rnd).ok, 'nível do item baixo');
  assert.ok(!E.addManual({ ...fresh(), corrupted: true }, pa, rnd).ok, 'corrompido recusa');
  console.log('ok (escolher da lista)');
}

{
  // 1.0: Fracturing Orb needs 4 fracturable modifiers; desecrated ones never count and are never fractured.
  const pick = (fam) => data.mods.find((x) => x.fam === fam);
  const fams = [...new Set(data.mods.filter((x) => x.w > 0).map((x) => x.fam))];
  const mkb = (r, src = 'explicit') => ({ uid: Math.random(), row: r, vals: [], src, fractured: false });
  const rare = (mods) => ({ ...fresh(), rarity: 'rare', mods });
  const three = fams.slice(0, 3).map((x) => mkb(pick(x)));
  const desec = mkb(pick(fams[3]), 'desecrated');
  assert.equal(E.apply(rare([...three, desec]), data, cur('fracture'), [], rnd).key, 'craft.err.fractureNeed4', '3 normais + 1 desecrated não fratura');
  const four = [...fams.slice(0, 4).map((x) => mkb(pick(x))), mkb(pick(fams[4]), 'desecrated')];
  for (let i = 0; i < 30; i++) {
    const fr = E.apply(rare(four), data, cur('fracture'), [], rnd);
    assert.ok(fr.ok, '4 normais fratura');
    assert.notEqual(fr.item.mods.find((m) => m.fractured).src, 'desecrated', 'desecrated nunca fratura');
  }
}
{
  // 1.0: a flux converts one random eligible modifier, so either resistance can be the one that changes.
  const ring = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/craft/Rings.json'), 'utf8'));
  const rw = (fam) => ring.mods.filter((m) => m.fam === fam && m.gen === 2).sort((a, b) => b.lvl - a.lvl)[0];
  const mk = (r, v) => ({ uid: Math.random(), row: r, vals: [v], src: 'explicit', fractured: false });
  const fire = E.FLUXES.find((x) => x.id === 'flux:fire');
  const left = new Set();
  for (let i = 0; i < 40; i++) {
    const it1 = { slug: 'Rings', base: ring.bases[0], ilvl: 82, rarity: 'rare', mods: [mk(rw('ColdResistance'), 40), mk(rw('LightningResistance'), 38)], sockets: 0, socketed: [] };
    const fx = E.apply(it1, ring, fire, [], rnd);
    assert.ok(fx.ok && fx.removed.length === 1 && fx.added.length === 1, 'flux muda um modificador só');
    left.add(fx.item.mods.find((m) => m.row.fam !== 'FireResistance').row.fam);
  }
  assert.equal(left.size, 2, 'flux sorteia qual resistência muda');
  console.log('ok (regras da 1.0: fratura e flux)');
}

{
  // Every class in the index has bases, both affix sides and a category.
  const load = (slug) => JSON.parse(fs.readFileSync(path.join(root, `renderer/public/data/craft/${slug}.json`), 'utf8'));
  const index = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/craft/index.json'), 'utf8'));
  for (const c of index.classes) {
    const cd = load(c.slug);
    assert.ok(cd.bases.length > 0, 'sem bases: ' + c.slug);
    assert.ok(cd.mods.some((m) => m.gen === 1) && cd.mods.some((m) => m.gen === 2), 'sem prefixo/sufixo: ' + c.slug);
    assert.ok(E.CATEGORIES.includes(E.categoryOf(c)), 'sem categoria: ' + c.slug);
  }

  // Jewels: 2 prefixes + 2 suffixes, no sockets, Preserved Cranium only.
  const ruby = load('Ruby');
  assert.equal(E.rareCap(ruby), 2);
  assert.equal(E.maxSockets(ruby), 0);
  assert.deepEqual(E.boneMaterials(ruby).map((m) => m.name), ['Preserved Cranium']);
  const jw = E.apply({ slug: 'Ruby', base: ruby.bases[0], ilvl: 82, rarity: 'normal', mods: [], sockets: 0, socketed: [], cap: E.rareCap(ruby) }, ruby, cur('alchemy'), [], rnd).item;
  assert.equal(jw.mods.length, 4, 'Alchemy enche a joia');
  assert.equal(E.apply(jw, ruby, cur('exalt'), [], rnd).key, 'craft.err.full');
  assert.ok([1, 2].every((s) => jw.mods.filter((m) => m.row.gen === s).length === 2), 'joia 2+2');

  // Bones, sockets and categories per class.
  const cls = Object.fromEntries(index.classes.map((c) => [c.slug, c]));
  const bone = (slug) => E.boneMaterials(load(slug)).find((m) => m.tier === 'normal').name;
  assert.equal(bone('Sceptres'), 'Preserved Jawbone', 'cetro profana mods normais da base');
  assert.equal(bone('Quivers'), 'Preserved Jawbone');
  assert.equal(bone('Helmets_str'), 'Preserved Rib');
  assert.equal(bone('Wands'), 'Preserved Jawbone');
  assert.equal(E.defaultSockets(cls.Two_Hand_Swords), 2);
  assert.equal(E.defaultSockets(cls.Daggers), 1);
  assert.equal(E.maxSockets(cls.Boots_dex), 2);
  assert.equal(E.maxSockets(cls.Quivers), 0);
  assert.equal(E.categoryOf(cls.Crossbows), 'weapon2');
  assert.equal(E.categoryOf(cls.Spears), 'weapon1');
  assert.equal(E.categoryOf(cls.Bucklers), 'offhand');
  console.log(`ok (${index.classes.length} classes: joias, ossos, soquetes e categorias)`);
}

// A family with several lines (staff gem levels) shows every line and ranks tiers per line.
{
  const staff = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/craft/Staves.json'), 'utf8'));
  const item = { slug: staff.slug, base: staff.bases[staff.bases.length - 1], ilvl: 82, rarity: 'normal', mods: [], sockets: 2, socketed: [] };
  const grp = E.poolGroups(item, staff).groups.find((x) => x.lines.some((l) => /Level of all Spell Skills/.test(l.row.en)));
  assert.ok(grp, 'grupo de nível de magia no cajado');
  assert.ok(grp.lines.length >= 2 && grp.lines.some((l) => /Fire Spell/.test(l.row.en)), 'todas as linhas da família aparecem');
  const tm = E.tierMap(staff);
  const top = grp.lines.find((l) => /all Spell Skills/.test(l.row.en)).row;
  assert.equal(E.tierOf(tm, top), 1, 'T1 é o maior nível da própria linha');
  const chance = grp.lines.reduce((s, l) => s + l.chance, 0);
  assert.ok(Math.abs(chance - grp.chance) < 1e-9, 'chance da família = soma das linhas');
  console.log(`ok (cajado: ${grp.lines.length} linhas no grupo de nível de magia)`);
}

// 1.0 omens: Alchemy and Coronation sides, Greater Annulment, Crystallisation, Sanctification.
{
  const omen = (id) => E.OMENS.find((o) => o.id === id);
  const alch = E.apply(fresh(), data, cur('alchemy'), [omen('om-sin-alch')], rnd);
  assert.ok(alch.ok && alch.item.mods.filter((m) => m.row.gen === 1).length === 3, 'Sinistral Alchemy: 3 prefixos');
  const magic = E.apply(fresh(), data, cur('transmute'), [], rnd).item;
  for (let i = 0; i < 20; i++) {
    const rg = E.apply(magic, data, cur('regal'), [omen('om-dex-coro')], rnd);
    if (rg.ok) assert.equal(rg.added[0].row.gen, 2, 'Dextral Coronation: só sufixo');
  }
  let full = alch.item;
  for (let i = 0; i < 2; i++) full = E.apply(full, data, cur('exalt'), [], rnd).item;
  const ga = E.apply(full, data, cur('annul'), [omen('om-gr-ann')], rnd);
  assert.ok(ga.ok && ga.removed.length === 2, 'Greater Annulment tira dois');
  const perfect = E.essenceMaterials(data).find((m) => m.tier === 'perfect' && m.row.gen === 1);
  if (perfect) {
    const ok = full.mods.some((m) => m.row.fam === perfect.row.fam) ? null : E.apply(full, data, perfect, [omen('om-dex-crys')], rnd);
    if (ok) assert.ok(!ok.ok || ok.removed[0].row.gen === 2, 'Dextral Crystallisation tira sufixo');
  }
  const normalEss = E.essenceMaterials(data).find((m) => m.tier === 'normal');
  assert.equal(E.apply(magic, data, normalEss, [omen('om-sin-crys')], rnd).key, 'craft.err.omen', 'Crystallisation não serve em essência comum');
  const sa = E.apply(full, data, cur('divine'), [omen('om-sanct')], rnd);
  assert.ok(sa.ok && sa.item.sanctified, 'Sanctification');
  assert.equal(E.apply(sa.item, data, cur('exalt'), [], rnd).key, 'craft.err.sanctified');
  console.log('ok (presságios da 1.0)');
}

// 1.0 weights PoE2DB still lacks come from Craft of Exile (staff: all spell levels 200/150/100/50).
{
  const staff = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/craft/Staves.json'), 'utf8'));
  const lv = staff.mods.filter((r) => /^\+\d to Level of all Spell Skills$/.test(r.en)).sort((a, b) => a.lvl - b.lvl).map((r) => r.w);
  assert.deepEqual(lv, [200, 150, 100, 50], 'pesos do nível de magia no cajado');
  assert.ok(!staff.mods.some((r) => r.unk), 'cajado sem peso desconhecido');
  console.log('ok (pesos da 1.0 no cajado)');
}

// Starting item: a modifier put on already fractured or desecrated.
{
  const row = data.mods.find((x) => x.gen === 1 && x.w > 0 && x.lvl <= 82);
  const f = E.addManual(fresh(), row, rnd, 'fractured');
  assert.ok(f.ok && f.item.mods[0].fractured && f.item.mods[0].src === 'explicit');
  const row2 = data.mods.find((x) => x.gen === 2 && x.w > 0 && x.lvl <= 82);
  assert.equal(E.addManual(f.item, row2, rnd, 'fractured').ok, false, 'only one fractured');
  const d = E.addManual(f.item, row2, rnd, 'desecrated');
  assert.ok(d.ok && d.item.mods[1].src === 'desecrated' && !d.item.mods[1].fractured);
  console.log('ok (fraturado e profanado na mão)');
}

// 1.0: Abyss-only modifiers come desecrated and can't be fractured.
{
  const abyss = data.desecrated.find((x) => x.lord && x.lvl <= 82);
  assert.equal(E.addManual(fresh(), abyss, rnd, 'fractured').ok, false);
  const d = E.addManual(fresh(), abyss, rnd, 'desecrated');
  assert.ok(d.ok && d.item.mods[0].src === 'desecrated');
  const groups = E.desecratedGroups(fresh(), data);
  assert.ok(groups.length && groups.every((g) => g.chance > 0 && g.chance < 1));
  console.log('ok (profanados do abismo)');
}

// Classes without Abyss-only mods still desecrate (the reveal draws the base's normal mods), and a desecrated mod never counts for Fracturing.
{
  const sc = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/craft/Sceptres.json'), 'utf8'));
  const bones = E.boneMaterials(sc);
  assert.ok(bones.length, 'sceptre has bones');
  let it = E.apply({ slug: sc.slug, base: sc.bases.at(-1), ilvl: 82, rarity: 'normal', mods: [], sockets: 1, socketed: [] }, sc, cur('alchemy'), [], rnd).item;
  while (it.mods.length > 3) it = E.apply(it, sc, cur('annul'), [], rnd).item;
  const d = E.apply(it, sc, bones.find((b) => b.tier === 'greater'), [], rnd);
  assert.ok(d.ok);
  const opts = E.revealOptions(d.item, sc, rnd);
  assert.ok(opts.length === 3 && opts.every((r) => sc.mods.includes(r)));
  assert.equal(E.apply(d.item, sc, cur('fracture'), [], rnd).ok, false, '3 normal + 1 desecrated cannot fracture');
  console.log('ok (osso no cetro e fratura sem contar profanado)');
}

// Only one desecrated modifier, also when added by hand.
{
  const gl = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/craft/Gloves_int.json'), 'utf8'));
  const base = { slug: gl.slug, base: gl.bases.at(-1), ilvl: 82, rarity: 'rare', mods: [], sockets: 1, socketed: [], cap: E.rareCap(gl) };
  const pre = gl.mods.filter((r) => r.gen === 1 && r.lvl <= 82);
  const a = E.addManual(base, pre[0], rnd, 'desecrated');
  assert.ok(a.ok);
  const other = pre.find((r) => r.fam !== pre[0].fam);
  assert.equal(E.addManual(a.item, other, rnd, 'desecrated').key, 'craft.err.hasDesecrated');
  assert.ok(E.addManual(a.item, other, rnd, 'normal').ok);
  console.log('ok (um profanado só, também na mão)');
}
