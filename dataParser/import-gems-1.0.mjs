// Usage: npm run gems:1.0 (new 1.0 skills from the patch notes page, until PoB2 and poe2db have them; run again after gems:catalog / icons:gems)
import fs from 'node:fs';
import path from 'node:path';
import { downloadImage } from './lib/safe-download.mjs';

const root = path.resolve(import.meta.dirname, '..');
const dataDir = path.join(root, 'renderer', 'public', 'data');
const gemDir = path.join(root, 'renderer', 'public', 'icons', 'gems');
const catalogFile = path.join(dataDir, 'gem-catalog.json');
const iconsFile = path.join(dataDir, 'gem-icons.json');
const SITE = 'https://vaal.tools';
const UA = 'Mozilla/5.0 (compatible; guia-do-exilado-import; +https://github.com/zahduk/guia-do-exilado)';
const PAUSE_MS = 300;
// The site shows this picture when it has no art for the skill yet.
const PLACEHOLDER_ICON = /\/icons\/[0-9a-f]{16}\.webp$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const get = async (url) => {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  return res.ok ? res : null;
};
const decode = (s) =>
  s.replace(/&#0?39;|&apos;|&#x27;/gi, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// Same slug rule as build-gem-catalog.mjs (Mobalytics slugs).
const slugOf = (name) =>
  name
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
// The site's page names keep the apostrophe as "_" ("gladiator_s_prowess").
const pageOf = (name) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

// One attribute gives the gem colour; two (Duelist Str/Dex, Shadow Dex/Int) stay neutral until the game data says.
function colorOf(html) {
  const req = /Requires: Level \d+((?:, \d+ (?:Str|Dex|Int))+)/.exec(html)?.[1] || '';
  const attrs = [...req.matchAll(/(Str|Dex|Int)/g)].map((m) => m[1]);
  if (attrs.length !== 1) return 'white';
  return { Str: 'red', Dex: 'green', Int: 'blue' }[attrs[0]];
}

const notes = await (await get(`${SITE}/patch-notes/1.0.0/`))?.text();
if (!notes) {
  console.error('Patch notes page not reachable.');
  process.exit(1);
}
const text = decode(notes.replace(/<[^>]+>/g, '\n'));
const names = [
  ...new Set(
    [...text.matchAll(/New (?:[A-Z][a-z]+ )*Skill: ([A-Z][^.,\n]+?)(?=[.,]| New |$)/g)].map((m) => m[1].trim()),
  ),
];

const catalog = JSON.parse(fs.readFileSync(catalogFile, 'utf8'));
const icons = JSON.parse(fs.readFileSync(iconsFile, 'utf8'));
const added = [];
const noPage = [];
const noIcon = [];
for (const name of names) {
  if (catalog.gems[name]) continue;
  const html = await (await get(`${SITE}/skills/${pageOf(name)}/`))?.text();
  await sleep(PAUSE_MS);
  if (!html) {
    noPage.push(name);
    continue;
  }
  catalog.gems[name] = { id: '', slug: slugOf(name), color: colorOf(html), support: false };
  added.push(name);
  // The first skill picture is the page's own; later ones belong to related skills.
  const src = /src="([^"]*(?:\/skill-icons\/[a-z0-9-]+|\/icons\/[0-9a-f]{16})\.webp)"/.exec(html)?.[1];
  if (!src || PLACEHOLDER_ICON.test(src)) {
    noIcon.push(name);
    continue;
  }
  const file = `v1-${path.basename(src)}`;
  const dest = path.join(gemDir, file);
  if (!fs.existsSync(dest) || fs.statSync(dest).size < 100) {
    let pic;
    try {
      pic = await downloadImage(new URL(src, SITE).href, { hosts: ['vaal.tools'], headers: { 'User-Agent': UA } });
    } catch (e) {
      console.log('FALHOU', name, e.message);
    }
    await sleep(PAUSE_MS);
    if (!pic) {
      noIcon.push(name);
      continue;
    }
    fs.writeFileSync(dest, pic);
  }
  icons.names[name.toLowerCase()] ??= `icons/gems/${file}`;
}

const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
fs.writeFileSync(catalogFile, JSON.stringify({ ...catalog, gems: sorted(catalog.gems) }) + '\n');
fs.writeFileSync(iconsFile, JSON.stringify({ ...icons, names: sorted(icons.names) }) + '\n');
console.log(`${names.length} new skills in the patch notes; added ${added.length}: ${added.join(', ')}`);
console.log(`No page yet (${noPage.length}): ${noPage.join(', ')}`);
console.log(`No picture yet (${noIcon.length}): ${noIcon.join(', ')}`);
