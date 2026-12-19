// Usage: npm run icons:castles
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const outDir = path.join(root, 'renderer', 'public', 'art', 'castles');
const UA = 'Mozilla/5.0 (compatible; guia-do-exilado-import; +https://github.com/zahduk/guia-do-exilado)';
const HOSTS = new Set(['web.poecdn.com', 'cdn.poe2db.tw']);
const MAX_BYTES = 5 * 1024 * 1024;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CONQ = 'https://web.poecdn.com/protected/image/poe2/announcements/conquerors/';
const VIAL = 'https://cdn.poe2db.tw/image/Art/2DItems/Currency/ConquerorsofWraeclast/';
const FILES = [
  ['factions.webp', CONQ + 'Panel16_thumb.webp?key=weQYqv12Lu9LPSDAOZzObA'],
  ['hero.webp', CONQ + 'Panel18.webp?key=A9EO-vUfs_5MMPYWvnVhFg'],
  ['vial-ezomyte.webp', VIAL + 'EzomyteBossBloodVial.webp'],
  ['vial-maraketh.webp', VIAL + 'MarakethBossBloodVial.webp'],
  ['vial-karui.webp', VIAL + 'KaruiBossBloodVial.webp'],
];

fs.mkdirSync(outDir, { recursive: true });
const force = process.argv.includes('--force');
let failed = 0;
for (const [name, url] of FILES) {
  const dest = path.join(outDir, name);
  if (!force && fs.existsSync(dest) && fs.statSync(dest).size > 100) {
    console.log('já existe', name);
    continue;
  }
  try {
    if (!HOSTS.has(new URL(url).hostname)) throw new Error('site fora da lista');
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (!/^image\//.test(res.headers.get('content-type') ?? '')) throw new Error('não é imagem');
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 100 || buf.length > MAX_BYTES) throw new Error(`tamanho estranho (${buf.length} bytes)`);
    fs.writeFileSync(dest, buf);
    console.log('ok  ', name, `${Math.round(buf.length / 1024)} KB`);
    await sleep(800);
  } catch (e) {
    failed++;
    console.log('FALHOU', name, e.message);
  }
}
process.exit(failed ? 1 : 0);
