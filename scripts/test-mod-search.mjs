// Usage: npm run test:mod-search
// One saved search (Tablets/Relics/Bases) → stash regex: avoided mods, "at least N", cut order past 250 characters,
// saved searches from before avoid/needN, removing picks that no longer fit the chosen types, import checks.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// The app imports TypeScript files without extension.
registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const { buildModSearch, modTokens, statLines } = await import('../renderer/src/web/stash-search/mod-regex.ts');
const { selectionSearch, possibleLines } = await import('../renderer/src/web/stash-search/mod-search.ts');
const { emptySelection, pruneSelection, selectionFromSaved } = await import('../renderer/src/web/stash-search/mod-selection.ts');
const { cleanSel } = await import('../renderer/src/web/stash-search/saved-sel.ts');
const { SEARCH_LIMIT } = await import('../renderer/src/web/stash-search/regex.ts');

const root = path.resolve(import.meta.dirname, '..');
const load = (id) => JSON.parse(fs.readFileSync(path.join(root, 'renderer', 'public', 'data', 'regex', `${id}.json`), 'utf8'));
const tablet = load('tablet');
const lines = statLines(tablet);
let errors = 0;
let checked = 0;
const test = (name, fn) => {
  checked++;
  try {
    fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${String(err.message).split('\n').slice(0, 12).join('\n  ')}`);
  }
};

// Game search: quoted terms joined by AND; "!" negates the whole term.
const stashMatches = (search, item) =>
  [...search.matchAll(/"([^"]*)"/g)].every(([, t]) => (t.startsWith('!') ? !new RegExp(t.slice(1), 'im').test(item) : new RegExp(t, 'im').test(item)));
const terms = (text) => [...text.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
const sel = (p) => ({ ...emptySelection('rings'), ...p });
const search = (s, lang = 'en', data = tablet) => selectionSearch({ kind: 'tablet', sel: s, data, tokens: modTokens(data, lang), lang });
const keyOfPt = (pt) => {
  const l = lines.find((x) => x.pt === pt);
  assert.ok(l, `sem a linha "${pt}" no tablet.json`);
  return l.key;
};
const XP = keyOfPt('Ganho de experiência no mapa aumentado em #%');
const EFF = keyOfPt('Monstros têm a efetividade aumentada em #%');
const STONES = keyOfPt('Quantidade de Pedras-guia encontradas no mapa aumentada em #%');
const BOXES = keyOfPt('Mapa tem uma chance de conter caixas-forte aumentada em #%');

test('seleção nova começa em "todos", sem indesejados e com 2 para "pelo menos"', () => {
  const s = emptySelection();
  assert.equal(s.mode, 'all');
  assert.deepEqual(s.avoid, []);
  assert.equal(s.needN, 2);
});

test('cada mod indesejado vira um termo "!" próprio', () => {
  const tokens = modTokens(tablet, 'en');
  const r = buildModSearch({ required: [], picked: [{ key: XP, gen: 1, min: 0 }], mode: 'all', avoid: [EFF, STONES] }, tokens);
  const t = terms(r.text);
  assert.equal(t.length, 3, r.text);
  assert.equal(t[1], '!' + tokens.term(EFF));
  assert.equal(t[2], '!' + tokens.term(STONES));
  assert.deepEqual(r.cut, []);
});

test('"pelo menos N" faz o mesmo regex que "qualquer um"', () => {
  const tokens = modTokens(tablet, 'en');
  const picked = [XP, EFF, STONES].map((key) => ({ key, gen: 1, min: 0 }));
  const any = buildModSearch({ required: ['x'], picked, mode: 'any' }, tokens);
  const atleast = buildModSearch({ required: ['x'], picked, mode: 'atleast' }, tokens);
  assert.equal(atleast.text, any.text);
  assert.equal(terms(any.text).length, 2);
});

test('passou de 250: obrigatórios ficam, depois os desejados na ordem, depois os indesejados; cut lista o que saiu', () => {
  const tokens = modTokens(tablet, 'en');
  const all = lines.filter((l) => tokens.term(l.key));
  const picked = all.slice(0, 40).map((l) => ({ key: l.key, gen: l.gen, min: 0 }));
  const avoid = all.slice(40, 60).map((l) => l.key);
  const r = buildModSearch({ required: ['abc'], picked, mode: 'all', avoid }, tokens);
  assert.ok(r.text.length <= SEARCH_LIMIT, String(r.text.length));
  assert.equal(r.over, false);
  assert.equal(terms(r.text)[0], 'abc');
  // Every avoided mod is cut once the wanted ones fill the search.
  for (const k of avoid) assert.ok(r.cut.includes(k), k);
  // The first wanted mod always stays.
  assert.ok(!r.cut.includes(picked[0].key));
  const keptWanted = picked.filter((p) => !r.cut.includes(p.key)).map((p) => tokens.term(p.key));
  assert.deepEqual(terms(r.text).slice(1), keptWanted);
  // With room for some: wanted first, then avoided.
  const few = buildModSearch({ required: [], picked: picked.slice(0, 3), mode: 'all', avoid }, tokens);
  assert.ok(few.text.includes('"!'), few.text);
  assert.ok(few.cut.every((k) => avoid.includes(k)), few.cut.join(', '));
});

test('over só quando nem os obrigatórios cabem', () => {
  const tokens = modTokens(tablet, 'en');
  const r = buildModSearch({ required: ['x'.repeat(SEARCH_LIMIT)], picked: [{ key: XP, gen: 1, min: 0 }], mode: 'all', avoid: [EFF] }, tokens);
  assert.equal(r.over, true);
  assert.deepEqual(r.cut.sort(), [XP, EFF].sort());
});

test('mod sem token vai para cut', () => {
  const r = buildModSearch({ required: [], picked: [{ key: 'nada', gen: 1, min: 0 }], mode: 'all', avoid: ['outra'] }, modTokens(tablet, 'en'));
  assert.equal(r.text, '');
  assert.deepEqual(r.cut, ['nada', 'outra']);
});

test('busca salva antiga (sem avoid/needN) abre com os padrões e mantém o modo dela', () => {
  const old = { cls: 'rings', bases: [], attr: '', rarity: ['rare'], mods: { [XP]: 10 }, mode: 'any', minUses: 0, minItemLevel: 0 };
  const s = selectionFromSaved(old);
  assert.equal(s.mode, 'any');
  assert.deepEqual(s.avoid, []);
  assert.equal(s.needN, 2);
  assert.equal(s.allMods, false);
  assert.ok(search(s).text);
  const cleaned = cleanSel(old, 'tablet');
  assert.deepEqual(cleaned.avoid, []);
  assert.equal(cleaned.needN, 2);
  assert.equal(cleaned.mode, 'any');
});

test('importação: avoid, needN e modo conferidos', () => {
  const c = cleanSel({ cls: 'tablet', mods: { [XP]: 5 }, mode: 'atleast', needN: 3.7, avoid: [EFF, EFF, XP, 7, 'constructor'] }, 'tablet');
  assert.equal(c.mode, 'atleast');
  assert.equal(c.needN, 3);
  assert.deepEqual(c.avoid, [EFF, 'constructor']);
  assert.equal(cleanSel({ mode: 'hack', needN: -2 }, 'tablet').mode, 'any');
  assert.equal(cleanSel({ needN: -2 }, 'tablet').needN, 2);
  assert.equal(cleanSel({ needN: 999 }, 'tablet').needN, 20);
  assert.deepEqual(cleanSel({ avoid: 'x' }, 'tablet').avoid, []);
});

test('ao trocar o tipo, escolhas que não rolam nele são removidas (desejadas e indesejadas)', () => {
  const abyssOnly = lines.find((l) => l.subs.length === 1 && l.subs[0] === 'abyss');
  const s = sel({ bases: ['Breach Tablet'], mods: { [XP]: 0, [abyssOnly.key]: 3 }, avoid: [abyssOnly.key + 'x', EFF] });
  const keys = possibleLines(tablet, s).map((l) => l.key);
  const p = pruneSelection(s, keys);
  assert.deepEqual(Object.keys(p.mods), [XP]);
  assert.deepEqual(p.avoid, [EFF]);
  assert.equal(pruneSelection(p, keys), p, 'sem mudança devolve o mesmo objeto');
});

// Real tablet copied from the game (docs/EXEMPLOS_ITENS.md), as the stash search sees it: no headers, no ranges.
const examples = path.join(root, 'docs', 'EXEMPLOS_ITENS.md');
const block = (heading) => {
  const md = fs.readFileSync(examples, 'utf8').replace(/\r\n/g, '\n');
  const at = md.indexOf(heading);
  if (at < 0) return null;
  const body = md.slice(at).split('```')[1] ?? '';
  return body
    .split('\n')
    .filter((l) => l && !/^-+$/.test(l) && !/^\{.*\}$/.test(l))
    .map((l) => l.replace(/\((\d+(\.\d+)?)-(\d+(\.\d+)?)\)/g, ''))
    .join('\n');
};
if (fs.existsSync(examples)) {
  const irradiated = block('### Tábua Irradiada');
  test('tábua irradiada real: os 4 mods estão no tablet.json e a busca salva acha ela', () => {
    assert.ok(irradiated, 'exemplo não encontrado');
    const other = lines.filter((l) => (!l.subs.length || l.subs.includes('irradiated')) && ![XP, EFF, STONES, BOXES].includes(l.key)).map((l) => l.key);
    const s = sel({ bases: ['Irradiated Tablet'], rarity: ['rare'], mods: { [XP]: 12, [STONES]: 0 }, avoid: [other[0]] });
    const r = search(s, 'pt');
    assert.ok(r.text && !r.over, r.text);
    assert.ok(stashMatches(r.text, irradiated), r.text);
    // Same search with one of its mods avoided, or "at least" with a mod it does not have, hides it.
    assert.equal(stashMatches(search({ ...s, avoid: [EFF] }, 'pt').text, irradiated), false);
    assert.equal(stashMatches(search({ ...s, mods: { [XP]: 16 } }, 'pt').text, irradiated), false);
    assert.ok(stashMatches(search({ ...s, mode: 'atleast', needN: 2, mods: { [XP]: 0, [BOXES]: 0, [other[1]]: 0 } }, 'pt').text, irradiated));
  });
  const delirium = block('### Delirium Tablet');
  test('delirium tablet real (inglês): busca pelo tipo acha ela e não a irradiada', () => {
    assert.ok(delirium, 'exemplo não encontrado');
    const r = search(sel({ bases: ['Delirium Tablet'], rarity: ['normal'] }));
    assert.ok(stashMatches(r.text, delirium), r.text);
    assert.equal(stashMatches(search(sel({ bases: ['Irradiated Tablet'] })).text, delirium), false);
  });
} else {
  console.log('(pulado: docs/EXEMPLOS_ITENS.md não existe nesta pasta)');
}

if (errors) {
  console.log(`\n${errors} de ${checked} testes falharam.`);
  process.exit(1);
}
console.log(`mod search: ${checked} testes OK`);
