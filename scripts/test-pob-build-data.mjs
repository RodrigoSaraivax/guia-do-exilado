// Usage: npm run test:pob-data
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const bd = require('../main/src/pob/pob-build-data.cjs');
const pob2 = require('../main/src/pob/pob2-data.cjs');

const root = path.resolve(import.meta.dirname, '..');
let errors = 0;
let checked = 0;
const ok = (cond, msg) => {
  checked++;
  if (!cond && ++errors <= 30) console.log('ERRO: ' + msg);
};
const same = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);

const xml = fs.readFileSync(path.join(root, 'scripts/fixtures/pob2-build-sintetica.xml'), 'utf8');
ok(bd.isPobXml(xml), 'reconhece o XML do PoB2');
ok(!bd.isPobXml('<html></html>'), 'recusa outro XML');

const sets = bd.parseSkillSets(xml);
same(sets.map((s) => [s.id, s.title, s.active, s.groups.length]), [[1, 'Early & mid', false, 1], [2, '', true, 2], [3, 'Empty', false, 0]], 'conjuntos');
const g1 = sets[0].groups[0];
same([g1.label, g1.enabled], ['Main', true], 'grupo 1');
same(g1.gems, [
  { name: 'Ice Shot', support: false, enabled: true, level: 20, quality: 20, gemId: 'Metadata/Items/Gems/SkillGemIceShot' },
  { name: 'Fork', support: true, enabled: false, level: 1, quality: 0, gemId: 'Metadata/Items/Gems/SupportGemFork' },
], 'gemas do grupo 1');
const g2 = sets[1].groups[0];
same(g2.slot, 'Weapon 1', 'slot do grupo');
same(g2.gems.map((g) => [g.name, g.support, g.level, g.quality]), [['Tornado Shot', false, 19, 0], ["Garukhan's Resolve", true, 1, 0], ['Rapid Attacks II', true, null, 0]], 'gemas do grupo 2 (nome com apóstrofo, sem gemId, "nil")');
same([sets[1].groups[1].enabled, sets[1].groups[1].source, sets[1].groups[1].gems.length], [false, 'Item:3:Some Unique', 0], 'grupo vazio vindo de item');

const legacy = '<PathOfBuilding2><Skills><Skill enabled="true"><Gem nameSpec="Fireball" skillId="FireballPlayer" level="5"/></Skill></Skills></PathOfBuilding2>';
same(bd.parseSkillSets(legacy).map((s) => [s.id, s.active, s.groups[0].gems[0].name]), [[1, true, 'Fireball']], 'build antiga sem SkillSet');
same(bd.parseSkillSets('<PathOfBuilding2></PathOfBuilding2>'), [], 'build sem gemas');

const specs = bd.parseTreeSpecs(xml);
same(specs, [
  { id: 1, title: 'Leveling', active: false, treeVersion: '0_4', classId: 2, ascendClassId: 1, nodes: [100, 200, 300] },
  { id: 2, title: '', active: true, treeVersion: '0_5', classId: 2, ascendClassId: 2, nodes: [100, 200, 300, 400, 500], set1: [400], str: [200, 500], int: [300] },
], 'árvores');
same(bd.parseTreeSpecs('<PathOfBuilding2/>'), [], 'build sem árvore');
const real = bd.parseTreeSpecs(fs.readFileSync(path.join(root, 'scripts/fixtures/follow/pob-zahduk.xml'), 'utf8')).find((s) => s.str);
same(real && [real.str.length, real.dex.length, real.int.length], [11, 6, 23], 'atributo escolhido nos pontos (AttributeOverride)');

same(bd.parseBuildMeta(xml), { className: 'Ranger', ascendClassName: 'Pathfinder', level: 90, targetVersion: '0_1' }, 'cabeçalho');
same(Object.keys(bd.parseBuildData(xml)), ['meta', 'skillSets', 'treeSpecs'], 'parseBuildData');

const lua = [
  'return {',
  '\t["Metadata/Items/Gems/SkillGemIceShot"] = {',
  '\t\tname = "Ice Shot",',
  '\t\tgameId = "Metadata/Items/Gem/SkillGemIceShot",',
  '\t\ttags = {',
  '\t\t\tdexterity = true,',
  '\t\t\tgrants_active_skill = true,',
  '\t\t\tattack = true,',
  '\t\t},',
  '\t\tgemType = "Attack",',
  '\t\treqStr = 0,',
  '\t\treqDex = 100,',
  '\t\treqInt = 0,',
  '\t\tTier = 9,',
  '\t\tnaturalMaxLevel = 20,',
  '\t},',
  '\t["Metadata/Items/Gems/SkillGemForkSupport"] = {',
  '\t\tname = "Fork",',
  '\t\ttags = {',
  '\t\t\tsupport = true,',
  '\t\t\tprojectile = true,',
  '\t\t},',
  '\t\tgemType = "Support",',
  '\t\tgemFamily = "Fork",',
  '\t\treqStr = 0,',
  '\t\treqDex = 0,',
  '\t\treqInt = 0,',
  '\t\tTier = 1,',
  '\t\tnaturalMaxLevel = 1,',
  '\t},',
  '}',
].join('\n');
const gems = pob2.parseGemsLua(lua);
same(gems['Ice Shot'], { support: false, attribute: 'dex', color: 'green', gemType: 'Attack', tags: ['attack'], tier: 9, maxLevel: 20, family: '', gameId: 'Metadata/Items/Gem/SkillGemIceShot' }, 'Gems.lua: gema de habilidade');
same([gems.Fork.support, gems.Fork.attribute, gems.Fork.color, gems.Fork.family], [true, 'none', 'white', 'Fork'], 'Gems.lua: gema de suporte');

// Installed PoB2 (optional): only counts are printed, never paths
const missing = pob2.treeJson('Z:/pasta-que-nao-existe');
same([missing.ok, missing.code], [false, 'POB2_MISSING'], 'sem PoB2: erro amigável');
const tree = pob2.treeJson('');
let installed = '';
if (tree.ok) {
  const t = tree.data;
  ok(Object.keys(t.nodes).length > 1000, 'árvore com nós');
  ok(t.constants.orbitRadii.length > 0 && t.constants.skillsPerOrbit.length === t.constants.orbitRadii.length, 'constantes das órbitas');
  ok(t.classes.every((c) => c.startNode && t.nodes[c.startNode]), 'cada classe tem o nó inicial');
  const n = Object.values(t.nodes).find((x) => x.group);
  ok(n && t.groups[n.group], 'grupo do nó existe (índice começando em 1)');
  const old = pob2.treeJson('', t.versions[t.versions.length - 1]);
  same(old.data.version, t.versions[t.versions.length - 1], 'versão pedida da árvore');
  const an = pob2.anointRecipes('');
  ok(an.ok && an.data.recipes.length >= 800, `receitas de unção (${an.data?.recipes.length})`);
  const emotions = new Set(an.data.recipes.flatMap((r) => r.recipe));
  same([...emotions].sort(), ['Contempt', 'Despair', 'Disgust', 'Envy', 'Fear', 'Ferocity', 'Greed', 'Guilt', 'Ire', 'Isolation', 'Melancholy', 'Paranoia', 'Suffering'], 'as 13 emoções das receitas');
  const gi = pob2.gemsInfo('');
  ok(gi.ok && Object.keys(gi.data).length > 500, 'gemas do PoB2');
  installed = ` PoB2: árvore ${t.version} (${t.versions.join(', ')}), ${an.data.recipes.length} receitas, ${Object.keys(gi.data).length} gemas.`;
} else {
  installed = ' PoB2 não instalado: parte do PoB2 pulada.';
}

if (errors) {
  console.log(`\n${errors} de ${checked} conferências falharam.`);
  process.exit(1);
}
console.log(`build do PoB2: ${checked} conferências OK.${installed}`);
