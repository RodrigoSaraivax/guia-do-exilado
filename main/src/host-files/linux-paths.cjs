'use strict';
// Steam and Proton locations for Path of Exile 2 on Linux. No Electron, so tests can call it directly.
const path = require('node:path');

const POE2_APPID = '2694490';
const GAME_NAME = 'Path of Exile 2';

function uniq(list) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (!item) continue;
    const key = String(item).replace(/[\\/]+$/, '');
    const id = key.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(key);
  }
  return out;
}

// Deb, native Steam, Flatpak and Snap. libraryfolders.vdf may add more disks.
function steamRootCandidates(home, env = {}) {
  const xdg = env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  return uniq([
    path.join(home, '.steam', 'debian-installation'),
    path.join(home, '.steam', 'steam'),
    path.join(home, '.steam', 'root'),
    path.join(home, '.local', 'share', 'Steam'),
    path.join(xdg, 'Steam'),
    path.join(home, '.var', 'app', 'com.valvesoftware.Steam', 'data', 'Steam'),
    path.join(home, '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam'),
    path.join(home, '.var', 'app', 'com.valvesoftware.Steam', '.steam', 'steam'),
    path.join(home, '.var', 'app', 'com.valvesoftware.Steam', '.steam', 'debian-installation'),
    path.join(home, 'snap', 'steam', 'common', '.local', 'share', 'Steam'),
    path.join(home, 'snap', 'steam', 'common', '.steam', 'steam'),
    path.join(home, 'snap', 'steam', 'common', '.steam', 'debian-installation'),
  ]);
}

function libraryFoldersFromVdf(text) {
  if (!text) return [];
  return uniq([...String(text).matchAll(/"path"\s+"([^"]+)"/g)].map((m) => m[1].replace(/\\\\/g, '\\')));
}

// `readVdf(file)` returns the file text or ''. One level: each Steam root lists its libraries.
function expandSteamRoots(roots, readVdf) {
  const all = [...roots];
  for (const root of roots) {
    let text = '';
    try {
      text = readVdf(path.join(root, 'steamapps', 'libraryfolders.vdf')) || '';
    } catch {
      text = '';
    }
    all.push(...libraryFoldersFromVdf(text));
  }
  return uniq(all);
}

function installFoldersFromRoots(roots) {
  return uniq(roots.map((root) => path.join(root, 'steamapps', 'common', GAME_NAME)));
}

// Proton prefix for PoE2 (appid 2694490): where the game writes My Games and the loot filter.
function protonLootDirs(roots) {
  return uniq(
    roots.map((root) =>
      path.join(root, 'steamapps', 'compatdata', POE2_APPID, 'pfx', 'drive_c', 'users', 'steamuser', 'Documents', 'My Games', GAME_NAME),
    ),
  );
}

// Install folder from a process cwd/cmdline blob. Empty when it is not PoE2.
function installDirFromBlob(text) {
  const m = String(text || '').match(/(?:^|[\0\n])(\/[^\0\n]*Path of Exile 2)(?:\/|\0|\n|$)/);
  if (!m) return '';
  return m[1].replace(/[\\/]+$/, '');
}

module.exports = {
  POE2_APPID,
  steamRootCandidates,
  libraryFoldersFromVdf,
  expandSteamRoots,
  installFoldersFromRoots,
  protonLootDirs,
  installDirFromBlob,
};
