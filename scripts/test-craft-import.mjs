// Usage: node scripts/test-craft-import.mjs
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// The app imports without the .ts extension.
registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const { parseItem } = await import('../renderer/src/parser/item-parser.ts');
const { importCandidates, importItem } = await import('../renderer/src/web/craft/craft-import.ts');

const root = path.resolve(import.meta.dirname, '..');
const dataDir = path.join(root, 'renderer/public/data/craft');
const index = JSON.parse(fs.readFileSync(path.join(dataDir, 'index.json'), 'utf8'));

function load(file) {
  const p = parseItem(fs.readFileSync(path.join(root, 'scripts/fixtures/items', file), 'utf8'));
  for (const slug of importCandidates(p, index.classes)) {
    const data = JSON.parse(fs.readFileSync(path.join(dataDir, slug + '.json'), 'utf8'));
    const r = importItem(p, data);
    if (r) return { p, r };
  }
  return null;
}

const dagger = load('obsidian-dagger-ambush-bleed.txt');
assert.ok(dagger, 'dagger imports');
assert.equal(dagger.r.item.base.name, 'Obsidian Dagger');
assert.equal(dagger.r.item.ilvl, 47);
assert.equal(dagger.r.item.rarity, 'rare');
assert.equal(dagger.r.item.mods.length + dagger.r.missed, 4);
assert.ok(dagger.r.item.mods.length >= 3, 'most dagger mods match: ' + dagger.r.missed + ' missed');
const phys = dagger.r.item.mods.find((m) => m.row.en.includes('increased Physical Damage'));
assert.deepEqual(phys?.vals, [130]);

const bow = load('obliterator-bow.txt');
assert.ok(bow, 'bow imports');
assert.ok(bow.r.item.mods.some((m) => m.fractured), 'fractured mod kept');
assert.ok(bow.r.item.mods.some((m) => m.src === 'desecrated'), 'desecrated mod kept');
console.log('ok (item copiado no simulador)', dagger.r.missed, bow.r.missed);

// A pasted item can't break the game's limits: one fractured, one desecrated, a rare's count per side.
{
  const p = parseItem(fs.readFileSync(path.join(root, 'scripts/fixtures/items', 'obliterator-bow.txt'), 'utf8'));
  const data = JSON.parse(fs.readFileSync(path.join(dataDir, 'Bows.json'), 'utf8'));
  const allFrac = importItem({ ...p, mods: p.mods.map((m) => ({ ...m, origin: 'fractured' })) }, data);
  assert.equal(allFrac.item.mods.filter((m) => m.fractured).length, 1);
  const allDes = importItem({ ...p, mods: p.mods.map((m) => ({ ...m, origin: 'desecrated' })) }, data);
  assert.equal(allDes.item.mods.filter((m) => m.src === 'desecrated').length, 1);
  const pre = p.mods.filter((m) => m.kind === 'prefix');
  const many = importItem({ ...p, mods: [...p.mods, ...pre, ...pre] }, data);
  assert.ok([1, 2].every((g) => many.item.mods.filter((m) => m.row.gen === g).length <= many.item.cap));
  const magic = importItem({ ...p, rarity: 'Magic', mods: pre.slice(0, 2) }, data);
  assert.equal(magic.item.rarity, pre.length >= 2 ? 'rare' : 'magic', 'two prefixes do not fit a magic item');
  console.log('ok (limites do jogo na importação)');
}
