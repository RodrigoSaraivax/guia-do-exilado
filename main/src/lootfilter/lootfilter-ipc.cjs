'use strict';
// The followed online filter is never changed; the changes go to a copy (GuiaDoExilado.filter).
// One click = one chat message: Apply and Fetch update are always separate clicks.
const { app, dialog, ipcMain } = require('electron');
const fs = require('node:fs');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { foregroundInfo, focusGameWindow } = require('../app/win32.cjs');
const chat = require('../shortcuts/chat.cjs');
const mainWindow = require('../windowing/main-window.cjs');
const overlays = require('../windowing/overlays.cjs');
const paths = require('./filter-paths.cjs');
const lfStore = require('./filter-store.cjs');
const { parseFilter, serializeFilter, stripOnlineHeader } = require('./filter-parser.cjs');
const { applyIntents, validateIntent, cleanTarget } = require('./filter-intents.cjs');
const { mergeIntents, withoutLook } = require('./filter-changes.cjs');
const { buildView } = require('./filter-view.cjs');
const sounds = require('./alert-sounds.cjs');
const { JsonStore } = require('../host-files/store.cjs');
const tradeAuth = require('../trade/trade-auth.cjs');
const authorFilters = require('./author-filters.cjs');
const authorWindow = require('./author-window.cjs');

const FOCUS_WAIT_MS = 1500;
const FOCUS_POLL_MS = 50;
const SEND_GAP_MS = 2000;
const CHECK_GAP_MS = 10000;
const FETCH_RECHECK_MS = [3000, 8000, 15000];
// Pasting a whole look is at most one change per setting.
const EDIT_MAX = 12;

let cache = { key: '', filter: null, text: '' };
let lastSendAt = 0;
let lastCheckAt = 0;
let lastUpdateSent = null;

let lastGameDirLog = undefined;

function gameDir() {
  const saved = lfStore.getData().gameDir;
  const dir = saved && fs.existsSync(saved) ? saved : paths.findGameDir(paths.gameDirCandidates(app.getPath('documents')));
  if (dir !== lastGameDirLog) {
    lastGameDirLog = dir;
    dlog('filtro: pasta do jogo', { encontrada: !!dir, pasta: dir || '' });
  }
  return dir;
}

// By file first (`#name:` changed on the site), else by name (downloaded again under another file).
function findActive(list) {
  const active = lfStore.getData().active;
  if (!active) return null;
  const found = list.find((f) => f.file === active.file) || list.find((f) => f.name === active.name) || null;
  if (found) lfStore.followActive(found.file, found.name);
  return found;
}

function activeOnline() {
  const dir = gameDir();
  if (!dir) return { error: 'no-game-folder' };
  if (!lfStore.getData().active) return { error: 'no-filter', dir };
  const online = findActive(paths.listOnlineFilters(dir));
  if (!online) return { error: 'filter-missing', dir };
  return { dir, online };
}

function loadBase(online) {
  const key = online.path + '|' + online.hash;
  if (cache.key !== key) {
    // Parsing keeps every byte, so the file text is also the serialized base.
    const text = fs.readFileSync(online.path, 'utf8');
    cache = { key, filter: parseFilter(text), text };
  }
  return cache.filter;
}

function status() {
  const dir = gameDir();
  const online = dir ? paths.listOnlineFilters(dir) : [];
  const current = findActive(online);
  // Read after findActive: it may have moved the changes to the filter's new name.
  const data = lfStore.getData();
  const applied = current ? data.applied[current.name] : null;
  return {
    gameDir: dir,
    online: online.map((f) => ({ file: f.file, name: f.name, version: f.version, updatedAt: f.mtimeMs })),
    active: current ? { file: current.file, name: current.name } : null,
    activeMissing: !!data.active && !current,
    changes: data.active ? lfStore.intentsFor(data.active.name).length : 0,
    appliedAt: applied ? applied.at : null,
    updateAvailable: !!applied && applied.hash !== current.hash,
    pending: !!current && (applied ? applied.changes !== lfStore.changesKey(lfStore.intentsFor(current.name)) : lfStore.intentsFor(current.name).length > 0),
    localName: paths.LOCAL_NAME,
  };
}

function view() {
  const ctx = activeOnline();
  if (ctx.error) return { error: ctx.error };
  const intents = lfStore.intentsFor(ctx.online.name);
  const { filter, unresolved } = applyIntents(loadBase(ctx.online), intents);
  return {
    name: ctx.online.name,
    version: ctx.online.version,
    strictness: ctx.online.strictness,
    style: ctx.online.style,
    ...buildView(filter),
    intents,
    unresolved: unresolved.map((u) => ({ index: u.index, reason: u.reason })),
  };
}

function edit(raw) {
  const list = Array.isArray(raw) ? raw : [raw];
  const intents = list.length <= EDIT_MAX ? list.map(validateIntent) : [null];
  if (!intents.length || intents.includes(null)) return { error: 'invalid' };
  const ctx = activeOnline();
  if (ctx.error) return { error: ctx.error };
  const name = ctx.online.name;
  const base = loadBase(ctx.online);
  const next = mergeIntents(base, lfStore.intentsFor(name), intents, cache.text);
  if (next.length > lfStore.MAX_INTENTS) return { error: 'too-many' };
  lfStore.setIntents(name, next);
  return view();
}

function resetLook(raw) {
  const target = cleanTarget(raw);
  if (!target) return { error: 'invalid' };
  const ctx = activeOnline();
  if (ctx.error) return { error: ctx.error };
  lfStore.setIntents(ctx.online.name, withoutLook(lfStore.intentsFor(ctx.online.name), target));
  return view();
}

function undo(index) {
  const ctx = activeOnline();
  if (ctx.error) return { error: ctx.error };
  const list = lfStore.intentsFor(ctx.online.name);
  if (!Number.isInteger(index) || index < 0 || index >= list.length) return { error: 'invalid' };
  lfStore.setIntents(ctx.online.name, list.filter((_, i) => i !== index));
  return view();
}

// Error code only: file system messages carry the Windows user name.
const errorCode = (err) => (err && (err.code || err.name)) || 'error';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One player click = one chat message; nothing is sent if the game does not get the focus.
async function sendToGame(command) {
  if (Date.now() - lastSendAt < SEND_GAP_MS) return false;
  // Taken before the first wait, so a double click while the game gets the focus cannot send twice.
  const previous = lastSendAt;
  lastSendAt = Date.now();
  const sent = await focusAndSend(command);
  if (!sent) lastSendAt = previous;
  return sent;
}

async function focusAndSend(command) {
  if (!foregroundInfo().poeFocused) {
    if (shared.overGame) mainWindow.hideMain();
    else focusGameWindow();
    const until = Date.now() + FOCUS_WAIT_MS;
    let retried = false;
    while (Date.now() < until && !foregroundInfo().poeFocused) {
      await sleep(FOCUS_POLL_MS);
      if (!retried && Date.now() > until - FOCUS_WAIT_MS / 2) {
        retried = true;
        focusGameWindow();
      }
    }
  }
  if (!foregroundInfo().poeFocused) return false;
  return (await chat.sendChatCommand(command)) === true;
}

async function applyToGame() {
  const ctx = activeOnline();
  if (ctx.error) return { error: ctx.error };
  const intents = lfStore.intentsFor(ctx.online.name);
  const { filter, unresolved } = applyIntents(loadBase(ctx.online), intents);
  const target = paths.localFilterPath(ctx.dir);
  try {
    lfStore.backupLocal(target);
    lfStore.writeAtomic(target, serializeFilter(stripOnlineHeader(filter)));
  } catch (err) {
    dlog('lootfilter: erro ao gravar', { code: errorCode(err) });
    return { error: 'write-failed' };
  }
  lfStore.markApplied(ctx.online.name, ctx.online.hash, lfStore.changesKey(intents));
  checkForUpdate(true);
  const sent = await sendToGame(`/itemfilter ${paths.LOCAL_NAME}`);
  dlog('lootfilter: aplicado', { changes: intents.length, unresolved: unresolved.length, sent });
  return { written: true, sent, unresolved: unresolved.length, command: `/itemfilter ${paths.LOCAL_NAME}` };
}

async function fetchUpdate() {
  const ctx = activeOnline();
  if (ctx.error) return { error: ctx.error };
  // The name comes from the file header: no control characters reach the game chat.
  const command = `/itemfilter ${String(ctx.online.name).replace(/[\x00-\x1f\x7f]/g, '')}`;
  if (command.length > 256) return { error: 'invalid' };
  const sent = await sendToGame(command);
  dlog('lootfilter: buscar atualização', { sent });
  // The game downloads the new version in the next seconds; unref so these never keep the app open.
  if (sent) for (const ms of FETCH_RECHECK_MS) setTimeout(() => checkForUpdate(true), ms).unref();
  return { sent, command };
}

// Cheap: a file is only read again when its date or size changed.
function checkForUpdate(force = false) {
  if (!force && Date.now() - lastCheckAt < CHECK_GAP_MS) return;
  lastCheckAt = Date.now();
  if (!lfStore.getData().active) return;
  let updateAvailable;
  try {
    updateAvailable = status().updateAvailable;
  } catch (err) {
    dlog('lootfilter: conferir versão falhou', { code: errorCode(err) });
    return;
  }
  if (updateAvailable === lastUpdateSent) return;
  // Without the main window the answer is not marked as sent: the next check tells it again.
  if (!shared.mainWin || shared.mainWin.isDestroyed()) return;
  lastUpdateSent = updateAvailable;
  if (updateAvailable) dlog('lootfilter: versão nova do filtro online');
  overlays.send(shared.mainWin, 'lootfilter:update', { updateAvailable });
}

// The author's filters: read from his profile page now and then; the last list is kept for the next start.
const AUTHOR_FRESH_MS = 30 * 60 * 1000;
const AUTHOR_RETRY_MS = 2 * 60 * 1000;
const AUTHOR_MODES = new Set(['cache', 'auto', 'force']);
let authorStore = null;
let authorSaved = { filters: [], fetchedAt: null };
let authorProblem = null;
let authorTriedAt = 0;
let authorReading = null;

function authorState(loggedIn) {
  const dir = gameDir();
  const online = dir ? paths.listOnlineFilters(dir) : [];
  return {
    filters: authorFilters.withFollowing(authorSaved.filters, online),
    fetchedAt: authorSaved.fetchedAt,
    // A sign-in made elsewhere (Settings, price check) clears the old "sign in" problem at once.
    problem: loggedIn && authorProblem === 'login' ? null : authorProblem,
    loggedIn: !!loggedIn,
    profileUrl: authorFilters.PROFILE_URL,
  };
}

function keepAuthorList(html) {
  const parsed = authorFilters.parseProfile(html);
  if (parsed.error) {
    authorProblem = parsed.error;
    dlog('filtros do autor: página não lida', { problem: parsed.error });
    return;
  }
  // A list that suddenly comes empty is more likely a new page layout than the author deleting everything.
  if (!parsed.filters.length && authorSaved.filters.length) {
    authorProblem = 'shape';
    dlog('filtros do autor: página sem cartões');
    return;
  }
  authorSaved = { filters: parsed.filters, fetchedAt: Date.now() };
  authorProblem = null;
  authorStore?.write(authorSaved);
}

async function readAuthorList() {
  authorTriedAt = Date.now();
  const got = await authorWindow.fetchProfile();
  if (got.error) authorProblem = got.error;
  else keepAuthorList(got.html);
}

async function authorList(mode) {
  if (!AUTHOR_MODES.has(mode)) return { error: 'invalid' };
  const login = await tradeAuth.status().catch(() => ({ loggedIn: false }));
  const stale = !authorSaved.fetchedAt || Date.now() - authorSaved.fetchedAt > AUTHOR_FRESH_MS;
  // The site only shows the list to signed-in players: without the login, only a click on Refresh tries.
  if (mode === 'force' || (mode === 'auto' && login.loggedIn && stale && Date.now() - authorTriedAt > AUTHOR_RETRY_MS)) {
    authorReading ||= readAuthorList().finally(() => (authorReading = null));
    await authorReading;
  }
  return authorState(login.loggedIn);
}

async function authorCheck() {
  const got = await authorWindow.checkProfile();
  if (!got.error) keepAuthorList(got.html);
  return authorList('cache');
}

// Only a filter from the read list opens: the address is built here, never taken from the page.
async function authorOpen(id) {
  const filter = authorSaved.filters.find((f) => f.id === id);
  const url = filter ? authorFilters.filterUrl(filter.id) : '';
  if (!url) return { error: 'invalid' };
  await authorWindow.openFilter(url);
  return authorList('cache');
}

function registerLootfilterIpc() {
  lfStore.initStore(app.getPath('userData'), (p) => dlog('lootfilter: problema no arquivo', { kind: p.kind, code: /^[A-Z_]+$/.test(p.error || '') ? p.error : 'error' }));
  authorStore = new JsonStore(app.getPath('userData'), 'author-filters', (p) => dlog('filtros do autor: problema no arquivo', { kind: p.kind }));
  authorSaved = authorFilters.cleanSaved(authorStore.read());
  shared.onGameFocused.push(() => checkForUpdate());
  const call = (fn) => async (_e, ...args) => {
    try {
      return await fn(...args);
    } catch (err) {
      dlog('lootfilter: erro', { code: errorCode(err) });
      return { error: 'unexpected' };
    }
  };
  ipcMain.handle('lootfilter:status', call(status));
  ipcMain.handle(
    'lootfilter:pick-folder',
    call(async () => {
      const res = await dialog.showOpenDialog(shared.mainWin, { properties: ['openDirectory'] });
      if (res.canceled || !res.filePaths[0]) return status();
      lfStore.setGameDir(res.filePaths[0]);
      return status();
    }),
  );
  ipcMain.handle(
    'lootfilter:select',
    call((file) => {
      const dir = gameDir();
      const online = dir ? paths.listOnlineFilters(dir).find((f) => f.file === file) : null;
      if (!online) return { error: 'filter-missing' };
      lfStore.setActive({ file: online.file, name: online.name });
      return status();
    }),
  );
  ipcMain.handle('lootfilter:view', call(view));
  ipcMain.handle('lootfilter:edit', call(edit));
  ipcMain.handle('lootfilter:undo', call(undo));
  ipcMain.handle('lootfilter:reset-look', call(resetLook));
  ipcMain.handle(
    'lootfilter:reset',
    call((categories) => {
      const ctx = activeOnline();
      if (ctx.error) return { error: ctx.error };
      if (categories === undefined || categories === null) {
        lfStore.setIntents(ctx.online.name, []);
        return view();
      }
      // Same rule as the parser for a `$type` (anything without spaces), so a new kind from the online filter can be reset too.
      const valid =
        Array.isArray(categories) &&
        categories.length <= 100 &&
        categories.every((c) => typeof c === 'string' && c.length > 0 && c.length <= 120 && !/\s/.test(c));
      if (!valid) return { error: 'invalid' };
      const drop = new Set(categories);
      lfStore.setIntents(ctx.online.name, lfStore.intentsFor(ctx.online.name).filter((i) => !drop.has(i.target.type)));
      return view();
    }),
  );
  ipcMain.handle(
    'lootfilter:sounds',
    call(async () => ({ game: !!(await sounds.installDir()), custom: sounds.listCustom(gameDir()) })),
  );
  ipcMain.handle(
    'lootfilter:sound',
    call(async (raw) => {
      const reply = raw && raw.kind === 'custom' ? sounds.customSound(gameDir(), raw.file) : await sounds.gameSound(raw && raw.id);
      if (reply.code) dlog('lootfilter: som do jogo falhou', { code: reply.code });
      return reply.error ? { error: reply.error } : { mime: reply.mime, data: new Uint8Array(reply.data) };
    }),
  );
  ipcMain.handle('lootfilter:apply', call(applyToGame));
  ipcMain.handle('lootfilter:fetch-update', call(fetchUpdate));
  ipcMain.handle('lootfilter:author-list', call(authorList));
  ipcMain.handle('lootfilter:author-check', call(authorCheck));
  ipcMain.handle('lootfilter:author-open', call(authorOpen));
}

Object.assign(exports, { registerLootfilterIpc });
