'use strict';
// Faction war wiring: the watcher, today's history, the tab (/castelos), the card over the game and the Windows notification.
// Only reads GGG's public castle file: nothing from the game or the player is sent. The trade login is only read locally for the account name.
const { app, ipcMain, net, Notification } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { tr } = require('../app/lang.cjs');
const { JsonStore } = require('../host-files/store.cjs');
const mainWindow = require('../windowing/main-window.cjs');
const overlays = require('../windowing/overlays.cjs');
const castlesWindow = require('../windowing/castles-window.cjs');
const { CastlesWatcher, NotifyOnce, countFactions, pickNotifications, pickAlerts, isMine, cleanAccount, cleanLeague, LEAGUE_RE } = require('./castles.cjs');
const { CastlesHistory } = require('./castles-history.cjs');
const tradeAuth = require('../trade/trade-auth.cjs');

// The league the API answered for on 17/12/2026; used while the price check follows the suggested league.
const DEFAULT_LEAGUE = 'Conquerors of Wraeclast';

let watcher = null;
let history = null;
let watching = false;
const notified = new NotifyOnce();

function cfg() {
  return shared.config?.castles || {};
}

// Account picked from the trade login when the player typed none (castles or price check).
let tradeAccount = '';

// The trade profile link writes Name-1234; the castle file uses Name#1234.
function profileToAccount(profile) {
  const m = /^(.+)-(\d{4})$/.exec(String(profile || '').trim());
  return m ? `${m[1]}#${m[2]}` : '';
}

function account() {
  return cleanAccount(cfg().account) || cleanAccount(shared.config?.price?.accountName) || tradeAccount;
}

async function refreshTradeAccount() {
  try {
    const s = await tradeAuth.status();
    const next = s.loggedIn ? cleanAccount(profileToAccount(s.account)) : '';
    if (next === tradeAccount) return;
    tradeAccount = next;
    watcher?.update();
    push();
  } catch (err) {
    dlog('castelos: conta do trade não veio', { msg: String(err?.message || err).slice(0, 120) });
  }
}

function currentLeague() {
  return String(cfg().league || '').trim() || String(shared.config?.price?.league || '').trim() || DEFAULT_LEAGUE;
}

// Checks run only while something needs them: the tab, the card or a notification with the account set.
function wants() {
  const c = cfg();
  return watching || c.card === true || (!!account() && (c.notifyAttack !== false || c.notifyLost !== false));
}

function errorText(code) {
  switch (code) {
    case 'timeout':
    case 'network':
      return tr('Sem conexão com o site da GGG. O app tenta de novo em alguns minutos.', 'No connection to the GGG site. The app tries again in a few minutes.');
    case 'shape':
    case 'size':
      return tr('Os dados da guerra vieram num formato diferente. Mostrando a última leitura que deu certo.', 'The war data came in a different format. Showing the last reading that worked.');
    case 'league':
      return tr('Nome de liga inválido.', 'Invalid league name.');
    default:
      return tr('O site da GGG não respondeu agora. O app tenta de novo em alguns minutos.', 'The GGG site did not answer right now. The app tries again in a few minutes.');
  }
}

function state() {
  const v = watcher.view();
  const h = history.view(v.league);
  const s = { status: v.status, league: v.league, leagues: v.leagues, updatedAt: v.updatedAt, fetchedAt: v.fetchedAt, nextAt: v.nextAt, castles: v.castles, events: h.events, dayStart: h.dayStart, account: account(), known: history.has(v.league || cleanLeague(currentLeague())) };
  return v.status === 'error' ? { ...s, error: errorText(v.error) } : s;
}

function cardState() {
  const v = watcher.view();
  const me = account();
  const mine = me ? v.castles.filter((c) => isMine(c.account, me)).map((c) => ({ index: c.index, faction: c.faction, underAttack: c.underAttack })) : [];
  return { status: v.status, counts: countFactions(v.castles), account: me, mine };
}

function push() {
  if (!watcher) return;
  overlays.send(shared.mainWin, 'castles:state', state());
  castlesWindow.updateCastlesCard(cardState());
}

function onUpdate({ league, castles, events, near = [], friends = [] }) {
  void refreshTradeAccount();
  history.record(league, events, castles);
  if (league !== watcher.league) return;
  const list = pickNotifications(events, castles, cfg(), notified);
  if (events.some((e) => e.mine && (e.kind === 'lost' || e.kind === 'attacked'))) castlesWindow.resetCastlesDismissed();
  for (const ev of list) notifyEvent(ev);
  for (const a of pickAlerts(near, 'near', cfg(), notified)) notifyNear(a);
  for (const a of pickAlerts(friends, 'friend', cfg(), notified)) notifyFriend(a);
}

function show(title, body) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body });
  n.on('click', openTab);
  n.show();
}

function notifyNear(a) {
  show(tr('A guerra chegou perto', 'The war is getting close'), tr(`O Castelo ${a.index}, vizinho do seu, agora é dos ${a.faction}.`, `Castle ${a.index}, next to yours, now belongs to the ${a.faction}.`));
}

function notifyFriend(a) {
  show(tr(`${a.account} perdeu um castelo`, `${a.account} lost a castle`), tr(`O Castelo ${a.index} agora é dos ${a.faction}.`, `Castle ${a.index} now belongs to the ${a.faction}.`));
}

function notifyEvent(ev) {
  if (!Notification.isSupported()) return;
  const n =
    ev.kind === 'lost'
      ? new Notification({ title: tr('Você perdeu um castelo', 'You lost a castle'), body: tr(`O Castelo ${ev.index} agora é dos ${ev.faction}.`, `Castle ${ev.index} now belongs to the ${ev.faction}.`) })
      : new Notification({ title: tr('Seu castelo está sob ataque', 'Your castle is under attack'), body: tr(`Castelo ${ev.index} (${ev.faction}).`, `Castle ${ev.index} (${ev.faction}).`) });
  n.on('click', openTab);
  n.show();
}

function openTab() {
  mainWindow.showMain();
  const wc = shared.mainWin && !shared.mainWin.isDestroyed() ? shared.mainWin.webContents : null;
  if (!wc) return;
  const go = () => void wc.executeJavaScript("location.hash = '#/castelos'").catch((err) => dlog('castelos: abrir a aba falhou', { msg: String(err?.message || err).slice(0, 120) }));
  // A notification clicked right after start-up: wait for the page, or the hash is lost.
  if (wc.isLoading()) wc.once('did-finish-load', go);
  else go();
}

async function candidateLeagues() {
  try {
    const r = await shared.trade?.leagues();
    return (r?.list || []).map((l) => String(l?.id || ''));
  } catch (err) {
    dlog('castelos: ligas do trade não vieram', { msg: String(err?.message || err).slice(0, 120) });
    return [];
  }
}

// Same path as the price window: saved by the main process and sent to every window.
function saveLeague(league) {
  shared.config = shared.config || {};
  shared.config.castles = { ...cfg(), league };
  shared.configStore?.write(shared.config);
  overlays.broadcastConfig();
}

// A reload or crash never sends watch(false): stop the tab-driven checks when the page goes away.
const watchedPages = new WeakSet();
function resetWatchOnReload(wc) {
  if (!wc || watchedPages.has(wc)) return;
  watchedPages.add(wc);
  const reset = () => {
    if (!watching) return;
    watching = false;
    watcher?.update();
  };
  wc.on('render-process-gone', reset);
  wc.on('destroyed', reset);
  wc.on('did-start-navigation', (details, _url, isInPlace, isMainFrame) => {
    const mainFrame = details?.isMainFrame ?? isMainFrame;
    const samePage = details?.isSameDocument ?? isInPlace;
    if (mainFrame && !samePage) reset();
  });
}

function registerCastlesIpc() {
  history = new CastlesHistory({ store: new JsonStore(app.getPath('userData'), 'castles-history', (p) => dlog('castelos: problema no histórico', p)), log: dlog });
  watcher = new CastlesWatcher({
    fetch: (url, opts) => net.fetch(url, opts),
    timers: { set: (fn, ms) => setTimeout(fn, ms), clear: (t) => clearTimeout(t) },
    log: dlog,
    getLeague: currentLeague,
    getAccount: account,
    getFollowed: () => cfg().follow,
    wants,
    onUpdate,
    onChange: push,
  });
  ipcMain.handle('castles:state', () => state());
  ipcMain.handle('castles:refresh', async () => {
    await watcher.refresh();
    return state();
  });
  ipcMain.handle('castles:set-league', (_e, league) => {
    const name = String(league ?? '').trim();
    if (name && !LEAGUE_RE.test(name)) throw new Error(tr('Nome de liga inválido.', 'Invalid league name.'));
    saveLeague(name);
    watcher.update();
    push();
    return state();
  });
  ipcMain.on('castles:watch', (e, on) => {
    watching = on === true;
    resetWatchOnReload(e.sender);
    watcher.update();
    if (!watching) return;
    void candidateLeagues().then((list) => watcher.checkLeagues(list));
    void refreshTradeAccount();
  });
  ipcMain.on('castles:open-tab', () => openTab());
  castlesWindow.registerCastlesWindowIpc();
}

function startCastles() {
  watcher?.start();
}

function stopCastles() {
  watcher?.stop();
}

// From config:set: the league, the account, the card or a notification switch may have changed.
function castlesConfigChanged(prev) {
  if (!watcher) return;
  const before = prev?.castles || {};
  const now = cfg();
  if (before.card !== true && now.card === true) castlesWindow.resetCastlesDismissed();
  const keys = ['account', 'league', 'card', 'notifyAttack', 'notifyLost'];
  const price = (c) => `${c?.price?.league ?? ''}|${c?.price?.accountName ?? ''}`;
  if (keys.every((k) => before[k] === now[k]) && price(prev) === price(shared.config)) return;
  watcher.update();
  push();
}

Object.assign(exports, { registerCastlesIpc, startCastles, stopCastles, castlesConfigChanged });
