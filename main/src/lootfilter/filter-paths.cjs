'use strict';
// Online filters are extensionless files in `OnlineFilters` starting with a `#name:` header. Read only.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// No spaces on purpose (`/itemfilter GuiaDoExilado`).
const LOCAL_NAME = 'GuiaDoExilado';
const GAME_FOLDER = path.join('My Games', 'Path of Exile 2');
const HEADER_LINES = 30;
const MAX_FILTER_BYTES = 5 * 1024 * 1024;
// NeverSink writes the strictness and style chosen on FilterBlade as `# TYPE:  2-SEMI-STRICT` and `# STYLE:  DEFAULT`.
const PICKS = { TYPE: 'strictness', STYLE: 'style' };
const PICK_RE = /^#\s*(TYPE|STYLE):\s*([A-Za-z0-9-]{1,30})\s*$/;

function readHeader(text) {
  const header = { name: '', realm: '', version: '', strictness: '', style: '' };
  const lines = String(text || '').split('\n', HEADER_LINES);
  for (const raw of lines) {
    const line = raw.replace(/\r$/, '');
    const m = /^#(name|realm|version):(.*)$/.exec(line);
    if (m && !header[m[1]]) header[m[1]] = m[2].trim();
    const p = PICK_RE.exec(line);
    if (p && !header[PICKS[p[1]]]) header[PICKS[p[1]]] = p[2].toUpperCase();
  }
  // Other authors may write their own `# TYPE:`; only NeverSink's numbered strictness (and its style) is shown.
  if (!/^\d-/.test(header.strictness)) {
    header.strictness = '';
    header.style = '';
  }
  return header;
}

let linuxLootCache = { key: '', at: 0, list: [] };

function linuxLootCandidates(env) {
  const os = require('node:os');
  const lp = require('../host-files/linux-paths.cjs');
  const home = env.HOME || os.homedir();
  const key = home + '|' + (env.XDG_DATA_HOME || '');
  if (linuxLootCache.key === key && Date.now() - linuxLootCache.at < 30 * 1000) return linuxLootCache.list;
  const roots = lp.expandSteamRoots(lp.steamRootCandidates(home, env), (file) => {
    try {
      return fs.readFileSync(file, 'utf8');
    } catch {
      return '';
    }
  });
  linuxLootCache = { key, at: Date.now(), list: lp.protonLootDirs(roots) };
  return linuxLootCache.list;
}

function gameDirCandidates(documentsDir, env = process.env) {
  const roots = [documentsDir];
  for (const base of [env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial]) {
    if (base) roots.push(path.join(base, 'Documents'), path.join(base, 'Documentos'));
  }
  if (env.USERPROFILE) roots.push(path.join(env.USERPROFILE, 'Documents'));
  if (process.platform === 'linux' || env.GDE_LINUX_LOOT === '1') roots.push(...linuxLootCandidates(env));
  const seen = new Set();
  return roots
    .filter(Boolean)
    .map((r) => (r.endsWith(GAME_FOLDER) ? r : path.join(r, GAME_FOLDER)))
    .filter((p) => (seen.has(p.toLowerCase()) ? false : seen.add(p.toLowerCase())));
}

const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

function onlineDirOf(gameDir) {
  try {
    const name = fs.readdirSync(gameDir).find((f) => f.toLowerCase() === 'onlinefilters');
    return name && isDir(path.join(gameDir, name)) ? path.join(gameDir, name) : null;
  } catch {
    return null;
  }
}

function findGameDir(candidates) {
  const existing = candidates.filter(isDir);
  return existing.find((d) => onlineDirOf(d)) || existing[0] || null;
}

// Read and hashed again only when date or size change.
const seen = new Map();

function describeFilter(file, full, stat) {
  const cached = seen.get(full);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.entry;
  const text = fs.readFileSync(full, 'utf8');
  const header = readHeader(text);
  const entry =
    header.realm && header.realm !== 'poe2'
      ? null
      : {
          file,
          path: full,
          name: header.name || file,
          version: header.version,
          strictness: header.strictness,
          style: header.style,
          hash: crypto.createHash('sha1').update(text).digest('hex'),
          mtimeMs: stat.mtimeMs,
        };
  seen.set(full, { mtimeMs: stat.mtimeMs, size: stat.size, entry });
  return entry;
}

function listOnlineFilters(gameDir) {
  const dir = gameDir ? onlineDirOf(gameDir) : null;
  if (!dir) return [];
  const list = [];
  for (const file of fs.readdirSync(dir)) {
    const full = path.join(dir, file);
    try {
      const stat = fs.statSync(full);
      if (!stat.isFile() || stat.size > MAX_FILTER_BYTES) continue;
      const entry = describeFilter(file, full, stat);
      if (entry) list.push(entry);
    } catch {
      /* a file the game is writing right now is read again on the next check */
    }
  }
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

const localFilterPath = (gameDir) => path.join(gameDir, LOCAL_NAME + '.filter');

Object.assign(exports, {
  LOCAL_NAME,
  readHeader,
  gameDirCandidates,
  findGameDir,
  listOnlineFilters,
  localFilterPath,
});
