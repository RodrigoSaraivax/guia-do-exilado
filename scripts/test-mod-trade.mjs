// Usage: npm run test:mod-trade
// Trade search made from a saved Tablets/Relics/Bases search: query shape for every mode, ids per tablet type, and every
// tablet/relic line against the site's stat list (TRADE_STATS_EN or the app's cache; skipped without it).
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// The app imports TypeScript files without extension.
registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const { TRADE_STAT_GROUP, buildModTradeQuery, buildModTradeUrl, matchModStats, modDefs, modTradeCategory, statsForTypes } = await import(
  '../renderer/src/web/stash-search/mod-trade.ts'
);
const { MOD_TRADE_OVERRIDES, NO_TRADE, tradeOverrides } = await import('../renderer/src/web/stash-search/mod-trade-overrides.ts');
const { emptySelection } = await import('../renderer/src/web/stash-search/mod-selection.ts');
const { statLines } = await import('../renderer/src/web/stash-search/mod-regex.ts');
const { TRADE_SEARCH_BASE } = await import('../renderer/src/web/map-check/waystone-trade.ts');
const { BASE_CLASS_IDS } = await import('../renderer/src/web/stash-search/base-classes.ts');

const root = path.resolve(import.meta.dirname, '..');
const load = (id) => JSON.parse(fs.readFileSync(path.join(root, 'renderer', 'public', 'data', 'regex', `${id}.json`), 'utf8'));
const tablet = load('tablet');
const relic = load('relic');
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

const A = { id: 'explicit.stat_a', neg: false };
const B = { id: 'explicit.stat_b', neg: false };
const C = { id: 'explicit.stat_c', neg: false };
const N = { id: 'explicit.stat_n', neg: true };
const [k1, k2, k3, k4, k5] = lines.filter((l) => !l.subs.length || l.subs.length > 6).map((l) => l.key);
const stats = new Map([
  [k1, [A]],
  [k2, [N]],
  [k3, [B, C]],
  [k4, [{ id: 'explicit.stat_x', neg: false }]],
]);
const sel = (p) => ({ ...emptySelection('rings'), ...p });
const q = (p, ctx = {}) => buildModTradeQuery('tablet', sel(p), { data: tablet, stats, ...ctx });
const inner = (p, ctx) => q(p, ctx).query.query;

test('mesmo id no quero e no não quero: o não quero sai; "pelo menos" conta ids distintos', () => {
  const shared = new Map([[k1, [A]], [k2, [A]], [k3, [B]]]);
  const r = buildModTradeQuery('tablet', sel({ mods: { [k1]: 0, [k3]: 0 }, avoid: [k2] }), { data: tablet, stats: shared });
  assert.ok(!(r.query.query.stats ?? []).some((g) => g.type === 'not'));
  const n = buildModTradeQuery('tablet', sel({ mods: { [k1]: 0, [k2]: 0 }, mode: 'atleast', needN: 2 }), { data: tablet, stats: shared });
  assert.equal(n.query.query.stats[0].value.min, 1);
});

test('raridade que não vale para relíquia não vai para o trade', () => {
  const r = buildModTradeQuery('relic', sel({ rarity: ['rare'] }), { data: relic, stats: new Map() });
  assert.equal(r.query.query.filters.type_filters.filters.rarity, undefined);
});

test('categorias: tábua, relíquia e base pela classe', () => {
  assert.equal(modTradeCategory('tablet', ''), 'map.tablet');
  assert.equal(modTradeCategory('relic', ''), 'sanctum.relic');
  assert.equal(modTradeCategory('base', 'rings'), 'accessory.ring');
  assert.equal(modTradeCategory('base', 'charms'), 'flask.charm');
  for (const id of BASE_CLASS_IDS) assert.ok(modTradeCategory('base', id), id);
});

test('sem nada: só categoria, status e ordem por preço', () => {
  const r = q({});
  assert.deepEqual(r.query, { query: { status: { option: 'securable' }, filters: { type_filters: { disabled: false, filters: { category: { option: 'map.tablet' } } } } }, sort: { price: 'asc' } });
  assert.deepEqual(r.skipped, []);
});

test('um tipo vai no type (em português no site br); vários tipos, nenhum', () => {
  assert.equal(inner({ bases: ['Abyss Tablet'] }).type, 'Abyss Tablet');
  assert.equal(inner({ bases: ['Abyss Tablet'] }, { lang: 'pt' }).type, 'Tábua do Abismo');
  assert.equal(inner({ bases: ['Abyss Tablet', 'Breach Tablet'] }).type, undefined);
});

test('raridade só com uma escolhida', () => {
  assert.deepEqual(inner({ rarity: ['rare'] }).filters.type_filters.filters.rarity, { option: 'rare' });
  assert.equal(inner({ rarity: ['rare', 'magic'] }).filters.type_filters.filters.rarity, undefined);
});

test('"todos": grupo and, mod com dois ids em grupo próprio; mínimo e valor negativo', () => {
  assert.deepEqual(inner({ mode: 'all', mods: { [k1]: 10, [k2]: 20, [k3]: 0 } }).stats, [
    { type: 'and', filters: [{ id: A.id, value: { min: 10 } }, { id: N.id, value: { max: -20 } }] },
    { type: 'count', value: { min: 1 }, filters: [{ id: B.id }, { id: C.id }] },
  ]);
});

test('"1 de cada" vira "todos" no trade', () => {
  assert.deepEqual(inner({ mode: 'affix', mods: { [k1]: 0, [k4]: 0 } }).stats, [{ type: 'and', filters: [{ id: A.id }, { id: 'explicit.stat_x' }] }]);
});

test('"qualquer um": um grupo count mínimo 1', () => {
  assert.deepEqual(inner({ mode: 'any', mods: { [k1]: 0, [k3]: 5 } }).stats, [
    { type: 'count', value: { min: 1 }, filters: [{ id: A.id }, { id: B.id, value: { min: 5 } }, { id: C.id, value: { min: 5 } }] },
  ]);
});

test('"pelo menos N": count com N, limitado de 1 ao número de mods', () => {
  const mods = { [k1]: 0, [k3]: 0, [k4]: 0 };
  assert.deepEqual(inner({ mode: 'atleast', needN: 2, mods }).stats[0].value, { min: 2 });
  assert.deepEqual(inner({ mode: 'atleast', needN: 9, mods }).stats[0].value, { min: 3 });
  assert.deepEqual(inner({ mode: 'atleast', needN: 0, mods }).stats[0].value, { min: 1 });
  assert.equal(inner({ mode: 'atleast', needN: 2, mods }).stats[0].filters.length, 4);
});

test('indesejados viram not; sem id vai para skipped (desejado ou indesejado)', () => {
  const r = q({ mods: { [k1]: 0, [k5]: 0 }, avoid: [k2, k3, k5 + '?', k1] });
  assert.deepEqual(r.query.query.stats, [
    { type: 'and', filters: [{ id: A.id }] },
    { type: 'not', filters: [{ id: N.id }, { id: B.id }, { id: C.id }] },
  ]);
  assert.deepEqual(r.skipped, [k5]);
  assert.deepEqual(q({ avoid: [k5] }).skipped, [k5]);
});

test('mod que não rola no tipo escolhido fica fora', () => {
  const abyssOnly = lines.find((l) => l.subs.length === 1 && l.subs[0] === 'abyss').key;
  const m = new Map([[abyssOnly, [A]]]);
  assert.equal(buildModTradeQuery('tablet', sel({ bases: ['Breach Tablet'], mods: { [abyssOnly]: 0 } }), { data: tablet, stats: m }).query.query.stats, undefined);
});

test('base: ilvl mínimo, preço, status e URL', () => {
  const rings = load('rings');
  const r = buildModTradeQuery('base', sel({ cls: 'rings', minItemLevel: 82 }), { data: rings, stats: new Map(), league: 'Rise of the Abyssal', status: 'online', price: { currency: 'divine', min: 1, max: 0 } });
  assert.deepEqual(r.query.query.filters.type_filters.filters, { category: { option: 'accessory.ring' }, ilvl: { min: 82 } });
  assert.deepEqual(r.query.query.filters.trade_filters, { filters: { price: { option: 'divine', min: 1 } } });
  assert.deepEqual(r.query.query.status, { option: 'online' });
  assert.ok(r.url.startsWith(TRADE_SEARCH_BASE + 'Rise%20of%20the%20Abyssal?q='));
  assert.doesNotMatch(r.url, /[\s{}"]/);
  assert.equal(buildModTradeUrl('', r.query), TRADE_SEARCH_BASE + 'Standard?q=' + encodeURIComponent(JSON.stringify(r.query)));
});

test('ids por tipo de tábua: Supervisor tem o seu, as outras o comum, sem tipo os dois', () => {
  const shrines = 'Map contains # additional Shrines';
  const m = matchModStats(modDefs(tablet), [{ id: 'explicit', entries: [] }], MOD_TRADE_OVERRIDES.tablet);
  const all = m.ids.get(shrines);
  assert.deepEqual(statsForTypes(all, ['Overseer Tablet']).map((s) => s.id), ['explicit.stat_3042527515']);
  assert.deepEqual(statsForTypes(all, ['Ritual Tablet']).map((s) => s.id), ['explicit.stat_1468737867']);
  assert.equal(statsForTypes(all, []).length, 2);
  assert.equal(statsForTypes(all, ['Overseer Tablet', 'Ritual Tablet']).length, 2);
  const one = buildModTradeQuery('tablet', sel({ bases: ['Overseer Tablet'], mods: { [shrines]: 0 } }), { data: tablet, stats: m.ids });
  assert.deepEqual(one.query.query.stats, [{ type: 'and', filters: [{ id: 'explicit.stat_3042527515' }] }]);
});

test('casamento: só texto exato ou oposto, nunca a forma solta', () => {
  const groups = [
    {
      id: 'explicit',
      entries: [
        { id: 'explicit.stat_1', text: 'Map contains an additional Rare Chest' },
        { id: 'explicit.stat_2', text: 'Delirium Fog in Map dissipates #% faster' },
        { id: 'explicit.stat_3', text: '#% increased Experience gain in Map' },
      ],
    },
  ];
  const m = matchModStats(modDefs(tablet), groups);
  assert.equal(m.ids.get('Map contains # additional Rare Chests'), undefined);
  assert.deepEqual(m.ids.get('Delirium Fog in Map dissipates #% slower'), [{ id: 'explicit.stat_2', neg: true }]);
  assert.deepEqual(m.ids.get('#% increased Experience gain in Map'), [{ id: 'explicit.stat_3', neg: false }]);
  assert.ok(m.missing.some((x) => x.id === 'Map contains # additional Rare Chests'));
});

// Real site data: TRADE_STATS_EN (api/trade2/data/stats JSON) or the app's cache.
const siteStats = (lang) => {
  const env = process.env[`TRADE_STATS_${lang.toUpperCase()}`];
  if (env) return JSON.parse(fs.readFileSync(env, 'utf8')).result;
  const cache = process.env.APPDATA && path.join(process.env.APPDATA, 'guia-do-exilado', 'price-data', `trade-data-${lang}.json`);
  return cache && fs.existsSync(cache) ? JSON.parse(fs.readFileSync(cache, 'utf8')).stats : null;
};
const site = siteStats('en');
if (site) {
  const known = new Set(site.flatMap((g) => g.entries.map((e) => e.id)));
  const report = [];
  for (const [kind, data] of [['tablet', tablet], ['relic', relic]]) {
    const m = matchModStats(modDefs(data), site, tradeOverrides(kind), TRADE_STAT_GROUP[kind]);
    test(`dados do site: toda linha de ${kind} acha id ou está em NO_TRADE`, () => {
      assert.deepEqual(m.missing.map((x) => x.id).filter((k) => !NO_TRADE[kind].has(k)), []);
    });
    test(`dados do site: ids da tabela de ${kind} existem no grupo ${TRADE_STAT_GROUP[kind]}`, () => {
      const group = new Set(site.find((g) => g.id === TRADE_STAT_GROUP[kind]).entries.map((e) => e.id));
      for (const list of Object.values(MOD_TRADE_OVERRIDES[kind])) for (const s of list) assert.ok(group.has(s.id), s.id);
    });
    test(`dados do site: NO_TRADE de ${kind} realmente não acha id`, () => {
      for (const k of NO_TRADE[kind]) assert.ok(!m.ids.has(k), k);
    });
    report.push(`${kind}: ${m.ids.size} com id, ${m.missing.length} sem`);
  }
  test('dados do site: bases de todas as classes, ids conhecidos e NO_TRADE certo', () => {
    let found = 0;
    let missing = 0;
    for (const cls of BASE_CLASS_IDS) {
      const m = matchModStats(modDefs(load(cls)), site, tradeOverrides('base', cls), TRADE_STAT_GROUP.base);
      for (const list of m.ids.values()) for (const s of list) assert.ok(known.has(s.id), `${cls}: ${s.id}`);
      const odd = m.missing.map((x) => x.id).filter((k) => !NO_TRADE.base.has(k));
      assert.deepEqual(odd, [], cls);
      found += m.ids.size;
      missing += m.missing.length;
    }
    report.push(`bases: ${found} com id, ${missing} sem`);
  });
  const sitePt = siteStats('pt');
  if (sitePt) {
    test('dados do site em português: os ids das tábuas existem no site br', () => {
      const br = new Set(sitePt.flatMap((g) => g.entries.map((e) => e.id)));
      const m = matchModStats(modDefs(tablet), site, MOD_TRADE_OVERRIDES.tablet);
      const absent = [...m.ids.values()].flat().filter((s) => !br.has(s.id)).map((s) => s.id);
      assert.deepEqual(absent, []);
    });
  }
  console.log('(' + report.join('; ') + ')');
} else {
  console.log('(pulado: sem dados do site em cache, conferência das linhas reais não rodou)');
}

if (errors) {
  console.log(`\n${errors} de ${checked} testes falharam.`);
  process.exit(1);
}
console.log(`mod trade: ${checked} testes OK`);
