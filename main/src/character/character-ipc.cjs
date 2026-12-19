'use strict';
// Meu personagem: a PoB2 code or PoB2 paste link of the player's real character, saved as pob-builds/character.xml.
// main never writes config.character: the renderer keeps the profile and the config entry.
const fs = require('node:fs');
const path = require('node:path');
const { app, ipcMain } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { parseBuildMeta, isPobXml } = require('../pob/pob-build-data.cjs');
const { classifyInput } = require('../follow/import-input.cjs');
const { pobXmlFromText, xmlFromPaste } = require('../follow/import-paste.cjs');
const { FollowError } = require('../follow/follow-errors.cjs');
const { CHARACTER_FILE } = require('./character-profile.cjs');

// Same cap as the follow PoB files, so the file is never refused when read back.
const MAX_POB_BYTES = 16 * 1024 * 1024;
const FETCH_CODES = new Set(['network', 'blocked', 'not-found']);

let importing = false;

function defaultDeps() {
  const net = require('../follow/import-net.cjs');
  const page = require('../follow/page-window.cjs');
  return { fetchText: net.fetchText, pageFetch: page.pageFetch, dir: path.join(app.getPath('userData'), 'pob-builds') };
}

function fromMain(e) {
  return Boolean(
    shared.mainWin &&
      !shared.mainWin.isDestroyed() &&
      e.sender === shared.mainWin.webContents &&
      e.senderFrame === shared.mainWin.webContents.mainFrame,
  );
}

const refuse = (code) => ({ ok: false, code });

// Only a real character: PoB2 codes and paste links. Site planners and guides are someone else's build.
async function xmlFor(input, deps) {
  const target = classifyInput(input);
  if (target.error === 'empty') return refuse('empty');
  if (target.error === 'invalid') return refuse('invalid');
  if (target.error) return refuse('not-pob');
  if (target.kind === 'pob-code') {
    try {
      return { ok: true, xml: pobXmlFromText(target.code) };
    } catch {
      return refuse('invalid');
    }
  }
  if (target.kind !== 'paste') return refuse('not-pob');
  try {
    return { ok: true, xml: await xmlFromPaste(target, deps) };
  } catch (err) {
    const code = err instanceof FollowError ? err.code : '';
    return refuse(code && !FETCH_CODES.has(code) ? 'invalid' : 'fetch');
  }
}

// Written beside and renamed: a failed write never leaves half a file for the comparator.
function writeAtomic(dir, xml) {
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, CHARACTER_FILE);
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, xml, 'utf8');
  try {
    fs.renameSync(tmp, target);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
  return target;
}

async function importCharacter(input, deps = defaultDeps()) {
  const got = await xmlFor(String(input ?? ''), deps);
  if (!got.ok) return got;
  const xml = got.xml;
  if (!isPobXml(xml) || Buffer.byteLength(xml, 'utf8') > MAX_POB_BYTES) return refuse('invalid');
  const m = parseBuildMeta(xml);
  const meta = { level: m.level > 0 ? m.level : null, className: m.className, ascendancy: m.ascendClassName };
  try {
    return { ok: true, xmlPath: writeAtomic(deps.dir, xml), meta };
  } catch (err) {
    dlog('meu personagem: arquivo não gravado', { code: err?.code || 'erro' });
    return refuse('invalid');
  }
}

async function guarded(input) {
  if (importing) return refuse('fetch');
  importing = true;
  try {
    const res = await importCharacter(input);
    // Only the outcome goes to the log: links can carry account names.
    dlog('meu personagem: importação', res.ok ? { ok: true } : { code: res.code });
    return res;
  } catch {
    return refuse('invalid');
  } finally {
    importing = false;
  }
}

function registerCharacterIpc() {
  ipcMain.handle('character:import', (e, input) => (fromMain(e) ? guarded(input) : refuse('invalid')));
}

Object.assign(exports, { registerCharacterIpc, importCharacter });
