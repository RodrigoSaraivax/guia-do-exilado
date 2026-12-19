// Usage: npm run icons (already downloaded icons are not requested again)
import fs from 'node:fs';
import path from 'node:path';
import { downloadImage } from './lib/safe-download.mjs';

const root = path.resolve(import.meta.dirname, '..');
const outDir = path.join(root, 'renderer', 'public', 'icons', 'ninja');
const UA = 'Mozilla/5.0 (compatible; guia-do-exilado-import; +https://github.com/zahduk/guia-do-exilado)';
const KINDS = ['Currency', 'Fragments', 'Runes', 'SoulCores', 'Essences', 'Idols', 'UncutGems', 'LineageSupportGems', 'Abyss', 'Ritual', 'Expedition', 'Delirium', 'Breach', 'Verisium'];
const IMAGE_HOSTS = ['web.poecdn.com', 'cdn.poe2db.tw'];
const img = (url) => downloadImage(url, { hosts: IMAGE_HOSTS, headers: { 'User-Agent': UA } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = async (url) => {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res;
};

fs.mkdirSync(outDir, { recursive: true });
const state = await (await get('https://poe.ninja/poe2/api/data/index-state')).json();
// No silent fallback: icons and names would come from the wrong league.
const league = process.argv.includes('--standard') ? 'Standard' : (state.economyLeagues ?? []).find((l) => !l.hardcore && l.name !== 'Standard')?.name;
if (!league) throw new Error('poe.ninja did not list the current league (index-state changed?). icons.json was not touched; use --standard to force Standard.');
console.log('liga:', league);

const iconsFile = path.join(root, 'renderer', 'public', 'data', 'icons.json');
// A category that fails this time keeps the previous run's entries.
let previous = {};
try {
  previous = JSON.parse(fs.readFileSync(iconsFile, 'utf8')).names ?? {};
} catch {
  /* first run */
}
const names = {};
const jobs = [];
const failedKinds = [];
for (const kind of KINDS) {
  try {
    const j = await (await get(`https://poe.ninja/poe2/api/economy/exchange/current/overview?league=${encodeURIComponent(league)}&type=${kind}`)).json();
    for (const it of j.items ?? []) {
      // A path without the leading "/" would turn into another host.
      if (typeof it.image !== 'string' || !it.image.startsWith('/')) continue;
      const file = `${kind.toLowerCase()}-${it.id}.png`.replace(/[^a-z0-9._-]/g, '_');
      names[it.name.toLowerCase()] = 'icons/ninja/' + file;
      jobs.push({ url: 'https://web.poecdn.com' + it.image, file });
    }
    console.log(kind, (j.items ?? []).length);
  } catch (e) {
    console.log('ERRO', kind, e.message);
    failedKinds.push(kind);
  }
  await sleep(400);
}

if (failedKinds.length === KINDS.length) throw new Error('poe.ninja: no category answered. icons.json was not touched.');

let done = 0;
let fresh = 0;
const queue = [...jobs];
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const dest = path.join(outDir, job.file);
      if (!fs.existsSync(dest) || fs.statSync(dest).size < 100) {
        try {
          fs.writeFileSync(dest, await img(job.url));
          fresh++;
        } catch (e) {
          console.log('ERRO', job.file, e.message);
          for (const [n, f] of Object.entries(names)) if (f.endsWith(job.file)) delete names[n];
        }
      }
      done++;
    }
  }),
);

const miscDir = path.join(root, 'renderer', 'public', 'icons', 'misc');
fs.mkdirSync(miscDir, { recursive: true });
// Not listed on poe.ninja: PoE2DB images (folder under Art/2DItems/Currency).
const EXTRA = {
  'expansive alloy': 'Expedition2/StandardVerisium',
  'cyclonic alloy': 'Expedition2/ImbuedVerisium',
  'sovereign alloy': 'Expedition2/Alloy1',
  'omen of sinistral alchemy': 'Omens/VoodooOmens1Green',
  'omen of dextral alchemy': 'Omens/VoodooOmens2Green',
  'omen of sinistral coronation': 'Omens/VoodooOmens1Red',
  'omen of dextral coronation': 'Omens/VoodooOmens2Red',
  'omen of greater annulment': 'Omens/VoodooOmens1Purple',
};
for (const [n, p] of Object.entries(EXTRA)) {
  if (names[n]) continue;
  const f = p.split('/').pop();
  const dest = path.join(miscDir, f + '.webp');
  if (!fs.existsSync(dest) || fs.statSync(dest).size < 100) fs.writeFileSync(dest, await img(`https://cdn.poe2db.tw/image/Art/2DItems/Currency/${p}.webp`));
  names[n] = `icons/misc/${f}.webp`;
}

const merged = { ...previous, ...names };
fs.writeFileSync(iconsFile, JSON.stringify({ league, generated: new Date().toISOString().slice(0, 10), names: merged }));
if (failedKinds.length) {
  console.log('ATENÇÃO: categorias com erro (ficaram os ícones da execução anterior):', failedKinds.join(', '));
  process.exitCode = 1;
}
const total = fs.readdirSync(outDir).reduce((s, f) => s + fs.statSync(path.join(outDir, f)).size, 0);
console.log(`${Object.keys(merged).length} nomes, ${done} arquivos (${fresh} novos), ${(total / 1048576).toFixed(1)} MB em renderer/public/icons/ninja`);
