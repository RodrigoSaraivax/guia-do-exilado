// Map (waystone) search of the Regex tab, simulated the way the game searches. Usage: npm run test:map-regex
// Uses waystones copied from the game (fixtures) plus one built waystone per current mod, in English and Portuguese.
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';

registerHooks({
  resolve: (spec, ctx, next) => (spec.startsWith('./') && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const { buildMapTokens, buildMapSearch, atLeastNum, MAP_PROPS, SEARCH_LIMIT } = await import('../renderer/src/web/map-check/map-regex.ts');
const { CURRENT_WAYSTONE_MODS } = await import('../renderer/src/web/map-check/map-mods-pt.ts');
const { NAME_FIRST, NAME_SECOND, NAME_PT, AFFIX_PREFIX_EN, AFFIX_SUFFIX_EN, AFFIX_PT } = await import('../renderer/src/web/map-check/waystone-names.ts');

const root = path.resolve(import.meta.dirname, '..');
const defs = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/map-mods.json'), 'utf8')).mods;
const current = defs.filter((d) => CURRENT_WAYSTONE_MODS.has(d.id));

let errors = 0;
let checked = 0;
const check = (ok, msg) => {
  checked++;
  if (!ok) {
    errors++;
    if (errors <= 60) console.log('ERRO: ' + msg);
  }
};

// The game: every quoted term must match some line (case-insensitive), a "!" term must match none.
function gameShows(search, lines) {
  return [...search.matchAll(/"([^"]*)"/g)].every(([, term]) => {
    const neg = term.startsWith('!');
    const rx = new RegExp(neg ? term.slice(1) : term, 'i');
    const hit = lines.some((l) => rx.test(l));
    return neg ? !hit : hit;
  });
}

// What the game shows (and searches): no Ctrl+Alt+C extras, no ranges, no "(augmented)".
function shown(block) {
  return block
    .split(/\r?\n/)
    .filter((l) => l && l !== '--------' && !/^(Item Class|Rarity):/.test(l) && !l.startsWith('{'))
    .map((l) =>
      l
        .replace(/ \(augmented\)/g, '')
        .replace(/(\d+)\([^)]*\)/g, '$1')
        .replace(/ — Unscalable Value/, ''),
    );
}

const escape = (s) => s.replace(/[.*+?()[\]\\|^$]/g, '\\$&');
// A mod line with numbers must be the whole line; one without numbers may be part of it.
const lineOf = (p) => (p.includes('#') ? new RegExp('^' + escape(p).replace(/#%?/g, '[-+]?\\d+%?') + '$', 'i') : new RegExp(escape(p), 'i'));
const fill = (p, n) => p.replace(/#%?/g, (m) => (m.endsWith('%') ? '23%' : String(2 + (n % 3))));

const PROPS_EN = { rarity: 'Item Rarity', pack: 'Pack Size', monsterRarity: 'Monster Rarity', waystones: 'Waystone Drop Chance', effectiveness: 'Monster Effectiveness' };
const PROPS_PT = { rarity: 'Raridade de Itens', pack: 'Tamanho de Grupos de Monstros', monsterRarity: 'Raridade de Monstros', waystones: 'Chance de Obtenção de Pedra-guia', effectiveness: 'Efetividade do Monstro' };
const DESC_EN = 'Can be used in a Map Device, allowing you to enter a Map. Waystones can only be used once.';
const DESC_PT = 'Pode ser usada em um Dispositivo de Mapas para entrar em um Mapa. Pedras-guia só podem ser usadas uma vez.';

for (const lang of ['en', 'pt']) {
  const pat = (d) => (lang === 'pt' ? (d.ptPatterns ?? []) : d.patterns);
  const tokens = buildMapTokens(defs, lang);
  const props = lang === 'pt' ? PROPS_PT : PROPS_EN;
  // A mod is on the waystone when every line of one of its variants is there.
  const hasMod = (item, id) => {
    const d = defs.find((x) => x.id === id);
    return pat(d).some((v) => v.every((p) => item.lines.some((l) => lineOf(p).test(l))));
  };
  const propOf = (item, label) => {
    const line = item.lines.find((l) => l.toLowerCase().startsWith(label.toLowerCase() + ':'));
    return line ? Number(/(-?\d+)%/.exec(line)?.[1] ?? NaN) : NaN;
  };

  // Built waystones: one per current mod and variant, names cycling through every game word.
  const first = lang === 'pt' ? NAME_PT : NAME_FIRST;
  const second = lang === 'pt' ? NAME_PT : NAME_SECOND;
  let k = 0;
  const built = [];
  for (const d of current)
    for (const v of pat(d)) {
      const n = k++;
      const a = first[n % first.length];
      const b = second[(n * 7) % second.length];
      const name = lang === 'pt' ? b + ' ' + a : a + ' ' + b;
      built.push({
        name,
        lines: [
          name,
          lang === 'pt' ? 'Pedra-guia (Grau 15)' : 'Waystone (Tier 15)',
          (lang === 'pt' ? 'Nível do Monstro' : 'Monster Level') + ': 79',
          `${props.rarity}: +${(n * 13) % 90}%`,
          `${props.pack}: +${(n * 7) % 30}%`,
          `${props.monsterRarity}: +${(n * 11) % 60}%`,
          `${props.effectiveness}: +${(n * 5) % 40}%`,
          `${props.waystones}: +${(n * 37) % 200}%`,
          ...v.map((p) => fill(p, n)),
          lang === 'pt' ? 'Corrompido' : 'Corrupted',
          lang === 'pt' ? DESC_PT : DESC_EN,
        ],
      });
    }
  const fixtures =
    lang === 'en'
      ? fs
          .readFileSync(path.join(root, 'scripts/fixtures/waystones-en.txt'), 'utf8')
          .split(/^=====\r?$/m)
          .map((b) => b.trim())
          .filter(Boolean)
          .map((b) => ({ name: shown(b)[0], lines: shown(b) }))
      : [];
  const items = [...fixtures, ...built];
  if (lang === 'en') check(fixtures.length >= 10, `poucas waystones copiadas (${fixtures.length})`);

  const withProps = (mins, round = false) => {
    const map = new Map(tokens);
    for (const p of MAP_PROPS) map.set('p-' + p.key, (lang === 'pt' ? p.ptPrefix : p.prefix) + atLeastNum(Math.max(1, mins[p.key] ?? 0), round) + '%');
    return map;
  };
  const search = (o, mins = {}, round = false) =>
    buildMapSearch({ avoid: [], want: [], findMode: 'any', mins: {}, useAvoid: true, useFind: true, ...o }, withProps(mins, round)).text;

  // 1. Every current mod has a search (Portuguese: only where the trade site has the text).
  for (const d of current) if (pat(d).length) check(!!tokens.get(d.id), `${lang}: mod ${d.id} sem busca`);

  // 2. Avoiding one mod hides exactly the waystones that have it; wanting it shows exactly those.
  for (const d of current) {
    if (!tokens.get(d.id)) continue;
    const avoid = search({ avoid: [d.id], useFind: false });
    const want = search({ want: [d.id], useAvoid: false });
    for (const it of items) {
      const has = hasMod(it, d.id);
      check(gameShows(avoid, it.lines) === !has, `${lang}: evitar ${d.id} (${avoid}) erra em "${it.name}" (${has ? 'tem' : 'não tem'})`);
      check(gameShows(want, it.lines) === has, `${lang}: procurar ${d.id} (${want}) erra em "${it.name}" (${has ? 'tem' : 'não tem'})`);
    }
  }

  // 3. No mod search hits any rare or magic name the game can make (Portuguese rare names may come glued: "EmblemaCósmico").
  const names =
    lang === 'pt'
      ? [
          ...NAME_PT.flatMap((a) => NAME_PT.flatMap((b) => [a + ' ' + b, a + b])),
          ...AFFIX_PT.flatMap((a) => ['Pedra-guia (Grau 15) ' + a, a + ' Pedra-guia (Grau 15)', 'Pedra-guia ' + a]),
        ]
      : [
          ...NAME_FIRST.flatMap((a) => NAME_SECOND.map((b) => a + ' ' + b)),
          ...AFFIX_PREFIX_EN.flatMap((p) => AFFIX_SUFFIX_EN.map((x) => `${p} Waystone (Tier 15) ${x}`)),
          ...AFFIX_PREFIX_EN.map((p) => p + ' Waystone'),
          ...AFFIX_SUFFIX_EN.map((x) => 'Waystone ' + x),
        ];
  for (const [id, tok] of tokens) {
    if (!CURRENT_WAYSTONE_MODS.has(id)) continue;
    const rx = new RegExp(tok, 'i');
    const hit = names.find((n) => rx.test(n));
    check(!hit, `${lang}: "${tok}" (mod ${id}) acha o nome "${hit}"`);
  }

  // 4. Property minimums, rounded or not, alone and together ("any" merges the ones with the same number).
  for (const [key, label] of Object.entries(props))
    for (const min of [1, 9, 10, 16, 23, 25, 80, 100, 140])
      for (const round of [false, true]) {
        const s = search({ want: ['p-' + key], useAvoid: false }, { [key]: min }, round);
        const eff = round && min >= 10 ? min - (min % 10) : min;
        for (const it of items) check(gameShows(s, it.lines) === propOf(it, label) >= eff, `${lang}: ${label} >= ${min} (${s}) erra em "${it.name}"`);
      }
  const trio = { effectiveness: 25, rarity: 25, monsterRarity: 25 };
  const good25 = (it) => ['rarity', 'monsterRarity', 'effectiveness'].some((key) => propOf(it, props[key]) >= 25);
  const anyProps = search({ want: ['p-effectiveness', 'p-rarity', 'p-monsterRarity'], useAvoid: false }, trio);
  for (const it of items) check(gameShows(anyProps, it.lines) === good25(it), `${lang}: três propriedades >= 25 (${anyProps}) erra em "${it.name}"`);

  // 5. The author's setup: avoid Temporal Chains and Cooldown; any of rarity, monster rarity or effectiveness >= 25. Short.
  const author = search({ avoid: ['048', '057'], want: ['p-effectiveness', 'p-rarity', 'p-monsterRarity'] }, trio);
  for (const it of items) {
    const bad = hasMod(it, '048') || hasMod(it, '057');
    check(gameShows(author, it.lines) === (!bad && good25(it)), `${lang}: config do autor (${author}) erra em "${it.name}"`);
  }
  if (lang === 'en') {
    check(author.length <= 60, `config do autor longa demais (${author.length}): ${author}`);
    console.log(`config do autor: ${author} (${author.length} caracteres)`);
  }

  // 6. Avoiding every current mod still fits in 250 characters or reports what was cut.
  const everything = buildMapSearch(
    { avoid: current.map((d) => d.id), want: [], findMode: 'any', mins: {}, useAvoid: true, useFind: false },
    withProps({}),
  );
  check(everything.text.length <= SEARCH_LIMIT, `${lang}: evitar tudo passa de 250 (${everything.text.length})`);
  console.log(`${lang}: evitar todos os ${current.length} mods: ${everything.text.length} caracteres, ${everything.cut.length} cortados, ${everything.noToken.length} sem busca`);

  // 7. Searches known to work in the game never use "{n}" or "\+": keep to the plain forms.
  for (const t of [...tokens.values(), ...MAP_PROPS.map((p) => p.prefix + atLeastNum(150))]) check(!/\{\d|\\\+/.test(t), `${lang}: forma não testada no jogo: ${t}`);
}

// 8. Every number from 0 to 400 against every minimum, rounded or not.
for (const round of [false, true])
  for (let min = 1; min <= 199; min++) {
    const eff = round && min >= 10 ? min - (min % 10) : min;
    const rx = new RegExp('m rar.*' + atLeastNum(min, round) + '%', 'i');
    for (let v = 0; v <= 400; v++) {
      check(rx.test(`Item Rarity: +${v}%`) === v >= eff, `mínimo ${min}${round ? ' arredondado' : ''} erra com +${v}%`);
      check(rx.test(`Item Rarity: ${v}%`) === v >= eff, `mínimo ${min}${round ? ' arredondado' : ''} erra com ${v}%`);
    }
  }

console.log(`${checked - errors}/${checked} conferências da busca de mapas passaram.`);
if (errors) process.exit(1);
