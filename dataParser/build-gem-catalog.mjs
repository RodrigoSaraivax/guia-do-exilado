// Usage: npm run gems:catalog (reads Data/Gems.lua of the Path of Building PoE2 installed on this PC; set POB2_PATH to pick the folder)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pob2Data = require('../main/src/pob/pob2-data.cjs');
const discovery = require('../main/src/pob/pob-discovery.cjs');

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'renderer', 'public', 'data', 'gem-catalog.json');

const found = process.env.POB2_PATH || discovery.detectCommonPobInstallation?.();
const pobPath = typeof found === 'string' ? found : found?.path;
if (!pobPath) {
  console.error('Path of Building (PoE2) not found. Set POB2_PATH.');
  process.exit(1);
}
const reply = pob2Data.gemsInfo(pobPath);
if (!reply.ok) {
  console.error('Could not read Gems.lua:', reply.error || reply);
  process.exit(1);
}

// Mobalytics names gems by slug ("rage-i"), Maxroll by game id ("Metadata/Items/Gems/SkillGemIceShot").
const slugOf = (name) =>
  name
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

// Gems PoB no longer lists stay: older builds and guides still name them.
const previous = fs.existsSync(out) ? (JSON.parse(fs.readFileSync(out, 'utf8')).gems ?? {}) : {};
const gems = {};
for (const [name, g] of Object.entries(reply.data).sort(([a], [b]) => a.localeCompare(b))) {
  if (!name || name.startsWith('[')) continue;
  gems[name] = { id: g.gameId || '', slug: slugOf(name), color: g.color || 'white', support: Boolean(g.support) };
}
for (const [name, g] of Object.entries(previous)) if (!gems[name]) gems[name] = g;
const sorted = Object.fromEntries(Object.entries(gems).sort(([a], [b]) => a.localeCompare(b)));

fs.writeFileSync(out, JSON.stringify({ _source: 'Path of Building PoE2, Data/Gems.lua', generated: new Date().toISOString().slice(0, 10), gems: sorted }) + '\n');
console.log(`gem-catalog.json: ${Object.keys(gems).length} gems`);
