// Usage: npm run test:unique-search (runs the Upgrader "only this unique" block from trader_bridge.lua with the PoB2 installed on this PC)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { LuaHost } = require('../main/src/pob/lua-host.cjs');
const discovery = require('../main/src/pob/pob-discovery.cjs');

const root = path.resolve(import.meta.dirname, '..');
const LUA_GLOBALSINDEX = -10002;
const found = process.env.POB2_PATH || discovery.detectCommonPobInstallation?.();
const pobPath = typeof found === 'string' ? found : found?.path;
if (!pobPath) {
  console.log('PoB2 não encontrado: teste da busca por único pulado (defina POB2_PATH).');
  process.exit(0);
}

const bridge = fs.readFileSync(path.join(root, 'main', 'src', 'pob', 'lua', 'trader_bridge.lua'), 'utf8');
const block = /-- unique search: begin([\s\S]*?)-- unique search: end/.exec(bridge)?.[1];
if (!block) {
  console.error('ERRO: bloco "unique search" não achado em trader_bridge.lua');
  process.exit(1);
}

// Each case prints rarity|name|type of the query built the same way generate_query does.
const chunk = `${block}
local unique = { rarity = "UNIQUE", title = "Adonia's Ego", baseName = "Siphoning Wand" }
local rare = { rarity = "RARE", title = "Doom Song", baseName = "Siphoning Wand" }
local function run(flag, item)
  local target = unique_search_target(flag, item)
  local q = { status = { option = "securable" } }
  apply_unique_target(q, target)
  return search_rarity(target) .. "|" .. tostring(q.name) .. "|" .. tostring(q.type)
end
TEST_OUT = table.concat({
  run(true, unique),
  run(false, unique),
  run(nil, unique),
  run(true, rare),
  run(true, nil),
  run(true, { rarity = "UNIQUE", title = "", baseName = "Siphoning Wand" }),
  run(true, { rarity = "UNIQUE", title = "Adonia's Ego" }),
}, ";")
`;

const host = new LuaHost(pobPath);
host.api.luaL_openlibs(host.L);
host._dostring(chunk, 'unique-search-test');
host.api.lua_getfield(host.L, LUA_GLOBALSINDEX, 'TEST_OUT');
const got = host._readLuaString(-1).split(';');
host.close();

const want = [
  "unique|Adonia's Ego|Siphoning Wand",
  'nonunique|nil|nil',
  'nonunique|nil|nil',
  'nonunique|nil|nil',
  'nonunique|nil|nil',
  'nonunique|nil|nil',
  "unique|Adonia's Ego|nil",
];
let errors = 0;
want.forEach((w, i) => {
  if (got[i] !== w) {
    errors++;
    console.error(`ERRO: caso ${i + 1}\n  veio:     ${got[i]}\n  esperado: ${w}`);
  }
});
if (errors) process.exit(1);
console.log(`busca por único do Upgrader: ${want.length} conferências OK`);
