// Usage: npm run icons:gems (two list pages, then each picture once; files already saved are skipped)
import fs from 'node:fs';
import path from 'node:path';
import { downloadImage } from './lib/safe-download.mjs';

const root = path.resolve(import.meta.dirname, '..');
const gemDir = path.join(root, 'renderer', 'public', 'icons', 'gems');
const out = path.join(root, 'renderer', 'public', 'data', 'gem-icons.json');
const UA = 'Mozilla/5.0 (compatible; guia-do-exilado-import; +https://github.com/zahduk/guia-do-exilado)';
const PAGES = ['Skill_Gems', 'Support_Gems'];
const PAUSE_MS = 150;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(gemDir, { recursive: true });

const get = async (url) => {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res;
};
const decode = (s) => s.replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, '&').trim();

// The lists link each gem twice: the picture and the name, both to /us/<slug>.
const picBySlug = new Map();
const slugByName = new Map();
for (const page of PAGES) {
  const html = await (await get(`https://poe2db.tw/us/${page}`)).text();
  const pic = /<a[^>]*href="(?:\/us\/)?([A-Za-z0-9_%-]+)"[^>]*>\s*<img[^>]*src="(https:\/\/cdn\.poe2db\.tw\/image\/[^"]+\.webp)"/gi;
  for (let m; (m = pic.exec(html)); ) if (!picBySlug.has(m[1])) picBySlug.set(m[1], m[2]);
  const name = /<a class="gem(?:_\w+|item)"[^>]*href="\/us\/([^"]+)">([^<]+)<\/a>/g;
  for (let m; (m = name.exec(html)); ) slugByName.set(decode(m[2]), m[1]);
  await sleep(1200);
}

// Gems the lists leave out (ascendancy and item skills): their own page shows the skill art first.
const catalogFile = path.join(root, 'renderer', 'public', 'data', 'gem-catalog.json');
const catalog = fs.existsSync(catalogFile) ? Object.keys(JSON.parse(fs.readFileSync(catalogFile, 'utf8')).gems ?? {}) : [];
const listed = new Set([...slugByName.keys()].map((n) => n.toLowerCase()));
for (const name of catalog.filter((n) => !listed.has(n.toLowerCase()) && !/[{}[\]]/.test(n))) {
  const slug = name.replace(/['’]/g, '').replace(/\s+/g, '_');
  try {
    const html = await (await get(`https://poe2db.tw/us/${encodeURIComponent(slug)}`)).text();
    const art = /src="(https:\/\/cdn\.poe2db\.tw\/image\/[^"]*skillicons[^"]*\.webp)"/i.exec(html)?.[1];
    if (art) {
      picBySlug.set(slug, art);
      slugByName.set(name, slug);
    }
  } catch {
    // Not on poe2db (removed from the game): the gem keeps its colour only.
  }
  await sleep(1200);
}

// Same file name in two folders gets the folder in front.
const urls = [...new Set([...slugByName.values()].map((s) => picBySlug.get(s)).filter(Boolean))];
const baseCount = new Map();
for (const u of urls) {
  const b = path.basename(u).toLowerCase();
  baseCount.set(b, (baseCount.get(b) ?? 0) + 1);
}
const fileOf = (u) => {
  const parts = u.toLowerCase().split('/');
  const b = parts.at(-1);
  return baseCount.get(b) > 1 ? `${parts.at(-2)}-${b}` : b;
};

const failed = [];
for (const u of urls) {
  const dest = path.join(gemDir, fileOf(u));
  if (fs.existsSync(dest) && fs.statSync(dest).size >= 100) continue;
  try {
    fs.writeFileSync(dest, await downloadImage(u, { hosts: ['poe2db.tw'], headers: { 'User-Agent': UA } }));
  } catch (e) {
    failed.push(u);
    console.log('FALHOU', e.message);
  }
  await sleep(PAUSE_MS);
}

// Earlier entries (gems:1.0, gems poe2db dropped) stay unless replaced.
const previous = fs.existsSync(out) ? (JSON.parse(fs.readFileSync(out, 'utf8')).names ?? {}) : {};
const names = Object.fromEntries(Object.entries(previous).filter(([, f]) => fs.existsSync(path.join(root, 'renderer', 'public', f))));
for (const [name, slug] of [...slugByName].sort(([a], [b]) => a.localeCompare(b))) {
  const u = picBySlug.get(slug);
  if (u && fs.existsSync(path.join(gemDir, fileOf(u)))) names[name.toLowerCase()] = 'icons/gems/' + fileOf(u);
}
fs.writeFileSync(
  out,
  JSON.stringify({ _source: 'Imagens das gemas (poe2db.tw), em icons/gems/. Gerado por dataParser/import-gem-icons.mjs.', generated: new Date().toISOString().slice(0, 10), names: Object.fromEntries(Object.entries(names).sort(([a], [b]) => a.localeCompare(b))) }) + '\n',
);
console.log(`gem-icons.json: ${Object.keys(names).length} gemas, ${urls.length} imagens, ${failed.length} falharam`);
