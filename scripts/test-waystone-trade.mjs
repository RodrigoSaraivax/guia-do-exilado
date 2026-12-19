// Usage: npm run test:trade
// Optional: TRADE_STATS_EN=<api/trade2/data/stats JSON> and WAYSTONE_RESEARCH=<waystone-mods.json> to check every mod against fresh site data.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// The app imports TypeScript files without extension.
registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});

const { DELIRIOUS_STAT, TRADE_SEARCH_BASE, buildWaystoneTradeQuery, buildWaystoneTradeUrl, matchWaystoneStats, statKey, tradeIdsFor } =
  await import('../renderer/src/web/map-check/waystone-trade.ts');

let errors = 0;
let checked = 0;
const test = (name, fn) => {
  checked++;
  try {
    fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${String(err.message).split('\n').join('\n  ')}`);
  }
};

const decode = (url) => {
  const [path, qs] = url.slice(TRADE_SEARCH_BASE.length).split('?q=');
  return { league: decodeURIComponent(path), q: JSON.parse(decodeURIComponent(qs)) };
};
const filtersOf = (o) => decode(buildWaystoneTradeUrl('Standard', o)).q.query.filters;
const statsOf = (o) => decode(buildWaystoneTradeUrl('Standard', o)).q.query.stats;

test('sem filtros: só status, categoria e ordenação', () => {
  const { league, q } = decode(buildWaystoneTradeUrl('Standard'));
  assert.equal(league, 'Standard');
  assert.deepEqual(q, {
    query: { status: { option: 'securable' }, filters: { type_filters: { disabled: false, filters: { category: { option: 'map.waystone' } } } } },
    sort: { price: 'asc' },
  });
});

test('JSON compacto e com URL-encode', () => {
  const url = buildWaystoneTradeUrl('Standard', { tierMin: 15 });
  assert.doesNotMatch(url, /[\s{}"]/);
  assert.ok(!decodeURIComponent(url.split('?q=')[1]).includes(' '));
});

test('só tier: min > 1 e max < 16', () => {
  assert.deepEqual(filtersOf({ tierMin: 15, tierMax: 16 }).map_filters, { disabled: false, filters: { map_tier: { min: 15 } } });
  assert.deepEqual(filtersOf({ tierMin: 1, tierMax: 10 }).map_filters.filters, { map_tier: { max: 10 } });
  assert.equal(filtersOf({ tierMin: 1, tierMax: 16 }).map_filters, undefined);
});

test('propriedades só com valor > 0', () => {
  assert.deepEqual(filtersOf({ itemRarity: 30, packSize: 0, dropChance: 200 }).map_filters.filters, { map_iir: { min: 30 }, map_bonus: { min: 200 } });
});

test('monster rarity e effectiveness viram filtros do site', () => {
  assert.deepEqual(filtersOf({ monsterRarity: 45, effectiveness: 65 }).map_filters.filters, { map_rare_monsters: { min: 45 }, map_magic_monsters: { min: 65 } });
});

// Ids and labels of the site's "Endgame Filters" (api/trade2/data/filters, checked against real listings on 17/12/2026).
test('cada propriedade vai para o filtro certo do site', () => {
  assert.deepEqual(filtersOf({ itemRarity: 1, packSize: 2, dropChance: 3, monsterRarity: 4, effectiveness: 5, revivesMin: 1, revivesMax: 3 }).map_filters.filters, {
    map_iir: { min: 1 }, // Item Rarity
    map_packsize: { min: 2 }, // Pack Size
    map_bonus: { min: 3 }, // Waystone Drop Chance
    map_rare_monsters: { min: 4 }, // Monster Rarity
    map_magic_monsters: { min: 5 }, // Monster Effectiveness
    map_revives: { min: 1, max: 3 }, // Revives Available
  });
});

test('revives: máximo 0 vale; mínimo 0 e valor inválido ficam de fora', () => {
  assert.deepEqual(filtersOf({ revivesMax: 0 }).map_filters.filters, { map_revives: { max: 0 } });
  assert.equal(filtersOf({ revivesMin: 0 }).map_filters, undefined);
  assert.equal(filtersOf({ revivesMax: -1, revivesMin: Number.NaN }).map_filters, undefined);
});

test('desejados: "todos" vira grupo and', () => {
  assert.deepEqual(statsOf({ want: ['explicit.stat_1', 'explicit.stat_2'], wantMode: 'all' }), [
    { type: 'and', filters: [{ id: 'explicit.stat_1' }, { id: 'explicit.stat_2' }] },
  ]);
});

test('desejados: "qualquer um" vira grupo count com min 1', () => {
  assert.deepEqual(statsOf({ want: ['explicit.stat_1', 'explicit.stat_2'], wantMode: 'any' }), [
    { type: 'count', value: { min: 1 }, filters: [{ id: 'explicit.stat_1' }, { id: 'explicit.stat_2' }] },
  ]);
});

test('indesejados viram grupo not (sem repetidos)', () => {
  assert.deepEqual(statsOf({ avoid: ['explicit.stat_9', 'explicit.stat_8', 'explicit.stat_9'] }), [
    { type: 'not', filters: [{ id: 'explicit.stat_9' }, { id: 'explicit.stat_8' }] },
  ]);
});

test('delírio: sim vira grupo and, não vai para o grupo not, qualquer não filtra', () => {
  assert.deepEqual(statsOf({ delirious: 'yes' }), [{ type: 'and', filters: [{ id: DELIRIOUS_STAT }] }]);
  assert.deepEqual(statsOf({ delirious: 'no', avoid: ['explicit.stat_Y'] }), [{ type: 'not', filters: [{ id: 'explicit.stat_Y' }, { id: DELIRIOUS_STAT }] }]);
  assert.equal(statsOf({ delirious: 'any' }), undefined);
});

test('corrompido, não corrompido e ambos', () => {
  assert.deepEqual(filtersOf({ corrupted: 'yes' }).misc_filters, { disabled: false, filters: { corrupted: { option: 'true' } } });
  assert.equal(filtersOf({ corrupted: 'no' }).misc_filters.filters.corrupted.option, 'false');
  assert.equal(filtersOf({ corrupted: 'any' }).misc_filters, undefined);
});

test('sanctified entra nos misc_filters junto com corrompido', () => {
  assert.deepEqual(filtersOf({ corrupted: 'no', sanctified: 'yes' }).misc_filters.filters, {
    corrupted: { option: 'false' },
    sanctified: { option: 'true' },
  });
});

test('qualquer moeda do site no preço', () => {
  assert.deepEqual(filtersOf({ price: { currency: 'chaos', max: 30 } }).trade_filters.filters.price, { option: 'chaos', max: 30 });
});

test('raridade entra no type_filters', () => {
  assert.deepEqual(filtersOf({ rarity: 'rare' }).type_filters.filters, { category: { option: 'map.waystone' }, rarity: { option: 'rare' } });
  assert.equal(filtersOf({ rarity: 'any' }).type_filters.filters.rarity, undefined);
});

test('preço: moeda com mínimo e máximo; sem valores, fica de fora', () => {
  assert.deepEqual(filtersOf({ price: { currency: 'divine', min: 1, max: 5 } }).trade_filters, { filters: { price: { option: 'divine', min: 1, max: 5 } } });
  assert.deepEqual(filtersOf({ price: { currency: 'exalted', max: 20 } }).trade_filters.filters.price, { option: 'exalted', max: 20 });
  assert.equal(filtersOf({ price: { currency: 'divine' } }).trade_filters, undefined);
});

test('anúncios: status escolhido', () => {
  assert.deepEqual(decode(buildWaystoneTradeUrl('Standard', { status: 'online' })).q.query.status, { option: 'online' });
});

test('liga com espaço no nome', () => {
  const url = buildWaystoneTradeUrl('Rise of the Abyssal', { tierMin: 15 });
  assert.ok(url.startsWith(TRADE_SEARCH_BASE + 'Rise%20of%20the%20Abyssal?q='));
  assert.equal(decode(url).league, 'Rise of the Abyssal');
  assert.equal(decode(buildWaystoneTradeUrl('  ')).league, 'Standard');
});

test('exemplo completo da especificação', () => {
  const q = buildWaystoneTradeQuery({
    tierMin: 15,
    tierMax: 16,
    rarity: 'rare',
    corrupted: 'no',
    itemRarity: 30,
    packSize: 20,
    dropChance: 200,
    want: ['explicit.stat_X'],
    wantMode: 'any',
    avoid: ['explicit.stat_Y'],
    price: { currency: 'divine', min: 1, max: 5 },
  });
  assert.deepEqual(q, {
    query: {
      status: { option: 'securable' },
      filters: {
        type_filters: { disabled: false, filters: { category: { option: 'map.waystone' }, rarity: { option: 'rare' } } },
        map_filters: { disabled: false, filters: { map_tier: { min: 15 }, map_iir: { min: 30 }, map_packsize: { min: 20 }, map_bonus: { min: 200 } } },
        misc_filters: { disabled: false, filters: { corrupted: { option: 'false' } } },
        trade_filters: { filters: { price: { option: 'divine', min: 1, max: 5 } } },
      },
      stats: [
        { type: 'count', value: { min: 1 }, filters: [{ id: 'explicit.stat_X' }] },
        { type: 'not', filters: [{ id: 'explicit.stat_Y' }] },
      ],
    },
    sort: { price: 'asc' },
  });
});

const groups = [
  {
    id: 'explicit',
    entries: [
      { id: 'explicit.stat_pack', text: '#% increased Pack size' },
      { id: 'explicit.stat_fire', text: 'Monsters deal #% of Damage as Extra Fire' },
      { id: 'explicit.stat_armour', text: 'Monsters are Armoured' },
      { id: 'explicit.stat_crit', text: 'Monsters have #% increased Critical Hit Chance' },
      { id: 'explicit.stat_critdmg', text: 'Monsters have +#% Critical Damage Bonus' },
      { id: 'explicit.stat_cdr', text: 'Players have #% more Cooldown Recovery Rate' },
    ],
  },
  { id: 'enchant', entries: [{ id: DELIRIOUS_STAT, text: 'Players in Area are #% Delirious' }] },
];

test('normaliza números, "+" e "%" como o site', () => {
  assert.equal(statKey('Monsters have +38% Critical Damage Bonus'), statKey('Monsters have +#% Critical Damage Bonus'));
  assert.equal(statKey('# increased Pack size'), '# increased pack size');
});

test('associa os mods do Guia aos ids e lista os que faltam', () => {
  const m = matchWaystoneStats(
    [
      { id: '005', patterns: [['# increased Pack size']] },
      { id: 'fire', patterns: [['monsters deal # of damage as extra fire']] },
      { id: 'armour', patterns: [['Monsters are Armoured']] },
      { id: 'crit', patterns: [['monsters have # increased critical hit chance', 'monsters have # critical damage bonus']] },
      { id: 'cdr', patterns: [['Players have # less Cooldown Recovery Rate']] },
      { id: 'nope', patterns: [['Area is haunted by ghosts']] },
      { id: 'rarity', patterns: [], prop: 'rarity' },
    ],
    groups,
  );
  assert.deepEqual(m.ids.get('005'), [['explicit.stat_pack']]);
  assert.deepEqual(m.ids.get('fire'), [['explicit.stat_fire']]);
  assert.deepEqual(m.ids.get('armour'), [['explicit.stat_armour']]);
  assert.deepEqual(m.ids.get('crit'), [['explicit.stat_crit', 'explicit.stat_critdmg']]);
  assert.deepEqual(m.ids.get('cdr'), [['explicit.stat_cdr']]); // "less" in the game, "more" (negative) on the site
  assert.deepEqual(
    m.missing.map((x) => x.id),
    ['nope'],
  );
  assert.deepEqual(tradeIdsFor(['crit', 'nope'], m, 'want'), { ids: ['explicit.stat_crit'], missing: ['nope'] });
  assert.deepEqual(tradeIdsFor(['crit'], m, 'avoid').ids, ['explicit.stat_crit', 'explicit.stat_critdmg']);
});

test('singular do site, forma oposta e grupo desecrated para os mods abissais', () => {
  const g = [
    {
      id: 'explicit',
      entries: [
        { id: 'explicit.stat_q', text: 'Area contains an additional Incubator Queen' },
        { id: 'explicit.stat_v', text: 'Monsters inflict # Grasping Vine on Hit' },
        { id: 'explicit.stat_fire', text: 'Monsters deal #% of Damage as Extra Fire' },
        { id: 'explicit.stat_pits', text: 'Abyss Pits in Area are twice as likely to have Rewards' },
      ],
    },
    {
      id: 'desecrated',
      entries: [
        { id: 'desecrated.stat_q', text: 'Area contains an additional Incubator Queen' },
        { id: 'desecrated.stat_fire', text: 'Monsters deal #% of Damage as Extra Fire' },
        { id: 'desecrated.stat_pits', text: 'Abyss Pits in Area are twice as likely to have Rewards' },
      ],
    },
  ];
  const m = matchWaystoneStats(
    [
      { id: 'queen', type: 'abyss', patterns: [['Area contains # additional Incubator Queens']] },
      { id: 'vines', type: 'abyss', patterns: [['Monsters inflict # Grasping Vines on Hit']] },
      { id: 'pits', type: 'abyss', patterns: [['Abyss Pits in Area always have Rewards']] },
      { id: 'fire', type: 'monsters', patterns: [['Monsters deal # of Damage as Extra Fire']] },
    ],
    g,
  );
  assert.deepEqual(m.missing, []);
  assert.deepEqual(m.ids.get('queen'), [['desecrated.stat_q']]);
  assert.deepEqual(m.ids.get('vines'), [['explicit.stat_v']]); // not in the desecrated list: falls back to explicit
  assert.deepEqual(m.ids.get('pits'), [['desecrated.stat_pits']]);
  assert.deepEqual(m.ids.get('fire'), [['explicit.stat_fire']]);
});

test('variante com linhas de grupos diferentes não vale', () => {
  const g = [
    { id: 'explicit', entries: [{ id: 'explicit.stat_a', text: 'Line A' }] },
    { id: 'desecrated', entries: [{ id: 'desecrated.stat_b', text: 'Line B' }] },
  ];
  assert.deepEqual(matchWaystoneStats([{ id: 'x', patterns: [['Line A', 'Line B']] }], g).missing.map((x) => x.id), ['x']);
});

// Every current waystone mod against the real site data (fresh file or the app's cache).
const root = path.resolve(import.meta.dirname, '..');
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const appCache = process.env.APPDATA && path.join(process.env.APPDATA, 'guia-do-exilado', 'price-data', 'trade-data-en.json');
const siteStats = process.env.TRADE_STATS_EN ? readJson(process.env.TRADE_STATS_EN).result : appCache && fs.existsSync(appCache) ? readJson(appCache).stats : null;
if (siteStats) {
  const { CURRENT_WAYSTONE_MODS } = await import('../renderer/src/web/map-check/map-mods-pt.ts');
  const mapMods = readJson(path.join(root, 'renderer', 'public', 'data', 'map-mods.json')).mods;
  const research = process.env.WAYSTONE_RESEARCH ? readJson(process.env.WAYSTONE_RESEARCH) : [];
  // Rows with no visible text ("of Union") only carry hidden reward stats: nothing to search.
  const defs = [
    ...mapMods.filter((m) => CURRENT_WAYSTONE_MODS.has(m.id)),
    ...research
      .filter((r) => !/no visible text/i.test(r.text))
      .map((r, i) => ({ id: `research ${i}: ${r.text}`, type: r.affix.startsWith('desecrated') ? 'abyss' : r.affix, patterns: [r.text.split('\n')] })),
  ];
  const m = matchWaystoneStats(defs, siteStats);

  test(`dados do site: todos os ${defs.length} mods de waystone acham um id`, () => {
    assert.ok(defs.length >= 49, `só ${defs.length} mods`);
    assert.deepEqual(m.missing, []);
  });

  test('dados do site: mod abissal pede o id desecrated, mod comum o explicit', () => {
    for (const d of defs) {
      const want = tradeIdsFor([d.id], m, 'want').ids[0];
      const group = d.type === 'abyss' ? 'desecrated' : 'explicit';
      assert.ok(want.startsWith(group + '.'), `${d.id}: ${want}`);
    }
  });

  test('dados do site: consulta montada com todos os mods continua válida', () => {
    const ids = defs.map((d) => d.id);
    const q = buildWaystoneTradeQuery({ want: tradeIdsFor(ids, m, 'want').ids, wantMode: 'all', avoid: tradeIdsFor(ids, m, 'avoid').ids });
    const known = new Set(siteStats.flatMap((g) => g.entries.map((e) => e.id)));
    for (const group of q.query.stats) for (const f of group.filters) assert.ok(known.has(f.id), f.id);
  });
} else {
  console.log('(sem dados do site: conferência dos mods reais pulada)');
}

if (errors) {
  console.log(`\n${errors} de ${checked} testes falharam.`);
  process.exit(1);
}
console.log(`waystone trade: ${checked} testes OK`);
