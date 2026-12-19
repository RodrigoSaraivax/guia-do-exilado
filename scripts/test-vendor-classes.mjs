// Usage: node scripts/test-vendor-classes.mjs
// Each vendor class pattern must find its own "Item Class:" line and no other (1.0 shield split, Crossbows/Talismans).
import assert from 'node:assert/strict';
import path from 'node:path';
import { registerHooks } from 'node:module';

// The app imports TypeScript files without extension.
registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const { VENDOR_CLASSES, ANY_SHIELD, optPattern } = await import('../renderer/src/web/stash-search/vendor-regex.ts');
const { recoverVendorSel } = await import('../renderer/src/web/stash-search/vendor-regex-recover.ts');
const { CLASS_TO_CATEGORY, augCategoryOf, baseRuneSockets, canonicalClass } = await import('../renderer/src/web/price-check/filters/item-classes.ts');
const { modifiersPage } = await import('../renderer/src/parser/item-parser.ts');

const options = VENDOR_CLASSES.flatMap((g) => g.options);
const gameName = (opt) => (opt.id === 'shields' ? 'Shields' : opt.en);
const line = (cls) => `Item Class: ${cls}`;
const hits = (pattern, text) => new RegExp(pattern, 'i').test(text);

for (const opt of options) {
  const p = optPattern(opt, 'en');
  assert.ok(hits(p, line(gameName(opt))), `${opt.id}: "${p}" acha "${gameName(opt)}"`);
  for (const other of options) {
    if (other !== opt) assert.ok(!hits(p, line(gameName(other))), `${opt.id}: "${p}" não pode achar "${gameName(other)}"`);
  }
}
for (const cls of ['Shields', 'Tower Shields', 'Crest Shields', 'Targes']) assert.ok(hits(ANY_SHIELD.pattern, line(cls)), `Bases de itens acha ${cls}`);
assert.ok(!hits(ANY_SHIELD.pattern, line('Crossbows')) && !hits(ANY_SHIELD.pattern, line('Talismans')), 'Bases de itens: escudo não acha Bestas nem Talismãs');

// Searches saved before the change keep opening in "Personalizar".
assert.deepEqual(recoverVendorSel('"s: cr"')?.classes, ['crossbows'], 'busca antiga de Bestas');
assert.deepEqual(recoverVendorSel('"s: ta"')?.classes, ['talismans'], 'busca antiga de Talismãs');

for (const [cls, category] of [['Tower Shields', 'armour.towershield'], ['Crest Shields', 'armour.crestshield'], ['Targes', 'armour.targe']]) {
  assert.equal(CLASS_TO_CATEGORY[canonicalClass(cls)], category, `${cls}: categoria do trade`);
  assert.equal(augCategoryOf(cls), 'Shield', `${cls}: categoria de runa`);
  assert.equal(baseRuneSockets(cls), 1, `${cls}: soquetes normais`);
}
const shield = (itemClass, labels) => ({ itemClass, base: '', name: '', properties: labels.map((label) => ({ label })) });
assert.equal(modifiersPage(shield('Targes', ['Armour', 'Evasion Rating'])), 'Targes_str_dex');
assert.equal(modifiersPage(shield('Crest Shields', ['Armour', 'Energy Shield'])), 'Crest_Shields_str_int');
assert.equal(modifiersPage(shield('Tower Shields', ['Armour'])), 'Tower_Shields_str');
assert.equal(modifiersPage(shield('Shields', ['Armour'])), 'Shields_str');

console.log('ok (classes do Vendedor e escudos da 1.0)');
