// Usage: npm run test:follow-art
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { itemArt } from '../renderer/src/web/builds/follow/follow-art-lookup.ts';
import { changedSlots, fallbackIcon, labelOf, slotKind } from '../renderer/src/web/builds/follow/follow-doll-layout.ts';

const require = createRequire(import.meta.url);
const ninja = require('../main/src/follow/import-ninja.cjs');
const store = require('../main/src/follow/follow-store.cjs');

const root = path.resolve(import.meta.dirname, '..');
const pub = path.join(root, 'renderer', 'public');
const data = (f) => JSON.parse(fs.readFileSync(path.join(pub, 'data', f), 'utf8'));
let errors = 0;
let checked = 0;
const ok = (cond, msg) => {
  checked++;
  if (!cond && ++errors <= 30) console.log('ERRO: ' + msg);
};

// --- lookup rules ---
const maps = {
  uniques: { "runeseeker's call": 'u/wand.webp', pragmatism: 'u/body.webp' },
  bases: { 'runic fork': 'b/wand.webp', 'thawing charm': 'b/charm.webp', 'ultimate life flask': 'b/flask.webp', 'maji platemail': 'b/body.webp' },
};
const art = (name, base, rarity, icon) => itemArt({ name, base, rarity, icon }, maps);
ok(art("Runeseeker's Call", 'Runemastered Runic Fork', 'unique') === 'u/wand.webp', 'único usa a arte própria, não a da base');
ok(art('Pragmatism', 'Maji Platemail', 'UNIQUE') === 'u/body.webp', 'raridade em maiúsculas');
ok(art('Sol Branch', 'Runic Fork', 'rare') === 'b/wand.webp', 'raro usa a base');
ok(art('Pragmatism', 'Maji Platemail', 'rare') === 'b/body.webp', 'raro com nome de único não pega a arte do único');
ok(art('Floral Thawing Charm of the Constant', 'Floral Thawing Charm of the Constant', 'magic') === 'b/charm.webp', 'amuleto mágico sem os afixos');
ok(art('x', 'Concentrated Ultimate Life Flask of the Abundant', 'magic') === 'b/flask.webp', 'frasco mágico sem os afixos');
ok(art('Unknown', 'Unknown Thing', 'rare') === '', 'base desconhecida fica sem arte');
ok(art('Pragmatism', 'Maji Platemail', 'unique', 'https://web.poecdn.com/x.png') === 'https://web.poecdn.com/x.png', 'arte da fonte vem primeiro');

// --- data files: cases seen in a real poe.ninja import ---
const bases = { ...data('equipment-icons.json').names, ...data('base-icons.json').names };
const realMaps = { uniques: data('unique-icons.json').names, bases };
const real = [
  ["Runeseeker's Call", 'Runemastered Runic Fork', 'unique', 'icons/uniques/'],
  ['Pragmatism', 'Maji Platemail', 'unique', 'icons/uniques/'],
  ['Headhunter', 'Heavy Belt', 'unique', 'icons/uniques/'],
  ["Beira's Anguish", 'Dousing Charm', 'unique', 'icons/uniques/'],
  ['Storm Cowl', 'Ancestral Tiara', 'rare', 'icons/bases/'],
  ['Floral Thawing Charm of the Constant', 'Floral Thawing Charm of the Constant', 'magic', 'icons/bases/'],
  ['Concentrated Ultimate Life Flask of the Abundant', 'Concentrated Ultimate Life Flask of the Abundant', 'magic', 'icons/bases/'],
  ['Potent Ultimate Mana Flask of the Distiller', 'Potent Ultimate Mana Flask of the Distiller', 'magic', 'icons/bases/'],
  ['Kraken Coil', 'Amethyst Ring', 'rare', 'icons/bases/'],
];
for (const [name, base, rarity, dir] of real) {
  const img = itemArt({ name, base, rarity }, realMaps);
  ok(img.startsWith(dir) && fs.existsSync(path.join(pub, img)), `arte de ${name}: "${img}"`);
}
for (const [k, img] of Object.entries(realMaps.uniques)) ok(fs.existsSync(path.join(pub, img)), `imagem do único ${k} existe`);

// Every gem the catalog knows has art (except the two poe2db has no page for).
const gemIcons = data('gem-icons.json').names;
const NO_ART = new Set(["morrigan's insight", "oisin's oath"]);
const tier = / (I|II|III|IV|V)$/;
for (const name of Object.keys(data('gem-catalog.json').gems)) {
  const k = name.toLowerCase();
  if (/[{}]/.test(name) || NO_ART.has(k)) continue;
  const img = gemIcons[k] ?? gemIcons[k.replace(tier, '').trim()];
  ok(img && fs.existsSync(path.join(pub, img)), `gema sem arte: ${name}`);
}
for (const g of ["Cadigan's Masterwork", 'Blazing Vortex', 'Projected Mirage', 'Durability II', 'Projectile Acceleration', 'Heavy Projectiles II']) {
  ok(Boolean(gemIcons[g.toLowerCase()]), `gema nova com arte: ${g}`);
}

// --- equipment doll: slot names, fallback icons, items changed since the stage before ---
ok(slotKind('ring2') === 'ring1' && slotKind('ring') === 'ring1' && slotKind('flask1') === 'flask' && slotKind('helmet') === 'helmet', 'tipo do slot');
ok(labelOf('ring3') === 'follow.slot.ring' && labelOf('charm2') === 'follow.slot.charm' && labelOf('body') === 'follow.slot.body', 'rótulo do slot');
const gear = (slot, name, base = '', mods = []) => ({ slot, name, base, rarity: 'rare', mods, implicitCount: 0 });
ok(fallbackIcon(gear('weapon', '', 'Expert Crossbow'), 'weapon') === 'crossbow', 'Crossbow não vira Bow');
ok(fallbackIcon(gear('weapon', '', 'Long Bow'), 'weapon') === 'bow', 'Bow');
ok(fallbackIcon(gear('weapon', '', 'Expert Quarterstaff'), 'weapon') === 'qstaff', 'Quarterstaff não vira Staff');
ok(fallbackIcon(gear('weapon', '', 'Ashen Staff'), 'weapon') === 'staff', 'Staff');
ok(fallbackIcon(gear('offhand', 'Dusk Vigil', 'Ornate Quiver'), 'offhand') === 'quiver', 'aljava na segunda mão');
ok(fallbackIcon(gear('helmet', '', 'Crossbow Helm'), 'helmet') === 'helmet', 'fora das armas não olha a base');
ok(fallbackIcon(gear('weapon', '', 'Unknown'), 'weapon') === 'swords' && fallbackIcon(gear('x', ''), 'x') === 'bag', 'ícone padrão');
const stageOf = (items) => ({ items });
const cur = stageOf([gear('helmet', 'A'), gear('ring1', '', '', ['+10 Life']), gear('boots', 'B')]);
ok(changedSlots(null, cur).size === 0, 'sem etapa anterior nada é novo');
ok(changedSlots(stageOf([]), cur).size === 0, 'etapa anterior sem itens: nada é novo');
const diff = changedSlots(stageOf([gear('helmet', 'A'), gear('ring1', '', '', ['+5 Life'])]), cur);
ok(!diff.has('helmet'), 'mesmo nome não é troca');
ok(diff.has('ring1'), 'item sem nome comparado pelos mods');
ok(diff.has('boots'), 'slot novo conta como trocado');
ok(!changedSlots(stageOf([gear('ring1', '', '', ['+10 Life'])]), stageOf([gear('ring1', '', '', ['+10 Life'])])).size, 'sem nome e mesmos mods não é troca');

// --- poe.ninja: the character's own art (raw capture is local only, skipped when absent) ---
const rawFile = path.join(root, 'scripts', 'fixtures', 'follow', 'raw', 'ninja-character.json');
if (!fs.existsSync(rawFile)) {
  console.log(errors ? `${errors} erro(s) em ${checked} checagens` : `ok (${checked} checagens; captura do poe.ninja ausente, parte pulada)`);
  process.exit(errors ? 1 : 0);
}
const raw = JSON.parse(fs.readFileSync(rawFile, 'utf8'));
const build = ninja.buildFromNinjaModel(raw.model, { id: 'n' });
const stage = build.stages[0];
const poecdn = (u) => typeof u === 'string' && u.startsWith('https://web.poecdn.com/');
ok(stage.items.length > 0 && stage.items.every((i) => poecdn(i.icon)), 'poe.ninja: todo item com a arte do personagem');
ok(/Headhunter/.test(stage.items.find((i) => i.name === 'Headhunter')?.icon ?? ''), 'poe.ninja: arte do único certo');
ok(/DousingCharm/.test(stage.items.find((i) => i.slot === 'charm1')?.icon ?? ''), 'poe.ninja: item mágico casado pelo nome completo');
const gems = stage.groups.flatMap((g) => g.gems);
ok(gems.length > 0 && gems.every((g) => poecdn(g.icon)), 'poe.ninja: toda gema com arte');
ok(/LineageKhatal/.test(gems.find((g) => g.name === "Khatal's Rejuvenation")?.icon ?? ''), 'poe.ninja: suporte de linhagem com arte');

// A model without art, or with art from another host, keeps the build as it was.
const bad = structuredClone(raw.model);
for (const it of bad.charModel.items) it.itemData.icon = 'https://evil.example/x.png';
bad.charModel.skills = null;
const plain = ninja.buildFromNinjaModel(bad, { id: 'n' }).stages[0];
ok(plain.items.filter((i) => i.slot.startsWith('flask') || i.slot.startsWith('charm')).every((i) => poecdn(i.icon)), 'frascos ainda com arte');
ok(plain.items.filter((i) => !/^(flask|charm)/.test(i.slot)).every((i) => !('icon' in i)), 'arte de outro site é ignorada');
ok(plain.groups.flatMap((g) => g.gems).every((g) => !('icon' in g)), 'sem skills no modelo, gemas sem arte da fonte');

// --- saved file keeps only GGG art ---
const saved = store.cleanBuild(build);
ok(saved && saved.stages[0].items.every((i) => poecdn(i.icon)), 'arquivo salvo mantém a arte');
const tampered = structuredClone(build);
tampered.stages[0].items[0].icon = 'javascript:alert(1)';
tampered.stages[0].groups[0].gems[0].icon = 'https://web.poecdn.com.evil.com/x.png';
const clean = store.cleanBuild(tampered);
ok(clean && !('icon' in clean.stages[0].items[0]), 'arte de item fora da GGG é descartada ao carregar');
ok(clean && !('icon' in clean.stages[0].groups[0].gems[0]), 'arte de gema fora da GGG é descartada ao carregar');

console.log(errors ? `${errors} erro(s) em ${checked} checagens` : `ok (${checked} checagens)`);
process.exit(errors ? 1 : 0);
