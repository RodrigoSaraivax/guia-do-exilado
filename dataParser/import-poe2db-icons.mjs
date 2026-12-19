// Usage: npm run icons:extra (one page per item, 1.2 s apart)
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const miscDir = path.join(root, 'renderer', 'public', 'icons', 'misc');
const extraFile = path.join(root, 'renderer', 'public', 'data', 'icons-extra.json');
const UA = 'Mozilla/5.0 (compatible; guia-do-exilado-import; +https://github.com/zahduk/guia-do-exilado)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(miscDir, { recursive: true });

const ninja = JSON.parse(fs.readFileSync(path.join(root, 'renderer', 'public', 'data', 'icons.json'), 'utf8')).names;
const extra = fs.existsSync(extraFile) ? JSON.parse(fs.readFileSync(extraFile, 'utf8')) : {};
const have = (n) => !!ninja[n.toLowerCase()] || !!extra[n.toLowerCase()];

const want = new Set();
const dir = path.join(root, 'renderer', 'public', 'data', 'craft');
for (const f of fs.readdirSync(dir)) {
  if (f === 'index.json') continue;
  const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  for (const s of d.sockets ?? []) want.add(s.name.en);
  for (const r of [...(d.essences ?? []), ...(d.alloys ?? [])]) if (r.essence?.en) want.add(r.essence.en);
}
const todo = [...want].filter((n) => !have(n));
console.log(`${want.size} nomes no Craft, ${todo.length} sem ícone`);

const slug = (n) => n.replace(/['’]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
const get = async (url) => {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
};

const failed = [];
for (const name of todo) {
  try {
    const html = await (await get(`https://poe2db.tw/us/${slug(name)}`)).text();
    // The first item art on the page is the item's own.
    const m = /https:\/\/cdn\.poe2db\.tw\/image\/Art\/2DItems\/[^"'\\\s)]+\.(?:webp|png)/.exec(html);
    if (!m) throw new Error('sem imagem');
    const file = slug(name) + path.extname(m[0]);
    const dest = path.join(miscDir, file);
    if (!fs.existsSync(dest) || fs.statSync(dest).size < 100) fs.writeFileSync(dest, Buffer.from(await (await get(m[0])).arrayBuffer()));
    extra[name.toLowerCase()] = 'icons/misc/' + file;
    console.log('ok  ', name, '->', m[0].split('/').slice(-2).join('/'));
  } catch (e) {
    failed.push(name);
    console.log('FALHOU', name, e.message);
  }
  await sleep(1200);
}
fs.writeFileSync(extraFile, JSON.stringify(extra));
console.log(`${Object.keys(extra).length} ícones extras; ${failed.length} sem imagem`);
