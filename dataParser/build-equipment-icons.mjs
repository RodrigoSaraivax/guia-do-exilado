// Usage: npm run icons:equipment (pages cached in dataParser/.cache-poe2db/; the Craft classes come from npm run icons:bases)
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const cacheDir = path.join(import.meta.dirname, '.cache-poe2db');
const imgDir = path.join(root, 'renderer', 'public', 'icons', 'bases');
const out = path.join(root, 'renderer', 'public', 'data', 'equipment-icons.json');
const UA = 'Mozilla/5.0 (compatible; guia-do-exilado-import; +https://github.com/zahduk/guia-do-exilado)';

const ATTRS = ['str', 'dex', 'int', 'str_dex', 'str_int', 'dex_int'];
const SLUGS = [
  ...ATTRS.map((a) => `Helmets_${a}`),
  ...ATTRS.map((a) => `Boots_${a}`),
  'Crossbows',
  'Wands',
  'Staves',
  'Quarterstaves',
  'Sceptres',
  'One_Hand_Maces',
  'Two_Hand_Maces',
  'Spears',
  'Foci',
  'Quivers',
  'Bucklers',
  'Talismans',
  'Flails',
  'Claws',
  'Daggers',
  'One_Hand_Swords',
  'Two_Hand_Swords',
  'One_Hand_Axes',
  'Two_Hand_Axes',
  'Traps',
  'Life_Flasks',
  'Mana_Flasks',
  'Charms',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function page(slug) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const file = path.join(cacheDir, `us_${slug}.html`);
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  await sleep(1500);
  const res = await fetch(`https://poe2db.tw/us/${slug}`, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`us/${slug}: HTTP ${res.status}`);
  const html = await res.text();
  fs.writeFileSync(file, html);
  return html;
}

const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
const text = (html) =>
  String(html ?? '')
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENT[m])
    .replace(/\s+/g, ' ')
    .trim();

// Same base list block the Craft importer reads (import-poe2db-craft.mjs, bases()).
function bases(html, slug) {
  const m = new RegExp(`id="(${slug.replace(/_/g, '')}Item|[A-Za-z]+BaseItem)"`).exec(html);
  if (!m) return [];
  const end = html.indexOf('id="ModifiersCalc"', m.index);
  const block = html.slice(m.index, end > 0 ? end : m.index + 400000);
  return block
    .split('<div class="flex-shrink-0">')
    .slice(1)
    .map((card) => ({
      name: text(/<a class="whiteitem[^"]*"[^>]*>([^<]+)<\/a>/.exec(card)?.[1] ?? ''),
      img: /<img[^>]*src="([^"]+)"/.exec(card)?.[1] ?? '',
    }))
    .filter((b) => b.name && b.img);
}

// Same file naming as localImage() in import-poe2db-craft.mjs, so both scripts share icons/bases/.
// Only pictures from PoE2DB over https land in the app (the page could point anywhere).
const IMAGE_FILE = /^[A-Za-z0-9_-]+\.(webp|png)$/;
function checkHost(url) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !/(^|\.)poe2db\.tw$/.test(u.hostname)) throw new Error('imagem fora do PoE2DB: ' + u.hostname);
}
async function localImage(url) {
  checkHost(url);
  const file = url.split('/').pop().replace(/[^A-Za-z0-9._-]/g, '_');
  if (!IMAGE_FILE.test(file)) throw new Error('arquivo que não é imagem: ' + file);
  const dest = path.join(imgDir, file);
  let added = 0;
  if (!fs.existsSync(dest) || fs.statSync(dest).size < 100) {
    fs.mkdirSync(imgDir, { recursive: true });
    await sleep(150);
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    // fetch follows redirects: the final address must pass the same check.
    checkHost(res.url);
    const buf = Buffer.from(await res.arrayBuffer());
    const webp = buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP';
    const png = buf.subarray(1, 4).toString('latin1') === 'PNG';
    if (!webp && !png) throw new Error('conteúdo que não é imagem: ' + file);
    fs.writeFileSync(dest, buf);
    added = buf.length;
  }
  return { img: 'icons/bases/' + file, added };
}

const old = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')).names ?? {} : {};
const names = { ...old };
const failed = [];
let bytes = 0;
let files = 0;
for (const slug of SLUGS) {
  try {
    const list = bases(await page(slug), slug);
    if (!list.length) throw new Error('nenhuma base encontrada');
    // Same name twice on a page: only the last one is kept, so only that picture is downloaded.
    const unique = new Map(list.map((b) => [b.name.toLowerCase(), b]));
    for (const b of unique.values()) {
      try {
        const { img, added } = await localImage(b.img);
        names[b.name.toLowerCase()] = img;
        bytes += added;
        if (added) files++;
      } catch (e) {
        console.log(`  sem imagem ${b.name}: ${e.message}`);
      }
    }
    console.log(`${slug}: ${list.length} bases`);
  } catch (e) {
    failed.push(slug);
    console.log(`ERRO ${slug}: ${e.message}`);
  }
}

const sorted = Object.fromEntries(
  Object.entries(names)
    .filter(([, img]) => fs.existsSync(path.join(root, 'renderer', 'public', img)))
    .sort(([a], [b]) => a.localeCompare(b)),
);
fs.writeFileSync(out, JSON.stringify({ generated: new Date().toISOString().slice(0, 10), names: sorted }) + '\n');
console.log(`equipment-icons.json: ${Object.keys(sorted).length} bases, ${files} imagens novas (${(bytes / 1024).toFixed(0)} KB)`);
if (failed.length) {
  console.log(`falharam: ${failed.join(', ')}`);
  process.exitCode = 1;
}
