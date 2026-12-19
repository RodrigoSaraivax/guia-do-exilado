'use strict';
// Live search wiring: the searches, the recent listings (memory only), the card over the game and the Windows notification.
// Listing tokens never leave this process; every action on a listing is one player click.
const { app, ipcMain, Notification } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { tr } = require('../app/lang.cjs');
const { foregroundInfo } = require('../app/win32.cjs');
const mainWindow = require('../windowing/main-window.cjs');
const liveWindow = require('../windowing/live-window.cjs');
const tradeAuth = require('./trade-auth.cjs');
const { assertLiveSocketUrl, liveCookieHeader } = require('../app/security.cjs');
const { sendWhisper } = require('./trade-ipc.cjs');
const { JsonStore } = require('../host-files/store.cjs');
const { LIVE_WAIT_MS } = require('./trade.cjs');
const { LiveSearches, LiveError, parseLink, readSaved, validPrice, LEAGUE_RE, WARN_MS, MAX_SEARCHES, MAX_SAVED, RUN_MS } = require('./trade-live.cjs');

const { SITE } = require('./trade-site.cjs');
const MAX_FOUND = 30;
const CARD_ROWS = 3;
// A listing with no hideout token stays on the card this long.
const CARD_ROW_MS = 2 * 60 * 1000;
const CARD_TICK_MS = 5000;
// The warning timer may fire a little early.
const WARN_SLACK_MS = 5000;
const QUERY_MAX_CHARS = 50_000;
// A click this soon after the card appeared (or a row arrived) may have been meant for the game.
const MISCLICK_MS = 700;
const DISMISSED_MAX = 200;

let live = null;
// The last write of the saved searches failed (the tab shows a short warning).
let saveFailed = false;
// Currency id → name and picture, from the site data the price check already keeps.
let currencies = new Map();
let currencyLoad = null;
let found = [];
const dismissed = new Set();
let tick = null;

// Created on first use: shared.trade exists only after start-up. The saved searches come back turned off.
function getLive() {
  if (live) return live;
  let store = null;
  try {
    store = new JsonStore(app.getPath('userData'), 'live-searches', (p) => dlog('busca ao vivo: problema no arquivo', p));
  } catch (err) {
    // The searches still work, only in memory until the app closes.
    dlog('busca ao vivo: arquivo indisponível', { msg: String(err?.message || err) });
    saveFailed = true;
  }
  live = new LiveSearches({ openSocket, fetchNew, canSign: () => tradeAuth.canSign(), onChange: push, onFound, onWarn, onSave: (searches) => saveSearches(store, searches), log: dlog });
  live.restore(readSaved(store?.read() ?? null));
  return live;
}

function saveSearches(store, searches) {
  let ok = false;
  try {
    ok = !!store?.write({ version: 1, searches });
  } catch (err) {
    dlog('busca ao vivo: buscas não gravaram', { msg: String(err?.message || err) });
  }
  if (ok === !saveFailed) return;
  saveFailed = !ok;
  // State replies already carry the flag; push covers changes nobody asked for.
  push();
}

// The same cookies and user agent the login window got from the site (Cloudflare ties its pass to them).
async function openSocket(url) {
  // The site asked to wait (429): the socket waits too.
  if ((shared.trade?.liveBlockedUntil() || 0) > Date.now()) throw new Error('rate limited');
  // The session only ever goes to the official live search address, with only the cookies it needs.
  const target = assertLiveSocketUrl(url);
  const ses = tradeAuth.authSession();
  const cookies = await ses.cookies.get({ url: SITE });
  return new WebSocket(target, { headers: { Origin: SITE, 'User-Agent': ses.getUserAgent(), Cookie: liveCookieHeader(cookies) } });
}

function fetchNew(search, { ids, token }) {
  if (ids) return shared.trade.fetchListings(ids, search.searchId, { maxWaitMs: LIVE_WAIT_MS });
  return shared.trade.fetchLiveBatch(token, search.searchId);
}

function loadCurrencies() {
  currencyLoad ??= readCurrencies().finally(() => (currencyLoad = null));
  return currencyLoad;
}

async function readCurrencies() {
  try {
    const data = await shared.trade.data();
    const next = new Map();
    for (const g of data?.static ?? []) {
      for (const e of g.entries ?? []) {
        if (typeof e.id === 'string' && !next.has(e.id)) next.set(e.id, { text: String(e.text || e.id), image: typeof e.image === 'string' && e.image.startsWith('/') ? 'https://web.poecdn.com' + e.image : '' });
      }
    }
    currencies = next;
    // Rows already on screen get their currency pictures.
    if (live && next.size) push();
  } catch (err) {
    dlog('busca ao vivo: moedas não carregaram', { msg: err?.message });
  }
}

// Looked up when shown, so rows that came before the currency data still get it; a failed load is tried again.
function priceOf(p) {
  if (!p || !Number.isFinite(Number(p.amount))) return null;
  if (!currencies.size) void loadCurrencies();
  const id = String(p.currency || '');
  const c = currencies.get(id);
  return { amount: Number(p.amount), currency: id, text: c?.text || id, image: c?.image || '' };
}

function tokenExp(token) {
  try {
    return Number(JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8')).exp) * 1000 || 0;
  } catch {
    return 0;
  }
}

// Only what the hover tooltip draws (same fields the price check tooltip reads).
const TIP_FIELDS = ['name', 'typeLine', 'baseType', 'rarity', 'frameType', 'ilvl', 'icon', 'corrupted', 'mirrored', 'sanctified', 'identified',
  'stackSize', 'maxStackSize', 'properties', 'requirements', 'sockets', 'socketedItems', 'enchantMods', 'runeMods', 'implicitMods',
  'fracturedMods', 'desecratedMods', 'explicitMods', 'craftedMods', 'mutatedMods', 'descrText', 'secDescrText', 'flavourText'];

function tipItem(it) {
  const out = {};
  for (const k of TIP_FIELDS) if (it[k] !== undefined) out[k] = it[k];
  if (out.icon && !/^https:\/\/web\.poecdn\.com\//.test(out.icon)) delete out.icon;
  return out;
}

function toRow(search, r, at) {
  const l = r.listing || {};
  const it = r.item || {};
  const travelToken = typeof l.hideout_token === 'string' ? l.hideout_token : '';
  const whisper = typeof l.whisper === 'string' && /^@\S+ \S/.test(l.whisper) && !/[\x00-\x09\x0b\x0c\x0e-\x1f\x7f]/.test(l.whisper) ? l.whisper.split(/\r?\n/)[0].slice(0, 256) : '';
  return {
    key: String(r.id),
    searchId: search.id,
    searchName: search.name || search.league,
    at,
    name: String(it.name || '').slice(0, 80),
    typeLine: String(it.typeLine || it.baseType || '').slice(0, 80),
    rarity: String(it.rarity || ''),
    icon: /^https:\/\/web\.poecdn\.com\//.test(it.icon || '') ? it.icon : '',
    ilvl: Number(it.ilvl) || 0,
    price: l.price && Number.isFinite(Number(l.price.amount)) ? { amount: Number(l.price.amount), currency: String(l.price.currency || '') } : null,
    online: !!l.account?.online,
    travelToken,
    whisper,
    tokenExp: tokenExp(travelToken),
    item: tipItem(it),
  };
}

// The renderer never receives the hideout token.
function view({ travelToken, whisper, ...row }) {
  return { ...row, price: priceOf(row.price), canTravel: !!travelToken, canWhisper: !!whisper };
}

// A hideout token lasts until its own expiry; without one (or unreadable), the row stays CARD_ROW_MS.
function onCard(r, now) {
  return r.travelToken && r.tokenExp ? r.tokenExp > now : now - r.at < CARD_ROW_MS;
}

function cardRows(now) {
  return found.filter((r) => !dismissed.has(r.key) && onCard(r, now));
}

// Keeps only the keys that still point at something.
function pruneDismissed() {
  if (dismissed.size <= DISMISSED_MAX) return;
  const alive = new Set([...found.map((r) => r.key), ...(live ? live.list().map(warnKey) : [])]);
  for (const k of dismissed) if (!alive.has(k)) dismissed.delete(k);
}

function warnKey(s) {
  return `warn:${s.id}:${s.expiresAt}`;
}

function warnings(now) {
  return (live ? live.list() : [])
    .filter((s) => s.status !== 'paused' && s.expiresAt && s.expiresAt - now <= WARN_MS + WARN_SLACK_MS && !dismissed.has(warnKey(s)))
    .map((s) => ({ id: s.id, name: s.name || s.league, expiresAt: s.expiresAt }));
}

// The max price gets the currency's name and picture too.
function searchList() {
  return live ? live.list().map((s) => ({ ...s, maxPrice: s.maxPrice ? priceOf(s.maxPrice) : null })) : [];
}

function state() {
  return { searches: searchList(), found: found.map(view), max: MAX_SEARCHES, maxSaved: MAX_SAVED, runMs: RUN_MS, warnMs: WARN_MS, saveFailed };
}

function cardPayload() {
  const now = Date.now();
  const rows = cardRows(now);
  const cfg = shared.config?.live || {};
  return {
    searches: searchList(),
    rows: rows.slice(0, CARD_ROWS).map(view),
    more: Math.max(0, rows.length - CARD_ROWS),
    warnings: warnings(now),
    sound: cfg.sound !== false,
    volume: Number.isFinite(cfg.volume) ? Math.max(0, Math.min(1, cfg.volume)) : 0.6,
  };
}

// While the card has something that expires, it is refreshed so old rows and warnings leave on their own.
function refreshCard(opts) {
  pruneDismissed();
  const payload = cardPayload();
  const busy = payload.rows.length || payload.warnings.length;
  if (busy && !tick) tick = setInterval(() => refreshCard(), CARD_TICK_MS);
  else if (!busy && tick) {
    clearInterval(tick);
    tick = null;
  }
  liveWindow.updateLive(payload, opts);
}

function push() {
  const s = state();
  if (shared.mainWin && !shared.mainWin.isDestroyed()) shared.mainWin.webContents.send('live:state', s);
  // The price window only shows the search list: no item boxes.
  if (shared.priceWin && !shared.priceWin.isDestroyed()) shared.priceWin.webContents.send('live:state', { ...s, found: s.found.map(({ item, ...r }) => r) });
  refreshCard();
}

function cardWanted() {
  return shared.config?.live?.card !== false && !!foregroundInfo().poeFocused;
}

function describe(row) {
  const item = [row.name, row.typeLine].filter(Boolean).join(' ');
  const price = priceOf(row.price);
  return price ? `${item} · ${price.amount} ${price.text}` : item;
}

function onFound(searchId, listings) {
  const s = getLive().get(searchId);
  if (!s) return;
  const at = Date.now();
  const rows = listings.map((r) => toRow(s, r, at)).filter((r) => r.key);
  if (!rows.length) return;
  const keys = new Set(rows.map((r) => r.key));
  found = [...rows, ...found.filter((r) => !keys.has(r.key))].slice(0, MAX_FOUND);
  push();
  if (cardWanted() && cardRows(at).length) return refreshCard({ show: true, ding: true });
  const title = rows.length > 1 ? tr(`${rows.length} anúncios novos`, `${rows.length} new listings`) : tr('Anúncio novo', 'New listing');
  notify(`${title} · ${s.name || s.league}`, describe(rows[0]));
}

function onWarn(searchId) {
  const s = getLive().get(searchId);
  if (!s) return;
  dlog('busca ao vivo: aviso de pausa', { id: s.id });
  if (cardWanted()) return refreshCard({ show: true, ding: false });
  refreshCard();
  const name = s.name || s.league;
  notify(tr('Busca ao vivo pausa em 2 min', 'Live search pauses in 2 min'), tr(`${name}: renove na aba Busca ao vivo.`, `${name}: renew it in the Live search tab.`));
}

function notify(title, body) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body });
  n.on('click', openTab);
  n.show();
}

function openTab() {
  mainWindow.showMain();
  const wc = shared.mainWin && !shared.mainWin.isDestroyed() ? shared.mainWin.webContents : null;
  if (wc) void wc.executeJavaScript("location.hash = '#/ferramentas?tab=live'").catch(() => null);
}

function liveMessage(err) {
  switch (err?.code) {
    case 'full':
      return tr(`Limite de ${MAX_SEARCHES} buscas ligadas. Desligue ou apague uma antes.`, `Limit of ${MAX_SEARCHES} searches on. Turn one off or delete it first.`);
    case 'saved-full':
      return tr(`Limite de ${MAX_SAVED} buscas guardadas. Apague uma para adicionar outra.`, `Limit of ${MAX_SAVED} saved searches. Delete one to add another.`);
    case 'duplicate':
      return tr('Essa busca já está na lista.', 'This search is already on the list.');
    case 'missing':
      return tr('Essa busca não está mais na lista.', 'This search is no longer on the list.');
    case 'invalid':
      return tr('Link de busca do trade inválido.', 'Invalid trade search link.');
    case 'query':
      return tr('Essa busca não pode virar busca ao vivo.', 'This search cannot become a live search.');
    case 'price':
      return tr('Preço máximo inválido.', 'Invalid maximum price.');
    case 'complex':
      return tr('O site achou essa busca grande demais. Confira se está com a conta do trade conectada ou tire alguns filtros da busca.', 'The site says this search is too big. Check that you are signed in to the trade site, or remove some filters from the search.');
    case 'login':
      return tr('Entre na sua conta do trade para usar a busca ao vivo.', 'Sign in to the trade site to use live search.');
    case 'game':
      return tr('Abra o jogo para usar a busca ao vivo.', 'Open the game to use live search.');
    default:
      return String(err?.message || err);
  }
}

// From the price check: its search plus the player's maximum price (already inside the query).
function checkQuery(league, query, maxPrice) {
  if (typeof league !== 'string' || !LEAGUE_RE.test(league)) throw new LiveError('query');
  if (!query || typeof query !== 'object' || Array.isArray(query) || JSON.stringify(query).length > QUERY_MAX_CHARS) throw new LiveError('query');
  const price = validPrice(maxPrice);
  if (!price) throw new LiveError('price');
  return price;
}

function rowOf(key) {
  const row = found.find((r) => r.key === String(key ?? ''));
  if (!row) throw new Error(tr('Esse anúncio não está mais na lista.', 'This listing is no longer on the list.'));
  return row;
}

function checkClick(row) {
  const now = Date.now();
  if (now - row.at < MISCLICK_MS || now - liveWindow.liveShownAt() < MISCLICK_MS) throw new Error(tr('O anúncio acabou de aparecer: clique de novo.', 'The listing just showed up: click again.'));
}

// Searches only run with the game open (they pause when it closes).
function needGame() {
  if (shared.gameMissing) throw new LiveError('game');
}

function registerTradeLiveIpc() {
  const call = (fn) => async (_e, ...args) => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (err) {
      dlog('busca ao vivo: erro', { msg: err?.message, code: err?.code, status: err?.status });
      return { ok: false, error: liveMessage(err), retry: err?.retry || 0 };
    }
  };
  ipcMain.handle(
    'live:state',
    call(() => {
      getLive();
      return state();
    }),
  );
  ipcMain.handle(
    'live:add-link',
    call(async (url, name) => {
      const parsed = parseLink(url);
      if (!parsed || !LEAGUE_RE.test(parsed.league)) throw new LiveError('invalid');
      needGame();
      if (!(await tradeAuth.canSign())) throw new LiveError('login');
      // A link that carries the query needs a search id from the site before the live socket can open.
      let searchId = parsed.searchId;
      if (parsed.query) {
        getLive().checkRoom();
        searchId = await shared.trade.search(parsed.league, parsed.query).then(
          (s) => s.id,
          (err) => {
            throw shared.trade._isComplexityError(err) ? new LiveError('complex') : err;
          },
        );
      }
      await getLive().add({ league: parsed.league, searchId, name: String(name ?? '') });
      return state();
    }),
  );
  ipcMain.handle(
    'live:add-query',
    call(async (league, query, name, maxPrice) => {
      const price = checkQuery(league, query, maxPrice);
      needGame();
      if (!(await tradeAuth.canSign())) throw new LiveError('login');
      getLive().checkRoom();
      const s = await shared.trade.search(league, query);
      await getLive().add({ league, searchId: s.id, name: String(name ?? ''), maxPrice: price });
      return state();
    }),
  );
  ipcMain.handle(
    'live:renew',
    call(async (id) => {
      needGame();
      await getLive().renew(String(id ?? ''));
      return state();
    }),
  );
  // Turning on a stopped search: same rules as adding it (game open, signed in, at most MAX_SEARCHES on).
  ipcMain.handle(
    'live:start',
    call(async (id) => {
      needGame();
      if (!(await tradeAuth.canSign())) throw new LiveError('login');
      await getLive().renew(String(id ?? ''));
      return state();
    }),
  );
  ipcMain.handle(
    'live:start-all',
    call(async () => {
      needGame();
      if (!(await tradeAuth.canSign())) throw new LiveError('login');
      if (!(await getLive().startAll()) && getLive().list().some((s) => s.status === 'paused')) throw new LiveError('full');
      return state();
    }),
  );
  ipcMain.handle(
    'live:remove',
    call((id) => {
      getLive().remove(String(id ?? ''));
      return state();
    }),
  );
  ipcMain.handle(
    'live:clear-found',
    call(() => {
      found = [];
      dismissed.clear();
      push();
      return state();
    }),
  );
  // The site's "Travel to Hideout": the existing request, with its one-per-5-s limit.
  ipcMain.handle(
    'live:travel',
    call(async (key) => {
      const row = rowOf(key);
      if (!row.travelToken || (row.tokenExp && row.tokenExp <= Date.now())) throw new Error(tr('O anúncio expirou. Abra a busca no site.', 'The listing expired. Open the search on the site.'));
      checkClick(row);
      const r = await shared.trade.travelToHideout(row.travelToken);
      if (r.success) dismissed.add(row.key);
      refreshCard();
      return r;
    }),
  );
  // Sent in the game's chat, like the price check whisper.
  ipcMain.handle(
    'live:whisper',
    call(async (key) => {
      const row = rowOf(key);
      if (!row.whisper) throw new Error(tr('Esse anúncio não tem sussurro.', 'This listing has no whisper.'));
      if (!foregroundInfo().poeFocused) throw new Error(tr('Abra o jogo para sussurrar.', 'Open the game to whisper.'));
      checkClick(row);
      const sent = await sendWhisper(row.whisper);
      if (sent === 'busy') throw new Error(tr('Aguarde um instante.', 'Wait a moment.'));
      if (sent === 'failed') throw new Error(tr('O jogo saiu da frente antes do sussurro. Clique de novo.', 'The game lost focus before the whisper. Click again.'));
      dismissed.add(row.key);
      refreshCard();
      return true;
    }),
  );
  ipcMain.on('live:dismiss', (_e, key) => {
    const k = String(key ?? '');
    if (found.some((r) => r.key === k) || k.startsWith('warn:')) dismissed.add(k.slice(0, 120));
    refreshCard();
  });
  ipcMain.on('live:open-tab', () => openTab());
  liveWindow.registerLiveWindowIpc({
    // Closing the card drops what it showed; the listings stay in the tab.
    onClose: () => {
      const now = Date.now();
      for (const r of cardRows(now)) dismissed.add(r.key);
      for (const w of warnings(now)) dismissed.add(warnKey(w));
      refreshCard();
    },
  });
  // The game closed: live searches stop until the player renews them.
  shared.onGameGone.push(() => {
    if (live) live.pauseAll('game');
  });
}

function stopTradeLive() {
  if (live) live.stopAll();
  if (tick) clearInterval(tick);
  tick = null;
}

// Signed out: open sockets would keep the old cookie until they drop.
function pauseLiveForLogout() {
  if (live) live.pauseAll('login');
}

Object.assign(exports, { registerTradeLiveIpc, stopTradeLive, pauseLiveForLogout });
