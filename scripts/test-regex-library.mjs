// Usage: node --no-warnings scripts/test-regex-library.mjs
// Regex limits (250), empty/duplicate/odd input, Library entries, saved-search import/export and waystone searches.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, collector, installTsHarness, provide, signal } from './fixtures/test-harness.mjs';

const { ok, same, throwsNot, done } = collector('regex');

const tokens = { ConfigService: class ConfigService {}, I18n: class I18n {}, ModRegexStore: class ModRegexStore {} };
const clipboard = { texts: [], failNext: false };
const fakeBridge = {
  clipboard: {
    write: async (t) => {
      if (clipboard.failNext) throw new Error('clipboard busy');
      clipboard.texts.push(t);
    },
  },
};
const inState = ['stash-search/regex.state.ts'];
const stubs = {
  '../background/config.service': { ConfigService: tokens.ConfigService },
  '../background/bridge': { bridge: fakeBridge },
  '../i18n/i18n': { I18n: tokens.I18n },
  './mod-regex.store': { ModRegexStore: tokens.ModRegexStore },
};
installTsHarness({ virtual: stubs, only: Object.fromEntries(Object.keys(stubs).map((s) => [s, inState])) });

const web = '../renderer/src/web/';
const { SEARCH_LIMIT, savedIcon } = await import(web + 'stash-search/regex.ts');
const { REGEX_LIBRARY } = await import(web + 'stash-search/regex-library.ts');
const { VENDOR_CLASSES, VENDOR_GROUPS, buildVendorRegex, optPattern, atLeast, atMost, optionAllowed } = await import(web + 'stash-search/vendor-regex.ts');
const { recoverVendorSel } = await import(web + 'stash-search/vendor-regex-recover.ts');
const { cleanSel } = await import(web + 'stash-search/saved-sel.ts');
const { modTokens, buildModSearch } = await import(web + 'stash-search/mod-regex.ts');
const map = await import(web + 'map-check/map-regex.ts');
const { RegexState } = await import(web + 'stash-search/regex.state.ts');

same(SEARCH_LIMIT, 250, 'limite do jogo');
same(map.SEARCH_LIMIT, SEARCH_LIMIT, 'mapas usam o mesmo limite');

const allClasses = VENDOR_CLASSES.flatMap((g) => g.options.map((o) => o.id));
const allOptions = VENDOR_GROUPS.flatMap((g) => g.options.map((o) => `${g.id}:${o.id}`));
const sel = (o = {}) => ({ classes: new Set(o.classes ?? []), options: new Set(o.options ?? []), modMode: o.modMode ?? 'any', moveSpeed: o.moveSpeed ?? 0, minItemLevel: o.minItemLevel ?? 0, maxReqLevel: o.maxReqLevel ?? 0, lang: o.lang });
const quoted = (text) => [...text.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
const compiles = (rx) => {
  try {
    new RegExp(rx, 'i');
    return true;
  } catch {
    return false;
  }
};

// ---------- Vendor (Criar) ----------
for (const lang of ['en', 'pt']) {
  same(buildVendorRegex(sel({ lang })), { terms: [], text: '', over: false }, `vendor ${lang}: nada escolhido = busca vazia`);
  same(buildVendorRegex(sel({ lang, classes: ['nope', ''], options: ['res:nope', 'nope:fire', ':', 'res'] })).text, '', `vendor ${lang}: ids desconhecidos são ignorados`);

  // Everything chosen: too long for the game, and it says so.
  for (const modMode of ['any', 'all']) {
    const all = buildVendorRegex(sel({ lang, modMode, classes: allClasses, options: allOptions, moveSpeed: 10, minItemLevel: 80, maxReqLevel: 60 }));
    ok(all.text.length > SEARCH_LIMIT && all.over === true, `vendor ${lang}/${modMode}: tudo escolhido passa de 250 e avisa (over=${all.over}, ${all.text.length})`);
    ok(quoted(all.text).every(compiles), `vendor ${lang}/${modMode}: todos os termos são regex válidas`);
  }

  // Every single choice fits and is a valid regex.
  for (const c of allClasses) {
    const r = buildVendorRegex(sel({ lang, classes: [c] }));
    ok(r.text.length <= SEARCH_LIMIT && !r.over && quoted(r.text).every(compiles), `vendor ${lang}: classe ${c} cabe e compila (${r.text})`);
  }
  for (const o of allOptions) {
    const r = buildVendorRegex(sel({ lang, options: [o] }));
    ok(r.text.length <= SEARCH_LIMIT && !r.over && quoted(r.text).every(compiles), `vendor ${lang}: opção ${o} cabe e compila (${r.text})`);
  }
}

// The over flag always matches the length (random selections).
{
  let seed = 11;
  const rand = (n) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
  const pick = (list, k) => Array.from({ length: k }, () => list[rand(list.length)]);
  let bad = 0;
  for (let i = 0; i < 3000; i++) {
    const s = sel({ lang: rand(2) ? 'pt' : 'en', modMode: rand(2) ? 'all' : 'any', classes: pick(allClasses, rand(12)), options: pick(allOptions, rand(25)), moveSpeed: rand(3) ? 0 : rand(150) - 20, minItemLevel: rand(2) ? 0 : rand(120), maxReqLevel: rand(2) ? 0 : rand(120) });
    const r = buildVendorRegex(s);
    if (r.over !== r.text.length > SEARCH_LIMIT || !quoted(r.text).every(compiles) || r.text !== r.terms.map((t) => `"${t}"`).join(' ')) bad++;
  }
  same(bad, 0, 'vendor: over sempre igual a (tamanho > 250) e termos válidos em 3000 sorteios');
}

// Duplicates: the Portuguese shield classes share one pattern and it is written once.
{
  const r = buildVendorRegex(sel({ lang: 'pt', classes: ['tower', 'crest', 'targes', 'shields'] }));
  same(r.text, '"m: esc"', 'vendor pt: escudos com o mesmo padrão aparecem uma vez');
  const en = buildVendorRegex(sel({ lang: 'en', classes: ['boots', 'boots'] }));
  same(en.text, '"s: boo"', 'vendor: classe repetida aparece uma vez');
}

// Numbers out of range never make an invalid or wrong search.
for (const [label, s, want] of [
  ['velocidade 150', { moveSpeed: 150 }, '"99% i.*mov"'],
  ['velocidade 0.5', { moveSpeed: 0.5 }, '"\\d+% i.*mov"'],
  ['velocidade negativa', { moveSpeed: -5 }, ''],
  ['velocidade NaN', { moveSpeed: NaN }, ''],
  ['nível de item 1000', { minItemLevel: 1000 }, '"m level: 99"'],
  ['requisito 0', { maxReqLevel: 0 }, ''],
  ['requisito 500', { maxReqLevel: 500 }, '"s: level ([1-9]|[1-8]\\d|9[0-9])\\b"'],
]) {
  const r = buildVendorRegex(sel(s));
  same(r.text, want, `vendor: ${label}`);
}
{
  // atLeast/atMost against every value 0..120.
  let bad = 0;
  for (let n = -3; n <= 105; n++) {
    const lo = new RegExp(`^${atLeast(n)}$`);
    const hi = new RegExp(`^${atMost(n)}$`);
    const m = Math.max(0, Math.min(99, n));
    const k = Math.max(1, Math.min(99, n));
    for (let v = 0; v <= 99; v++) {
      if (lo.test(String(v)) !== v >= m) bad++;
      if (hi.test(String(v)) !== (v >= 1 && v <= k)) bad++;
    }
  }
  same(bad, 0, 'vendor: atLeast/atMost certos de 0 a 99');
}

// Portuguese and English class names: each pattern finds its own class line.
for (const lang of ['en', 'pt']) {
  const options = VENDOR_CLASSES.flatMap((g) => g.options);
  const line = (o) => (lang === 'pt' ? `Classe do Item: ${o.pt}` : `Item Class: ${o.id === 'shields' ? 'Shields' : o.en}`);
  const skip = new Set(lang === 'pt' ? ['tower', 'crest', 'targes', 'shields'] : []);
  for (const o of options.filter((x) => !skip.has(x.id))) {
    const rx = new RegExp(optPattern(o, lang), 'i');
    ok(rx.test(line(o)), `vendor ${lang}: ${o.id} acha "${line(o)}"`);
    const other = options.find((x) => x !== o && !skip.has(x.id) && rx.test(line(x)));
    ok(!other, `vendor ${lang}: ${o.id} não acha "${other && line(other)}"`);
  }
}
same(optionAllowed(new Set(), 'res', 'fire'), true, 'vendor: sem classe tudo é permitido');
same(optionAllowed(new Set(['wands']), 'defmods', 'spirit'), false, 'vendor: Spirit não aparece em varinha');
same(optionAllowed(new Set(['wands', 'sceptres']), 'defmods', 'spirit'), true, 'vendor: basta uma classe permitir');

// Saved texts read back into choices: garbage never throws and never gives wrong choices.
{
  const garbage = ['', ' ', '"', '""', '"""', '" "', '"("', '"s: (he"', '"\\"', '"s: he|"', '"|"', '"s: he" "s: he"', 'sem aspas', '"s: he" sobra', '"s: boo"x"', '\u0000', '"m: bo" "velocidade de movimento"', '"s: he"'.repeat(200), 'x'.repeat(100000)];
  let seed = 5;
  const chars = '"| ()\\s:hebo.*+?[]^$!';
  for (let i = 0; i < 1500; i++) garbage.push(Array.from({ length: 1 + ((seed = (seed * 48271) % 2147483647) % 30) }, (_, j) => chars[(seed + j * 7) % chars.length]).join(''));
  let bad = 0;
  for (const t of garbage) {
    let got;
    try {
      got = recoverVendorSel(t);
    } catch {
      bad++;
      continue;
    }
    if (!got) continue;
    const lang = /"m: |"de: |"es: |ia a dano|aumentada em/.test(t) ? 'pt' : 'en';
    const again = buildVendorRegex({ ...got, classes: new Set(got.classes), options: new Set(got.options), lang }).text;
    if (again !== t.trim().replace(/(?<=["|])s: cr(?=["|])/g, 's: cro').replace(/(?<=["|])s: ta(?=["|])/g, 's: tal')) bad++;
  }
  same(bad, 0, `vendor: ${garbage.length} textos estranhos não quebram nem viram escolhas erradas`);
}

// ---------- Library ----------
{
  same(new Set(REGEX_LIBRARY.map((e) => e.id)).size, REGEX_LIBRARY.length, 'biblioteca: ids únicos');
  for (const e of REGEX_LIBRARY) {
    for (const [lang, text] of [
      ['en', e.text],
      ['pt', e.textPt],
    ]) {
      // Regression: lib-spellskills in Portuguese was 337 characters (six generator patterns side by side); copying was refused.
      ok(text && text.length <= SEARCH_LIMIT, `biblioteca ${e.id} ${lang}: tem texto e cabe (${text.length})`);
      ok(quoted(text).length > 0 && quoted(text).every(compiles) && text.replace(/"[^"]*"/g, '').trim() === '', `biblioteca ${e.id} ${lang}: só termos entre aspas válidos`);
    }
    ok(e.pt.name && e.en.name && e.pt.desc && e.en.desc, `biblioteca ${e.id}: nome e descrição nos dois idiomas`);
    ok(['essentials', 'class'].includes(e.section), `biblioteca ${e.id}: seção conhecida`);
    for (const c of e.sel.classes ?? []) ok(allClasses.includes(c), `biblioteca ${e.id}: classe ${c} existe`);
    for (const m of e.sel.mods ?? []) ok(allOptions.includes(m), `biblioteca ${e.id}: mod ${m} existe`);
    // Regression: ALLOWED did not list foci for skills:anyskill/spell, though Foci roll "+# to Level of all Spell Skills" (data/regex/foci.json).
    for (const c of e.sel.classes ?? []) for (const m of e.sel.mods ?? []) ok(optionAllowed(new Set([c]), ...m.split(':')), `biblioteca ${e.id}: ${m} existe em ${c}`);
    ok(e.text !== e.textPt || !/[a-z]{4}/.test(e.text) || e.id === 'lib-res', `biblioteca ${e.id}: texto pt diferente do en`);
  }
}
for (const name of ['', '!!!', '<script>', '(.*)+', 'Botas rápidas', 'BOOTS', '🙂', 'x'.repeat(10000)]) {
  ok(typeof savedIcon(name) === 'string' && savedIcon(name).length > 0, `ícone para "${name.slice(0, 20)}"`);
}
same([savedIcon('Botas'), savedIcon('Life'), savedIcon('Arco')], ['route', 'heart', 'sword'], 'ícones pelo nome');

// ---------- Import sanitising (saved-sel.ts) ----------
const vendorEmpty = { classes: [], options: [], modMode: 'any', moveSpeed: 0, minItemLevel: 0, maxReqLevel: 0 };
for (const bad of [null, undefined, 'texto', 5, true]) {
  same(cleanSel(bad, undefined), undefined, `cleanSel: ${JSON.stringify(bad)} sem escolhas`);
  same(cleanSel(bad, 'tablet'), undefined, `cleanSel tablet: ${JSON.stringify(bad)} sem escolhas`);
}
same(cleanSel({}, undefined), vendorEmpty, 'cleanSel: objeto vazio = escolhas vazias');
same(cleanSel([], undefined), vendorEmpty, 'cleanSel: lista = escolhas vazias');
same(cleanSel({ classes: 'boots', options: { a: 1 } }, undefined), vendorEmpty, 'cleanSel: listas com tipo errado ficam vazias');
same(cleanSel({ classes: [1, 'boots', null, {}, 'x'.repeat(500)] }, undefined).classes, ['boots', 'x'.repeat(120)], 'cleanSel: só textos, cortados em 120');
same(cleanSel({ classes: Array.from({ length: 5000 }, (_, i) => 'c' + i) }, undefined).classes.length, 200, 'cleanSel: no máximo 200 itens');
for (const [v, want] of [
  ['fast', 0],
  [1e9, 100],
  [-3, 0],
  [NaN, 0],
  [Infinity, 0],
  [12.9, 12],
  [null, 0],
]) {
  same(cleanSel({ moveSpeed: v }, undefined).moveSpeed, want, `cleanSel: moveSpeed ${v}`);
}
same(cleanSel({ modMode: 'ALL' }, undefined).modMode, 'any', 'cleanSel: modo desconhecido = any');
same(cleanSel({ modMode: 'all' }, undefined).modMode, 'all', 'cleanSel: modo all');
{
  const m = cleanSel({ cls: '', mods: { a: 'x', b: 5, c: -1, d: 99999 }, mode: 'affix', allMods: 'true', rarity: 'rare' }, 'tablet');
  same(m, { cls: 'rings', bases: [], attr: '', rarity: [], mods: { a: 0, b: 5, c: 0, d: 9999 }, mode: 'affix', minUses: 0, minItemLevel: 0, allMods: false, avoid: [], needN: 2 }, 'cleanSel mods: tipos errados limpos');
  same(Object.keys(cleanSel({ mods: Object.fromEntries(Array.from({ length: 900 }, (_, i) => ['k' + i, 1])) }, 'relic').mods).length, 200, 'cleanSel mods: no máximo 200');
  cleanSel(JSON.parse('{"mods": {"__proto__": {"polluted": 1}}, "__proto__": {"polluted": 1}}'), 'base');
  same({}.polluted, undefined, 'cleanSel: __proto__ não contamina objetos');
}

// ---------- Saved searches: export -> import (RegexState) ----------
function makeComponents(saved) {
  const flashes = [];
  const cfg = {
    config: signal({ ui: { lang: 'en', gameNames: 'en' }, hotkeys: { regexMenu: 'F6' }, regex: { saved: structuredClone(saved), seeded: true } }),
    update(fn) {
      this.config.set(fn(structuredClone(this.config())));
    },
  };
  provide(tokens.ConfigService, cfg);
  provide(tokens.I18n, { t: (key, p) => (p ? `${key} ${JSON.stringify(p)}` : key) });
  provide(tokens.ModRegexStore, { category: signal('vendor') });
  const state = new RegexState();
  state.flash = (m) => flashes.push(m);
  return { cfg, state, flashes, list: state };
}
const importText = async (c, text) => {
  await throwsNot(() => {
    c.closed = c.state.importCollection(text ?? '');
  }, `importar ${String(text).slice(0, 40)}`);
  return c.flashes.at(-1);
};

const SAMPLE = [
  { id: 'a', name: 'Botas rápidas', category: 'Vendedor', variants: ['"s: boo" "(3\\d|[4-9]\\d)% i.*mov"'], fav: true, sel: { ...vendorEmpty, classes: ['boots'], moveSpeed: 30 } },
  { id: 'b', name: 'Anéis "vida" | (res)', category: 'Bases de itens', variants: ['"m life|ld res"', '"^\\+.*ills$"'], kind: 'base', sel: { cls: 'rings', bases: ['Iron Ring'], attr: '', rarity: ['rare'], mods: { '+# to maximum Life': 40 }, mode: 'all', minUses: 0, minItemLevel: 75, allMods: false } },
  { id: 'c', name: 'Tábua', category: 'Tablets', variants: ['"irradi"'], kind: 'tablet', fav: false },
  { id: 'd', name: 'Sem nada', category: '', variants: ['"x"'] },
];
{
  const src = makeComponents(SAMPLE);
  await src.list.exportCollection();
  const text = clipboard.texts.at(-1);
  const json = JSON.parse(text);
  same([json.app, json.kind, json.items.length], ['guia-do-exilado', 'regex-collection', 4], 'exportar: formato da coleção');
  ok(json.items.every((i) => !('id' in i)), 'exportar: ids não vão junto');
  same(src.flashes.at(-1), 'regex.saved.exported', 'exportar: avisa');

  const dst = makeComponents([]);
  same(await importText(dst, text), 'regex.saved.imported {"n":4}', 'importar: 4 buscas');
  const got = dst.cfg.config().regex.saved;
  same(got.map((s) => [s.name, s.category, s.variants, !!s.fav, s.kind]), SAMPLE.map((s) => [s.name, s.category, s.variants, !!s.fav, s.kind]), 'ida e volta: nome, categoria, textos, estrela e tipo');
  // Searches saved before avoid/needN come back with the defaults.
  same(got.map((s) => s.sel), [SAMPLE[0].sel, { ...SAMPLE[1].sel, avoid: [], needN: 2 }, undefined, undefined], 'ida e volta: escolhas do Criar');
  ok(new Set(got.map((s) => s.id)).size === 4 && got.every((s) => !['a', 'b', 'c', 'd'].includes(s.id)), 'importar: ids novos');
  same(dst.closed, true, 'importar: fecha a caixa');

  same(await importText(dst, text), 'regex.saved.importedSkip {"n":0,"s":4}', 'importar de novo: nada duplicado');
  same(dst.cfg.config().regex.saved.length, 4, 'importar de novo: lista igual');
  same(await importText(dst, '﻿  ' + text + '\n\n'), 'regex.saved.importedSkip {"n":0,"s":4}', 'importar com BOM e espaços');
}
{
  // Within one import, repeated items count once.
  const c = makeComponents([]);
  const item = { name: 'X', variants: ['"x"'] };
  same(await importText(c, JSON.stringify({ kind: 'regex-collection', items: [item, item, { ...item, name: 'Outro nome' }] })), 'regex.saved.importedSkip {"n":1,"s":2}', 'importar: repetidas na mesma coleção entram uma vez');
}
for (const [label, text] of [
  ['vazio', ''],
  ['espaços', '   '],
  ['null', null],
  ['texto qualquer', 'oi tudo bem'],
  ['JSON null', 'null'],
  ['JSON lista', '[{"name":"x","variants":["\\"x\\""]}]'],
  ['JSON número', '5'],
  ['objeto vazio', '{}'],
  ['outro tipo', '{"kind":"map-profile","items":[{"name":"x","variants":["x"]}]}'],
  ['sem items', '{"kind":"regex-collection"}'],
  ['items objeto', '{"kind":"regex-collection","items":{"0":{"name":"x","variants":["x"]}}}'],
  ['items vazio', '{"kind":"regex-collection","items":[]}'],
  ['items inválidos', '{"kind":"regex-collection","items":[null,1,"x",[],{"name":5,"variants":["x"]},{"name":"x","variants":"x"},{"name":"x","variants":[1,null,{}]},{"name":"x"}]}'],
  ['JSON cortado', '{"kind":"regex-collection","items":[{"name":"x","vari'],
  ['texto enorme', 'x'.repeat(2_000_000)],
]) {
  const c = makeComponents(SAMPLE);
  same(await importText(c, text), 'regex.saved.importBad', `importar ${label}: avisa que não é coleção`);
  same(c.cfg.config().regex.saved, SAMPLE, `importar ${label}: lista não muda`);
}
{
  // Limits on size and on odd fields.
  const big = {
    kind: 'regex-collection',
    items: Array.from({ length: 5000 }, (_, i) => ({
      name: 'N'.repeat(1000) + i,
      category: 'C'.repeat(100),
      variants: [...Array.from({ length: 50 }, (_, j) => `"v${i}-${j}"`), 'V'.repeat(2000), 7, null],
      kind: i === 1 ? 'evil' : i === 2 ? 'relic' : undefined,
      fav: i === 0 ? 'yes' : 0,
      id: 'keep-me',
      extra: { x: 1 },
    })),
  };
  const c = makeComponents([]);
  await importText(c, JSON.stringify(big));
  const got = c.cfg.config().regex.saved;
  same(got.length, 300, 'importar enorme: no máximo 300 buscas');
  ok(got.every((s) => s.name.length <= 80 && s.category.length <= 40 && s.variants.length <= 10 && s.variants.every((v) => typeof v === 'string' && v.length <= 500)), 'importar enorme: nome 80, categoria 40, 10 textos de até 500');
  same([got[0].fav, got[1].kind, got[2].kind], [true, undefined, 'relic'], 'importar: estrela vira booleano e tipo desconhecido some');
  ok(got.every((s) => s.id !== 'keep-me' && !('extra' in s)), 'importar: id e campos de fora não entram');
}
{
  // A variant over the game limit can be imported, but copying it is refused (RegexState.copy, regex.state.ts:224).
  const c = makeComponents([]);
  await importText(c, JSON.stringify({ kind: 'regex-collection', items: [{ name: 'Longa', variants: ['"' + 'a'.repeat(300) + '"'] }] }));
  same(c.cfg.config().regex.saved[0]?.variants[0].length, 302, 'importar: texto longo chega inteiro (até 500) para o aviso de tamanho');
}
{
  const c = makeComponents(SAMPLE);
  clipboard.failNext = true;
  await throwsNot(() => c.list.exportCollection(), 'exportar com área de transferência ocupada');
  clipboard.failNext = false;
  same(c.flashes.at(-1), 'regex.copyFail', 'exportar: falha na área de transferência avisa');
  const empty = makeComponents([]);
  await empty.list.exportCollection();
  same(JSON.parse(clipboard.texts.at(-1)).items, [], 'exportar lista vazia: coleção vazia');
}

// ---------- Item bases: names with regex characters ----------
// Regression: toRegex used to leave | ^ $ \ unescaped ("ing|" matched everything). No current PoE2 base has them.
{
  const data = {
    bases: [
      { en: 'Ring (Test) +1', pt: 'Anel (Teste) +1', sub: '' },
      { en: 'Ring [Test] *2', pt: 'Anel [Teste] *2', sub: '' },
      { en: 'Ring|Pipe', pt: 'Anel|Barra', sub: '' },
      { en: 'Ring^Caret$', pt: 'Anel^Circ$', sub: '' },
      { en: 'Ring.Dot', pt: 'Anel.Ponto', sub: '' },
      { en: 'Ação Ã', pt: 'Ação Ã', sub: '' },
      { en: 'R'.repeat(300), pt: 'A'.repeat(300), sub: '' },
    ],
    mods: [{ gen: 1, en: ['+# to maximum Life'], pt: ['+# de vida máxima'], max: 100, subs: [] }],
    extra: { en: [], pt: [] },
  };
  for (const lang of ['en', 'pt']) {
    const t = modTokens(data, lang);
    for (const b of data.bases) {
      const name = lang === 'pt' ? b.pt : b.en;
      const term = t.base(b.en);
      ok(compiles(term), `bases ${lang}: "${name.slice(0, 20)}" vira regex válida (${term.slice(0, 40)})`);
      if (!compiles(term)) continue;
      const rx = new RegExp(term, 'i');
      ok(rx.test(name.toLowerCase()), `bases ${lang}: "${term.slice(0, 40)}" acha "${name.slice(0, 20)}"`);
      const other = data.bases.find((o) => o !== b && rx.test((lang === 'pt' ? o.pt : o.en).toLowerCase()));
      ok(!other, `bases ${lang}: "${term.slice(0, 40)}" também acha "${other && (lang === 'pt' ? other.pt : other.en)}"`);
    }
    same(t.base('Não existe'), '', `bases ${lang}: base desconhecida = vazio`);
    same(t.term('não existe'), '', `bases ${lang}: mod desconhecido = vazio`);
  }
  const tk = modTokens(data, 'en');
  same(buildModSearch({ required: [], picked: [], mode: 'any' }, tk), { text: '', over: false, cut: [] }, 'bases: nada escolhido = vazio');
  const long = buildModSearch({ required: [tk.base('R'.repeat(300))], picked: [], mode: 'all' }, tk);
  ok(long.text.length <= SEARCH_LIMIT || long.over, 'bases: nome enorme passa do limite e avisa');
}

// ---------- Waystones (map-regex.ts) ----------
const mapDefs = JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer', 'public', 'data', 'map-mods.json'), 'utf8')).mods;
const MAP_COMMON = ['waystone tier', 'item quantity', 'item rarity', 'monster pack size', 'item level', 'corrupted'];
for (const lang of ['en', 'pt']) {
  const tk = map.buildMapTokens(mapDefs, lang);
  ok(tk.size > 0, `mapas ${lang}: há tokens (${tk.size})`);
  if (lang === 'en') {
    for (const d of mapDefs) {
      const tok = tk.get(d.id);
      if (!tok) continue;
      const rx = new RegExp(tok, 'i');
      // Each variant must be found; a two-line variant by either line.
      ok(d.patterns.every((v) => v.some((l) => rx.test(l.toLowerCase().replace(/#/g, '7')))), `mapas en: "${tok}" acha o mod ${d.id}`);
      // A mod whose lines all show up inside a bigger mod may light that one too.
      const inside = (o) => d.patterns.flat().every((l) => o.patterns.flat().includes(l));
      const other = mapDefs.find((o) => o.id !== d.id && !inside(o) && o.patterns.flat().some((l) => rx.test(l.toLowerCase().replace(/#/g, ' '))));
      ok(!other, `mapas en: "${tok}" (mod ${d.id}) não acha o mod ${other?.id}`);
      ok(!MAP_COMMON.some((c) => c.includes(tok)), `mapas en: "${tok}" não acha linhas comuns`);
    }
  }
  for (const tok of tk.values()) ok(compiles(tok), `mapas ${lang}: "${tok}" compila`);

  const ids = mapDefs.filter((d) => d.id !== '000' && !d.legacy).map((d) => d.id);
  for (const findMode of ['any', 'all', 'priority']) {
    for (const [useAvoid, useFind] of [
      [true, true],
      [true, false],
      [false, true],
      [false, false],
    ]) {
      const label = `mapas ${lang}/${findMode}/evitar=${useAvoid}/achar=${useFind}`;
      const r = map.buildMapSearch({ avoid: ids, want: [...ids].reverse(), findMode, mins: { rarity: 50, quantity: 300, pack: -4, nope: 20 }, useAvoid, useFind }, tk);
      ok(r.text.length <= SEARCH_LIMIT, `${label}: tudo escolhido cabe em 250 (${r.text.length})`);
      ok(quoted(r.text).every((t) => compiles(t.replace(/^!/, ''))), `${label}: termos válidos`);
      if (useAvoid) {
        same([...r.avoidUsed, ...r.cut.filter((id) => ids.includes(id)), ...r.noToken].length >= ids.length, true, `${label}: cada mod evitado foi usado, cortado ou sem token`);
        ok(r.cut.length > 0, `${label}: o que não coube aparece como cortado`);
      }
      if (!useAvoid && !useFind) same(r.text, '', `${label}: nada ligado = vazio`);
      for (const id of [...r.avoidUsed, ...r.wantUsed]) ok(r.text.includes(tk.get(id)), `${label}: mod usado ${id} está no texto`);
    }
  }
  same(map.buildMapSearch({ avoid: [], want: [], findMode: 'any', mins: {}, useAvoid: true, useFind: true }, tk).text, '', `mapas ${lang}: nada escolhido = vazio`);
  const unknown = map.buildMapSearch({ avoid: ['zzz', ''], want: ['999x'], findMode: 'any', mins: {}, useAvoid: true, useFind: true }, tk);
  same([unknown.text, unknown.noToken], ['', ['zzz', '', '999x']], `mapas ${lang}: ids desconhecidos ficam de fora`);
  const first = [...tk.keys()][0];
  const dup = map.buildMapSearch({ avoid: [first, first, first], want: [], findMode: 'any', mins: {}, useAvoid: true, useFind: false }, tk);
  ok(dup.text.length <= SEARCH_LIMIT && dup.text.includes(tk.get(first)), `mapas ${lang}: mod repetido não quebra`);
}
{
  const huge = new Map([
    ['a', 'x'.repeat(300)],
    ['b', 'short'],
  ]);
  const r = map.buildMapSearch({ avoid: ['a', 'b'], want: ['a', 'b'], findMode: 'all', mins: {}, useAvoid: true, useFind: true }, huge);
  same([r.text, r.cut], ['"!short" "short"', ['a', 'a']], 'mapas: token maior que o limite é cortado');
  const mins = map.buildMapSearch({ avoid: [], want: [], findMode: 'any', mins: { rarity: 50, quantity: 1000, pack: 0, nope: 9 }, useAvoid: false, useFind: true }, new Map());
  same(mins.minsUsed, ['rarity', 'quantity'], 'mapas: mínimos conhecidos e positivos');
  ok(quoted(mins.text).every(compiles), 'mapas: mínimos compilam');
  ok(new RegExp(quoted(mins.text)[1]).test('item quantity: +199%') && !new RegExp(quoted(mins.text)[1]).test('item quantity: +198%'), 'mapas: mínimo acima de 199 vira 199');
}
{
  let bad = 0;
  for (let n = -2; n <= 210; n++) {
    const rx = new RegExp(`^${map.atLeastNum(n)}$`);
    const m = Math.max(1, Math.min(199, Math.floor(n)));
    for (let v = 0; v <= 999; v++) if (rx.test(String(v)) !== v >= m) bad++;
  }
  same(bad, 0, 'mapas: atLeastNum certo de 0 a 999');
}
{
  // Odd mod definitions never break the token builder.
  const odd = [
    { id: 'x1', type: 'area', patterns: [['Monsters deal (100)% more [Damage] +* ?']], ptPatterns: [['Monstros causam (100)% mais [dano] +* ?']] },
    { id: 'x2', type: 'area', patterns: [], ptPatterns: [] },
    { id: 'x3', type: 'area', patterns: [['#']], ptPatterns: [['#']] },
    { id: 'x4', type: 'area', patterns: [['Ação çãõ ÉÍ']], ptPatterns: [['Ação çãõ ÉÍ']] },
    { id: 'x5', type: 'area', patterns: [['Monsters deal (100)% more [Damage] +* ?']] },
  ];
  for (const lang of ['en', 'pt']) {
    const tk = await throwsNot(() => map.buildMapTokens(odd, lang), `mapas ${lang}: definições estranhas`);
    if (tk) for (const tok of tk.values()) ok(/^[a-z.' -]+$/.test(tok) && compiles(tok), `mapas ${lang}: token "${tok}" só com letras`);
    same(map.buildMapTokens([], lang).size, 0, `mapas ${lang}: sem definições = sem tokens`);
  }
}

done();
