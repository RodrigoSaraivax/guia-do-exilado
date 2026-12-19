'use strict';
// Minha build tab: import, the followed build and the player's stage levels. Replies are FollowReply (never throws over IPC).
// The followed build is also the Upgrader build: its PoB file (when it has one) is the one the Upgrader, Caps and Alt+T read.
const fs = require('node:fs');
const path = require('node:path');
const { app, ipcMain } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { tr } = require('../app/lang.cjs');
const { isPobXml } = require('../pob/pob-build-data.cjs');
const { pobXmlOf, withPobXml } = require('./pob-follow.cjs');
const followPob = require('./follow-pob.cjs');
// Loaded on use: it needs a running Electron app, and this module also loads in plain Node checks.
const overlays = () => require('../windowing/overlays.cjs');
const store = require('./follow-store.cjs');
const { importBuild, silentDeps } = require('./follow-import.cjs');
const { canRefresh, classifyInput } = require('./import-input.cjs');
const { FollowError, fail, toReply } = require('./follow-errors.cjs');
const { CHARACTER_PROFILE_ID } = require('../character/character-profile.cjs');

const MAX_POB_BYTES = 16 * 1024 * 1024;
const WATCH_MS = 1500;
// poe.ninja asks apps not to hammer its character pages: one refresh per click, with a gap.
const REFRESH_GAP_MS = 30000;
// Check-on-start waits for the app to settle (log reading, overlays) before going online.
const START_CHECK_DELAY_MS = 8000;

let importing = false;
let lastRefresh = 0;
let pobDir = '';
let watched = '';
// Bumped by stop: an import that was already running does not bring the build back.
let generation = 0;

function activeId() {
  return String(shared.config?.follow?.activeId || '');
}

function setActiveId(id) {
  if (activeId() === id) return;
  shared.config = { ...shared.config, follow: { ...(shared.config?.follow || {}), activeId: id } };
  shared.configStore.write(shared.config);
  overlays().broadcastConfig();
}

function changed(build) {
  overlays().send(shared.mainWin, 'follow:changed', build);
}

// Changes come only from the main window (overlays only read).
function fromMain(e) {
  return Boolean(
    shared.mainWin &&
      !shared.mainWin.isDestroyed() &&
      e.sender === shared.mainWin.webContents &&
      e.senderFrame === shared.mainWin.webContents.mainFrame,
  );
}

async function reply(work) {
  try {
    return { ok: true, data: await work() };
  } catch (err) {
    // Only the error code goes to the log: links can carry account and character names.
    dlog('seguir build: falha', { code: err instanceof FollowError ? err.code : 'error' });
    return toReply(err);
  }
}

const pobProfiles = () => (Array.isArray(shared.config?.pob?.profiles) ? shared.config.pob.profiles : []);

// null when the file is gone, not allowed or not a PoB build.
function readPob(xmlPath) {
  if (!followPob.pobPathAllowed(xmlPath, pobProfiles(), pobDir)) return null;
  try {
    const st = fs.statSync(xmlPath);
    if (st.size > MAX_POB_BYTES) return null;
    const xml = fs.readFileSync(xmlPath, 'utf8');
    return isPobXml(xml) ? { xml, mtimeMs: st.mtimeMs } : null;
  } catch {
    return null;
  }
}

// The imported PoB goes to the Upgrader builds folder; the page then lists it in Minhas builds (profile id = build id).
function withPobFile(build) {
  const xml = pobXmlOf(build);
  // Same cap as reading it back, so a written file is never refused later.
  if (!xml || !pobDir || Buffer.byteLength(xml, 'utf8') > MAX_POB_BYTES) return build;
  try {
    fs.mkdirSync(pobDir, { recursive: true });
    const xmlPath = path.join(pobDir, `follow-${build.id}.xml`);
    fs.writeFileSync(xmlPath, xml, 'utf8');
    return { ...build, pob: { profileId: build.id, xmlPath, mtimeMs: fs.statSync(xmlPath).mtimeMs } };
  } catch (err) {
    dlog('seguir build: PoB não gravado', { code: err?.code || 'erro' });
    return build;
  }
}

function follow(build) {
  generation++;
  if (!store.saveBuild(build)) fail('invalid');
  setActiveId(build.id);
  changed(build);
  watchPob(build);
  return build;
}

// The same link imported again updates that build (same id, same entry in Minhas builds); typed start levels stay.
function sameAsSaved(build) {
  const url = build.source.url;
  if (!url) return build;
  const known = store
    .listBuilds()
    .map((b) => store.loadBuild(b.id))
    .find((b) => b && b.source.url === url && b.source.kind === build.source.kind);
  if (!known) return build;
  const mine = new Map(known.stages.map((s) => [s.id, s]));
  const stages = build.stages.map((s) => {
    const old = mine.get(s.id);
    return old ? { ...s, userLevel: old.userLevel ?? s.userLevel, skipped: old.skipped === true } : s;
  });
  return withPobXml({ ...build, id: known.id, stages }, pobXmlOf(build));
}

async function importAndFollow(input, deps) {
  if (importing) fail('busy');
  importing = true;
  const started = generation;
  try {
    const imported = sameAsSaved(await importBuild(input, deps));
    // Checked before writing the PoB file, so a cancelled import leaves nothing behind.
    if (started !== generation) fail('cancelled');
    const build = withPobFile(imported);
    follow(build);
    dlog('seguir build: importada', { fonte: build.source.kind, etapas: build.stages.length, pob: Boolean(build.pob) });
    return build;
  } finally {
    importing = false;
  }
}

// Builds from a link, not changed by the player in PoB2; pasted codes and Upgrader builds update from their file.
function checksOnStart(build) {
  return Boolean(build?.source?.url) && !build.pob?.edited && !classifyInput(build.source.url).error;
}

// Key order differs between a fresh import and the saved file: compared with sorted keys.
const sorted = (v) =>
  Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;
const contentOf = (b) => JSON.stringify(sorted([b.name, b.className, b.ascendancy, b.notes, b.stages]));

// App start: the followed build is imported again from its link without any window; a failure keeps the saved one.
// Catches site updates and importer fixes (e.g. weapon set points) without "stop and follow again".
async function checkOnStart() {
  const before = activeBuild();
  if (!checksOnStart(before) || importing) return;
  const started = generation;
  lastRefresh = Date.now();
  try {
    const fresh = sameAsSaved(await importBuild(before.source.url, silentDeps()));
    // A build the player is importing right now wins: following this one would cancel it.
    if (importing || started !== generation || activeId() !== before.id || fresh.id !== before.id) return;
    if (contentOf(fresh) === contentOf(before)) return dlog('seguir build: conferida ao abrir, sem mudança', { fonte: before.source.kind });
    // The PoB XML is tied to the object it came with: the copy must carry it, or the build loses its PoB file.
    const build = withPobFile(withPobXml({ ...fresh, importedAt: before.importedAt }, pobXmlOf(fresh)));
    follow(build);
    dlog('seguir build: atualizada ao abrir', { fonte: build.source.kind, etapas: build.stages.length });
  } catch (err) {
    dlog('seguir build: conferência ao abrir falhou, mantida a salva', { code: err instanceof FollowError ? err.code : 'error' });
  }
}

// Update button (poe.ninja character): the same link imported again; changed = the PoB the site gives is different now.
async function refreshActive() {
  const before = activeBuild();
  if (!before) fail('not-found');
  if (!canRefresh(before)) fail('unsupported');
  if (importing) fail('busy');
  if (Date.now() - lastRefresh < REFRESH_GAP_MS) fail('wait');
  lastRefresh = Date.now();
  const oldXml = (before.pob && readPob(before.pob.xmlPath)?.xml) || '';
  const build = await importAndFollow(before.source.url);
  const newXml = (build.pob && readPob(build.pob.xmlPath)?.xml) || '';
  return { build, changed: !oldXml || oldXml !== newXml };
}

// Upgrader › Minhas builds: picking a build follows it (the same saved build when it was followed before).
function followProfile(profileId) {
  const id = String(profileId || '');
  // The player's own character is never followed: stop would leave it as the followed build.
  if (id === CHARACTER_PROFILE_ID) fail('invalid');
  const profile = pobProfiles().find((p) => p && p.id === id && p.xmlPath);
  if (!profile) fail('not-found');
  const pob = readPob(profile.xmlPath);
  if (!pob) fail('invalid');
  const known = store
    .listBuilds()
    .map((b) => store.loadBuild(b.id))
    .find((b) => b?.pob?.profileId === id);
  let build;
  if (!known) build = followPob.fromProfile(profile, pob.xml, { id: store.newId(), importedAt: Date.now(), mtimeMs: pob.mtimeMs });
  else if (known.pob.mtimeMs === pob.mtimeMs && known.pob.xmlPath === profile.xmlPath) build = known;
  else build = followPob.refreshFromXml({ ...known, pob: { ...known.pob, xmlPath: profile.xmlPath } }, pob.xml, pob.mtimeMs);
  return follow(build);
}

const unlink = (build) => {
  const unlinked = { ...build, pob: null };
  store.saveBuild(unlinked);
  return unlinked;
};

// The PoB file was edited (PoB2): stages read again, typed levels kept. A deleted file drops the Upgrader link.
function refreshed(build) {
  if (!build?.pob) return build;
  const file = build.pob.xmlPath;
  if (!followPob.pobPathAllowed(file, pobProfiles(), pobDir)) return unlink(build);
  let mtimeMs;
  try {
    mtimeMs = fs.statSync(file).mtimeMs;
  } catch (err) {
    return err?.code === 'ENOENT' ? unlink(build) : build;
  }
  if (mtimeMs === build.pob.mtimeMs) return build;
  // Unreadable now (PoB2 still saving it): the next change tries again.
  const pob = readPob(file);
  if (!pob) return build;
  try {
    const read = followPob.refreshFromXml(build, pob.xml, pob.mtimeMs);
    const next = { ...read, pob: { ...read.pob, edited: true } };
    store.saveBuild(next);
    dlog('seguir build: PoB editado, etapas lidas de novo', { etapas: next.stages.length });
    return next;
  } catch {
    return build;
  }
}

function watchPob(build) {
  const file = build?.pob?.xmlPath || '';
  if (file === watched) return;
  if (watched) fs.unwatchFile(watched);
  watched = file;
  if (!file) return;
  fs.watchFile(file, { interval: WATCH_MS }, () => {
    const before = store.loadBuild(activeId());
    const after = refreshed(before);
    if (after && after !== before) {
      changed(after);
      watchPob(after);
    }
  });
}

// A missing or damaged file stops following it; a file busy for a moment does not.
function activeBuild() {
  const id = activeId();
  if (!id) return null;
  const saved = store.loadBuild(id, { busy: true });
  if (saved === undefined) {
    dlog('seguir build: arquivo ocupado, mantida', { id });
    return null;
  }
  if (!saved) {
    setActiveId('');
    watchPob(null);
    return null;
  }
  const build = refreshed(saved);
  watchPob(build);
  return build;
}

// Caps on a gem and Alt+T: the followed build, one set per stage, opening on the stage of the character level.
function followBuildData() {
  const build = activeBuild();
  if (!build) {
    return { ok: false, code: 'NO_BUILD', error: tr('Você ainda não escolheu a sua build. Escolha uma na aba Build do guia.', 'You have not picked your build yet. Pick one in the Guide build tab.') };
  }
  const current = require('../windowing/follow-window.cjs').publishedStage();
  const name = (n) => tr(`Etapa ${n}`, `Stage ${n}`);
  const data = followPob.toBuildData(build, current, name);
  return { ok: true, data: { ...data, treeSpecs: data.treeSpecs.map((t) => withTreeClass(t, build)) } };
}

// Mobalytics and Maxroll trees bring neither the tree version nor the class id: the newest PoB2 tree and the class name fill them.
function withTreeClass(spec, build) {
  if (spec.treeVersion && spec.classId) return spec;
  const res = require('../pob/pob2-data.cjs').treeJson(shared.config?.pob?.pobPath, spec.treeVersion);
  if (!res.ok) return spec;
  const out = { ...spec, treeVersion: spec.treeVersion || res.data.version };
  if (out.classId) return out;
  const fold = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const cls = res.data.classes.find((c) => fold(c.name) === fold(build.className));
  if (!cls) return out;
  const asc = cls.ascendancies.findIndex((a) => fold(a.name) === fold(build.ascendancy) || fold(a.id) === fold(build.ascendancy));
  return { ...out, classId: cls.id, ascendClassId: asc >= 0 ? asc + 1 : 0 };
}

function setStageLevel(stageId, level) {
  const lv = level == null ? null : Number(level);
  if (lv !== null && !(Number.isInteger(lv) && lv >= 1 && lv <= 100)) fail('invalid');
  const build = activeBuild();
  if (!build) fail('not-found');
  const next = store.withStageLevel(build, String(stageId ?? ''), lv);
  if (!next) fail('not-found');
  if (!store.saveBuild(next)) fail('invalid');
  changed(next);
  return next;
}

function setStageSkip(stageId, skipped) {
  const build = activeBuild();
  if (!build) fail('not-found');
  const next = store.withStageSkip(build, String(stageId ?? ''), skipped === true);
  if (!next) fail('not-found');
  if (!store.saveBuild(next)) fail('invalid');
  changed(next);
  return next;
}

function stop() {
  generation++;
  setActiveId('');
  watchPob(null);
  changed(null);
}

function registerFollowIpc() {
  store.initFollowStore(path.join(app.getPath('userData'), 'follow'));
  pobDir = path.join(app.getPath('userData'), 'pob-builds');
  setTimeout(() => void checkOnStart(), START_CHECK_DELAY_MS);
  ipcMain.handle('follow:import', (e, input) =>
    fromMain(e) ? reply(() => importAndFollow(input)) : reply(() => fail('invalid')),
  );
  ipcMain.handle('follow:refresh', (e) => (fromMain(e) ? reply(refreshActive) : reply(() => fail('invalid'))));
  ipcMain.handle('follow:active', () => reply(async () => activeBuild()));
  ipcMain.handle('follow:stage-skip', (e, stageId, skipped) =>
    fromMain(e) ? reply(async () => setStageSkip(stageId, skipped)) : reply(() => fail('invalid')),
  );
  ipcMain.handle('follow:stage-level', (e, stageId, level) =>
    fromMain(e) ? reply(async () => setStageLevel(stageId, level)) : reply(() => fail('invalid')),
  );
  ipcMain.handle('follow:from-profile', (e, profileId) =>
    fromMain(e) ? reply(async () => followProfile(profileId)) : reply(() => fail('invalid')),
  );
  ipcMain.handle('follow:stop', (e) => {
    if (fromMain(e)) stop();
  });
}

Object.assign(exports, { registerFollowIpc, followBuildData, activeBuild, checksOnStart, followProfile, stop });
