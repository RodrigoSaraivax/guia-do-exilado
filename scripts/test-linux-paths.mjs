// Usage: npm run test:linux-paths
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const lp = require('../main/src/host-files/linux-paths.cjs');
const { gameDirCandidates, findGameDir } = require('../main/src/lootfilter/filter-paths.cjs');
const { isGameWindow, vkKeysyms } = require('../main/src/app/linux-x11.cjs');

let checked = 0;
let errors = 0;
const test = (name, fn) => {
  checked++;
  try {
    fn();
  } catch (err) {
    errors++;
    console.error(`FALHOU: ${name}\n  ${err.message}`);
  }
};

const home = '/home/exile';

test('steam roots cover deb, native, Flatpak and Snap', () => {
  const roots = lp.steamRootCandidates(home, {});
  for (const tail of [
    '.steam/debian-installation',
    '.steam/steam',
    '.local/share/Steam',
    '.var/app/com.valvesoftware.Steam/data/Steam',
    'snap/steam/common/.local/share/Steam',
  ]) {
    assert.ok(roots.includes(path.join(home, tail)), tail);
  }
});

test('XDG_DATA_HOME replaces the default data dir', () => {
  const roots = lp.steamRootCandidates(home, { XDG_DATA_HOME: '/xdg/data' });
  assert.ok(roots.includes(path.join('/xdg/data', 'Steam')));
});

test('libraryfolders.vdf paths are collected once', () => {
  const text = `"0"\n{\n"path"\t\t"/mnt/games/Steam"\n}\n"path"\t\t"/mnt/games/Steam"\n`;
  assert.deepEqual(lp.libraryFoldersFromVdf(text), ['/mnt/games/Steam']);
});

test('a library on another disk becomes an install folder and a Proton loot folder', () => {
  const roots = lp.expandSteamRoots([path.join(home, '.steam', 'steam')], (file) =>
    file.endsWith('libraryfolders.vdf') ? '"path" "/mnt/games/SteamLibrary"' : '',
  );
  const library = '/mnt/games/SteamLibrary';
  const installs = lp.installFoldersFromRoots(roots);
  assert.ok(installs.includes(path.join(library, 'steamapps', 'common', 'Path of Exile 2')));
  const loot = lp.protonLootDirs(roots);
  assert.ok(
    loot.includes(path.join(library, 'steamapps', 'compatdata', '2694490', 'pfx', 'drive_c', 'users', 'steamuser', 'Documents', 'My Games', 'Path of Exile 2')),
  );
});

test('install dir is read from a Proton command line', () => {
  const blob = '/usr/bin/wine\0/home/exile/.steam/steam/steamapps/common/Path of Exile 2/PathOfExile.exe\0';
  assert.equal(lp.installDirFromBlob(blob), '/home/exile/.steam/steam/steamapps/common/Path of Exile 2');
  assert.equal(lp.installDirFromBlob('not the game'), '');
});

test('game window: PoE2 title, Steam appid and PoE1 rejected', () => {
  assert.equal(isGameWindow('Path of Exile 2', 'steam_app_2694490', 'steam_app_2694490'), true);
  assert.equal(isGameWindow('Path of Exile 2', '', ''), true);
  assert.equal(isGameWindow('Path of Exile', 'pathofexile.exe', 'pathofexile.exe'), false);
  assert.equal(isGameWindow('Path of Exile 2 - Google Chrome', 'google-chrome', 'google-chrome'), false);
  assert.equal(isGameWindow('Default IME', 'steam_app_2694490', 'steam_app_2694490'), false);
  assert.equal(isGameWindow('Steam', 'steam_app_2694490', 'steam_app_2694490'), false);
  assert.equal(isGameWindow('', 'steam_app_2694490', 'steam_app_2694490'), false);
  assert.equal(isGameWindow('Xalia event window', 'steam_app_2694490', 'steam_app_2694490'), false);
});

test('Ctrl maps to both X11 control keysyms', () => {
  assert.deepEqual(vkKeysyms(0x11), [0xffe3, 0xffe4]);
  assert.deepEqual(vkKeysyms(0x43), [0x63]);
});

test('loot folder: Proton prefix wins over an empty Documents folder', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-linux-'));
  const docs = path.join(root, 'Documents');
  const proton = path.join(root, '.steam', 'debian-installation', 'steamapps', 'compatdata', '2694490', 'pfx', 'drive_c', 'users', 'steamuser', 'Documents', 'My Games', 'Path of Exile 2');
  fs.mkdirSync(path.join(docs, 'My Games', 'Path of Exile 2'), { recursive: true });
  fs.mkdirSync(path.join(proton, 'OnlineFilters'), { recursive: true });
  try {
    const env = { HOME: root, GDE_LINUX_LOOT: '1' };
    const candidates = gameDirCandidates(docs, env);
    assert.ok(candidates.includes(proton), candidates.join('\n'));
    assert.equal(findGameDir(candidates), proton);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

console.log(errors ? `\n${errors} de ${checked} testes falharam.` : `caminhos linux: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
