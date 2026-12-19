'use strict';
// Net worth tab (/patrimonio): reads the player's public stash tabs ONLY on the Update click; nothing runs on its own.
// Only the account name goes to the trade site; prices come from poe.ninja and are saved with the items.
const fs = require('node:fs');
const { app, ipcMain } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { tr } = require('../app/lang.cjs');
const { JsonStore } = require('../host-files/store.cjs');
const overlays = require('../windowing/overlays.cjs');
const { readStash, buildPriceIndex, aggregate, cleanAccount, pricesUsable, PatrimonyError } = require('./patrimony.cjs');
const { cleanSaved, nextSaved, withTabs, readyAt, MAX_FILE_BYTES, MAX_TABS } = require('./patrimony-store.cjs');

const PRICE_PAGES = ['Currency', 'Fragments', 'Abyss', 'UncutGems', 'LineageSupportGems', 'Essences', 'SoulCores', 'Idols', 'Runes', 'Ritual', 'Expedition', 'Delirium', 'Breach', 'Verisium', 'UniqueWeapons', 'UniqueArmours', 'UniqueAccessories', 'UniqueFlasks', 'UniqueCharms', 'UniqueJewels', 'UniqueRelics', 'UniqueTablets'];
// poe.ninja pages asked at the same time.
const PRICE_PARALLEL = 4;

let store = null;
let saved = null;
let reading = null;
let progress = null;

function account() {
  return cleanAccount(shared.config?.price?.accountName);
}

function loadSaved() {
  try {
    if (fs.statSync(store.file).size > MAX_FILE_BYTES) {
      dlog('patrimônio: arquivo grande demais, ignorado');
      return null;
    }
  } catch {
    return null; // first time
  }
  return cleanSaved(store.read());
}

// Another account's reading is never shown as this one's: the screen asks for an Update instead.
function current() {
  return saved && saved.account === account() ? saved : null;
}

function state() {
  const mine = current();
  return { account: account(), league: String(shared.config?.price?.league || '').trim() || mine?.league || '', reading: !!reading, progress, saved: mine, readyAt: readyAt(saved?.lockAt || 0) };
}

function sendProgress(p) {
  progress = p;
  overlays.send(shared.mainWin, 'patrimony:progress', p);
}

async function currentLeague() {
  const chosen = String(shared.config?.price?.league || '').trim();
  if (chosen) return chosen;
  return (await shared.trade.leagues()).suggested;
}

async function loadPrices(league, signal) {
  const pages = {};
  let oldest = 0;
  const queue = [...PRICE_PAGES];
  const worker = async () => {
    while (queue.length && !signal.aborted) {
      const type = queue.shift();
      try {
        // watch: false = no background refresh of these pages after the click.
        const page = await shared.trade.ninja(league, type, false, { watch: false });
        if (!page) continue;
        pages[type] = page;
        if (page.at && (!oldest || page.at < oldest)) oldest = page.at;
      } catch (err) {
        dlog('patrimônio: preços não vieram', { type, msg: String(err?.message || err).slice(0, 120) });
      }
    }
  };
  await Promise.all(Array.from({ length: PRICE_PARALLEL }, worker));
  return { pages, at: oldest || Date.now(), ok: pricesUsable(pages, PRICE_PAGES.length) };
}

// Why a reading stopped early, kept with the partial reading.
function stopReason(err) {
  if (Number(err?.retry) > 0) return { code: 'wait', retry: Math.ceil(Number(err.retry)) };
  if (err?.code === 'login' || err?.authExpired) return { code: 'login', retry: 0 };
  if (err?.code === 'blocked') return { code: 'blocked', retry: 0 };
  return { code: 'error', retry: 0 };
}

function errorResult(err) {
  const code = err instanceof PatrimonyError ? err.code : err?.code === 'cancelled' ? 'cancelled' : err?.retry ? 'wait' : err?.authExpired ? 'login' : typeof err?.code === 'string' && /^(login|blocked)$/.test(err.code) ? err.code : 'error';
  const error =
    code === 'account'
      ? tr('Escreva o nome da sua conta (Nome#1234).', 'Type your account name (Name#1234).')
      : code === 'cancelled'
        ? tr('Leitura cancelada.', 'Reading cancelled.')
        : code === 'wait'
          ? tr(`O site pediu para esperar ${err.retry} s.`, `The site asked to wait ${err.retry} s.`)
          : code === 'prices'
            ? tr('Preços indisponíveis agora; tente de novo.', 'Prices are unavailable right now; try again.')
            : code === 'login' && err?.authExpired
              ? tr('Seu login do trade venceu. Entre de novo em Configurações → Preço.', 'Your trade login expired. Sign in again in Settings → Price.')
              : code === 'cooldown'
                ? tr(`Dá para atualizar de novo em ${Math.ceil(err.retry / 60)} min.`, `You can update again in ${Math.ceil(err.retry / 60)} min.`)
                : String(err?.message || err).slice(0, 300);
  return { ok: false, code, error, ...(code === 'wait' || code === 'cooldown' ? { retry: Number(err.retry) || 0 } : {}), data: state() };
}

async function refresh(sender) {
  if (reading) return { ok: false, code: 'busy', error: tr('Já está lendo suas abas.', 'Already reading your tabs.'), data: state() };
  const wait = readyAt(saved?.lockAt || 0) - Date.now();
  if (wait > 0) return errorResult(new PatrimonyError('cooldown', '', { retry: Math.ceil(wait / 1000) }));
  const acc = account();
  if (!acc) return errorResult(new PatrimonyError('account'));
  const controller = new AbortController();
  reading = controller;
  cancelOnReload(sender);
  try {
    sendProgress({ stage: 'prices', cat: '', step: 0, steps: 0, items: 0, itemsTotal: 0, etaS: 0 });
    const league = await currentLeague();
    const prices = await loadPrices(league, controller.signal);
    if (controller.signal.aborted) throw new PatrimonyError('cancelled');
    // Without prices the reading would be worth nothing: stop before any trade request.
    if (!prices.ok) throw new PatrimonyError('prices');
    const r = await readStash({ trade: shared.trade, league, account: acc, signal: controller.signal, onProgress: sendProgress });
    const index = buildPriceIndex(prices.pages);
    const items = aggregate(r.listings, index);
    const partial = r.partial ? stopReason(r.error) : null;
    saved = nextSaved(saved, { league, account: acc, at: Date.now(), pricesAt: prices.at, exPerDiv: index.exPerDiv, unread: r.unread, capped: r.capped, partial, items });
    store.write(saved);
    dlog('patrimônio: leitura', { itens: items.length, pedidos: r.requests, naoLidos: r.unread, teto: r.capped, parcial: partial?.code, status: r.error?.status });
    return { ok: true, data: state() };
  } catch (err) {
    dlog('patrimônio: leitura parou', { code: err?.code, status: err?.status, retry: err?.retry, msg: String(err?.message || err).slice(0, 120) });
    return errorResult(err);
  } finally {
    reading = null;
    progress = null;
    overlays.send(shared.mainWin, 'patrimony:progress', { stage: 'done', cat: '', step: 0, steps: 0, items: 0, itemsTotal: 0, etaS: 0 });
  }
}

// A reload or a closed window never sends cancel: the reading stops with the page.
const watchedPages = new WeakSet();
function cancelOnReload(wc) {
  if (!wc || watchedPages.has(wc)) return;
  watchedPages.add(wc);
  const stop = () => reading?.abort();
  wc.on('render-process-gone', stop);
  wc.on('destroyed', stop);
  wc.on('did-start-navigation', (details, _url, isInPlace, isMainFrame) => {
    const mainFrame = details?.isMainFrame ?? isMainFrame;
    const samePage = details?.isSameDocument ?? isInPlace;
    if (mainFrame && !samePage) stop();
  });
}

function registerPatrimonyIpc() {
  store = new JsonStore(app.getPath('userData'), 'patrimony', (p) => dlog('patrimônio: problema no arquivo', p));
  saved = loadSaved();
  ipcMain.handle('patrimony:state', () => state());
  ipcMain.handle('patrimony:refresh', (e) => refresh(e.sender));
  ipcMain.on('patrimony:cancel', () => reading?.abort());
  ipcMain.handle('patrimony:set-tabs', (_e, off) => {
    if (!current()) return state();
    saved = withTabs(saved, Array.isArray(off) ? off.slice(0, MAX_TABS) : []);
    store.write(saved);
    return state();
  });
}

Object.assign(exports, { registerPatrimonyIpc });
