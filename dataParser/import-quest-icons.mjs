// Usage: npm run icons:quest
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dataDir = path.join(root, 'renderer', 'public', 'data');
const questDir = path.join(root, 'renderer', 'public', 'icons', 'quest');
const namesFile = path.join(dataDir, 'names-pt.json');
const listFile = path.join(dataDir, 'item-icons.json');
const UA = 'Mozilla/5.0 (compatible; guia-do-exilado-import; +https://github.com/zahduk/guia-do-exilado)';
const ART = /^https:\/\/cdn\.poe2db\.tw\/image\/Art\/2DItems\/[^"'\s)]+\.webp$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(questDir, { recursive: true });

// Same rule as itemSlug in renderer/src/web/background/item-icons.ts.
const slug = (n) => n.replace(/['’]/g, '').replace(/[^A-Za-z0-9-]+/g, '_').replace(/^_|_$/g, '');
const readJson = (...p) => JSON.parse(fs.readFileSync(path.join(dataDir, ...p), 'utf8'));
const get = async (url) => {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
};

const rewardNames = (items) =>
  String(items ?? '')
    .split(',')
    .map((p) =>
      p
        .trim()
        .replace(/\(Level \d+\)|Level \d+|\(Tier \d+\)|\bx\d+\b/gi, '')
        .replace(/^\d+\s+/, '')
        .trim(),
    )
    .filter(Boolean);
// Generic rewards and permanent stats keep the drawn icon.
const NO_ART = /^\+|\[|Passive|Respec|Resistance|^Weapons?$|^Flasks?$|^Ring$|^Waystone$/i;

const guide = readJson('guide.json');
const bonuses = readJson('campaign-bonuses.json').bonuses;
const quests = readJson('quests.json').quests;

const wanted = new Map();
const want = (name, art) => {
  if (name && !NO_ART.test(name) && !wanted.get(name)) wanted.set(name, art);
};
for (const b of bonuses) for (const it of b.items ?? []) want(it.item);
for (const a of guide.acts)
  for (const s of a.steps) {
    for (const r of s.rewards ?? []) rewardNames(r.items).forEach((n) => want(n));
    for (const o of s.optionals ?? []) {
      if (typeof o === 'string') continue;
      rewardNames(o.items).forEach((n) => want(n));
      rewardNames(o.reward?.items).forEach((n) => want(n));
    }
  }
for (const q of quests) rewardNames(q.reward).forEach((n) => want(n));
for (const r of readJson('league-rewards.json').rewards) {
  rewardNames(r.items).forEach((n) => want(n));
  want(r.art);
}

const texts = ['guide.json', 'campaign-bonuses.json', 'en/guide.json', 'en/campaign-bonuses.json']
  .map((f) => fs.readFileSync(path.join(dataDir, f), 'utf8'))
  .join('\n');
const list = await (await get('https://poe2db.tw/us/Quest_Items')).text();
const entry = /href="([^"]+)"><img[^>]*src="(https:\/\/cdn\.poe2db\.tw\/image\/Art\/2DItems\/[^"]+\.webp)"[\s\S]*?href="\1">([^<]+)<\/a>/g;
for (const m of list.matchAll(entry)) {
  const name = m[3].trim();
  if (texts.includes(name) || wanted.has(name)) want(name, m[2]);
}
await sleep(1200);

const names = JSON.parse(fs.readFileSync(namesFile, 'utf8'));
names.items ??= {};
console.log(`${wanted.size} itens da campanha`);

const withArt = [];
const failed = [];
let namesAdded = 0;
for (const [name, known] of wanted) {
  const s = slug(name);
  const dest = path.join(questDir, s + '.webp');
  try {
    if (!fs.existsSync(dest) || fs.statSync(dest).size < 100) {
      let art = known;
      if (!art) {
        const html = await (await get(`https://poe2db.tw/us/${s}`)).text();
        art = /property="og:image" content="([^"]+)"/.exec(html)?.[1];
        await sleep(1200);
      }
      if (!art || !ART.test(art)) throw new Error('sem imagem');
      fs.writeFileSync(dest, Buffer.from(await (await get(art)).arrayBuffer()));
      console.log('ok  ', name, '->', art.split('/').slice(-2).join('/'));
      await sleep(1200);
    }
    withArt.push(name);
    if (!names.items[name]) {
      const html = await (await get(`https://poe2db.tw/pt/${s}`)).text();
      const pt = /<title>([^<]+?) - PoE2DB/.exec(html)?.[1]?.trim();
      if (pt && pt !== name) {
        names.items[name] = pt;
        namesAdded++;
        console.log('pt  ', name, '->', pt);
      }
      await sleep(1200);
    }
  } catch (e) {
    failed.push(name);
    console.log('FALHOU', name, e.message);
  }
}
if (namesAdded) fs.writeFileSync(namesFile, JSON.stringify(names, null, 1) + '\n');
const out = { _source: 'Imagens dos itens da campanha (poe2db.tw), em icons/quest/. Gerado por dataParser/import-quest-icons.mjs.', items: withArt.sort() };
fs.writeFileSync(listFile, JSON.stringify(out, null, 1) + '\n');
console.log(`${withArt.length} com imagem; ${namesAdded} nomes em português novos; sem imagem: ${failed.join(', ') || 'nenhum'}`);
