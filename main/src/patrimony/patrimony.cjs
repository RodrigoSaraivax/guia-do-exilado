'use strict';
// Net worth of the player's PUBLIC stash tabs: a few trade searches filtered by the account, then the listings in pages of 10.
// Pure: the trade client, the clock and the cancel signal come in, so scripts/test-patrimony.mjs runs it in plain Node.

// Hard cap per click, searches and listing pages together (GGG counts every request).
const MAX_REQUESTS = 70;
// Free slots left in every rate rule, so a Ctrl+D in the middle of a reading still goes out at once.
const RESERVE = 2;
// Longest wait for a free slot per request (same as the upgrade search).
const WAIT_MS = 15_000;
const PAGE = 10;
// The site returns at most 100 ids per search.
const SEARCH_IDS = 100;
const MAX_TEXT = 80;
const MAX_TAB = 40;
const MAX_QTY = 1_000_000;
const ICON_HOST = 'https://web.poecdn.com/';
const ACCOUNT_RE = /^[^#\s][^#]{1,40}#\d{4}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;

// `split` = a second search with the order reversed when there are more than 100 (never more than two).
const SEARCHES = [
  { id: 'currency', filters: { type_filters: { filters: { category: { option: 'currency' } } } }, split: true },
  { id: 'fragment', filters: { type_filters: { filters: { category: { option: 'map.fragment' } } } }, split: true },
  { id: 'unique', filters: { type_filters: { filters: { rarity: { option: 'unique' } } } }, split: true },
  // Everything else; its total is the count of all listed items.
  { id: 'all', filters: {}, split: false },
];

class PatrimonyError extends Error {
  constructor(code, message, extra = {}) {
    super(message || code);
    this.code = code;
    Object.assign(this, extra);
  }
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function cleanText(v, max = MAX_TEXT) {
  const s = typeof v === 'string' ? v.trim() : '';
  return s && s.length <= max && !CONTROL.test(s) ? s : '';
}

function cleanAccount(v) {
  const a = cleanText(v, 64);
  return ACCOUNT_RE.test(a) ? a : '';
}

function cleanIcon(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  return s.startsWith(ICON_HOST) && s.length <= 600 && !/[\s"'<>\\]/.test(s) ? s : '';
}

function buildQuery(search, account, order) {
  return {
    query: { status: { option: 'any' }, filters: { ...structuredClone(search.filters), trade_filters: { filters: { account: { input: account } } } } },
    sort: { price: order },
  };
}

// One fetch result -> the item and its tab, or null when it is not a stash listing.
function readListing(r) {
  const it = r?.item;
  const tab = cleanText(r?.listing?.stash?.name, MAX_TAB);
  if (!isObj(it) || !tab) return null;
  const unique = it.rarity === 'Unique' || it.frameType === 3;
  const base = cleanText(it.baseType) || cleanText(it.typeLine);
  // Currency has no name; uniques and rares do.
  const name = cleanText(it.name) || cleanText(it.typeLine) || base;
  if (!name) return null;
  const stack = Number(it.stackSize);
  const qty = Number.isInteger(stack) && stack > 0 ? Math.min(stack, MAX_QTY) : 1;
  const rarity = cleanText(it.rarity, 16);
  return { name, base, unique, rarity, qty, icon: cleanIcon(it.icon), tab };
}

// poe.ninja pages ({ [type]: { lines, rates } }) -> name lookups in Divine.
function buildPriceIndex(pages) {
  const byName = new Map();
  const uniques = new Map();
  const uniqueByName = new Map();
  let exPerDiv = 0;
  for (const [type, page] of Object.entries(isObj(pages) ? pages : {})) {
    if (!isObj(page) || !isObj(page.lines)) continue;
    if (!exPerDiv && Number(page.rates?.exalted) > 0) exPerDiv = Number(page.rates.exalted);
    const unique = type.startsWith('Unique');
    for (const line of Object.values(page.lines)) {
      const div = Number(line?.value);
      const name = cleanText(line?.name).toLowerCase();
      if (!name || !(div > 0) || !Number.isFinite(div)) continue;
      const entry = { div, kind: unique ? 'unique' : type };
      if (!unique) {
        if (!byName.has(name)) byName.set(name, entry);
        continue;
      }
      const base = cleanText(line.base).toLowerCase();
      if (base) uniques.set(`${name}|${base}`, entry);
      // Same unique on several bases: the cheapest, so the total never runs high.
      const old = uniqueByName.get(name);
      if (!old || div < old.div) uniqueByName.set(name, entry);
    }
  }
  return { byName, uniques, uniqueByName, exPerDiv };
}

function priceFor(index, item) {
  const name = item.name.toLowerCase();
  const base = item.base.toLowerCase();
  if (item.unique) return index.uniques.get(`${name}|${base}`) || index.uniqueByName.get(name) || null;
  return index.byName.get(base) || index.byName.get(name) || null;
}

// Same item in the same tab becomes one row; the unit price used is kept with it.
function aggregate(listings, index) {
  const rows = new Map();
  for (const l of listings) {
    if (!l) continue;
    const key = `${l.tab}\u0001${l.unique ? 'u' : ''}\u0001${l.name}\u0001${l.base}`;
    const row = rows.get(key);
    if (row) {
      row.qty = Math.min(MAX_QTY, row.qty + l.qty);
      if (!row.icon && l.icon) row.icon = l.icon;
      continue;
    }
    const p = priceFor(index, l);
    rows.set(key, { name: l.name, base: l.base, icon: l.icon, qty: l.qty, price: p ? p.div : null, tab: l.tab, kind: p ? p.kind : l.unique ? 'unique' : '', unique: l.unique });
  }
  return [...rows.values()];
}

// Totals in Divine for the tabs that count (off = unchecked tab names).
function summarize(items, off = []) {
  const skip = new Set(off);
  const out = { total: 0, unpriced: 0, byTab: {}, byKind: {} };
  for (const it of items) {
    const tab = (out.byTab[it.tab] ??= { value: 0, items: 0, unpriced: 0 });
    tab.items += 1;
    if (it.price == null) tab.unpriced += 1;
    else tab.value += it.price * it.qty;
    if (skip.has(it.tab)) continue;
    if (it.price == null) {
      out.unpriced += 1;
      continue;
    }
    const v = it.price * it.qty;
    out.total += v;
    out.byKind[it.kind] = (out.byKind[it.kind] || 0) + v;
  }
  return out;
}

function addIds(map, ids, queryId) {
  for (const id of Array.isArray(ids) ? ids : []) if (typeof id === 'string' && !map.has(id)) map.set(id, queryId);
}

// Batches of up to 10 ids that share the query id they came from.
function batches(idMap) {
  const byQuery = new Map();
  for (const [id, q] of idMap) {
    if (!byQuery.has(q)) byQuery.set(q, []);
    byQuery.get(q).push(id);
  }
  const out = [];
  for (const [q, ids] of byQuery) for (let i = 0; i < ids.length; i += PAGE) out.push({ queryId: q, ids: ids.slice(i, i + PAGE) });
  return out;
}

// The prices are good enough to count only with the Currency page (Divine and Exalted) and at least half of the pages.
function pricesUsable(pages, asked) {
  const got = Object.keys(isObj(pages) ? pages : {}).length;
  return isObj(pages?.Currency) && got * 2 >= asked;
}

// Never repeats a request. Cancel throws; any other error (429 included) ends the reading and returns what was read,
// marked `partial`; an error before any item was read still throws, so an empty reading never replaces a good one.
async function readStash({ trade, league, account, signal, onProgress = () => {}, now = () => Date.now(), budget = MAX_REQUESTS, reserve = RESERVE, waitMs = WAIT_MS }) {
  const acc = cleanAccount(account);
  if (!acc) throw new PatrimonyError('account');
  let used = 0;
  let capped = false;
  const take = () => {
    if (used >= budget) {
      capped = true;
      return false;
    }
    used += 1;
    return true;
  };
  const check = () => {
    if (signal?.aborted) throw new PatrimonyError('cancelled');
  };
  // anonRetry: false = a dead login stops the reading instead of sending the same request again signed out.
  const opts = { maxWaitMs: waitMs, reserve, signal, noCache: true, anonRetry: false };
  const ids = new Map();
  const totals = {};
  const listings = [];
  let error = null;

  try {
    for (let i = 0; i < SEARCHES.length; i++) {
      const s = SEARCHES[i];
      check();
      if (!take()) break;
      onProgress({ stage: 'search', cat: s.id, step: i + 1, steps: SEARCHES.length, items: 0, itemsTotal: 0, etaS: 0 });
      const first = await trade.search(league, buildQuery(s, acc, 'desc'), opts);
      totals[s.id] = Number(first?.total) || 0;
      addIds(ids, first?.result, first?.id);
      const got = Array.isArray(first?.result) ? first.result.length : 0;
      if (!s.split || totals[s.id] <= got || got < SEARCH_IDS) continue;
      check();
      if (!take()) break;
      const second = await trade.search(league, buildQuery(s, acc, 'asc'), opts);
      addIds(ids, second?.result, second?.id);
    }

    const pages = batches(ids);
    const t0 = now();
    let done = 0;
    for (const page of pages) {
      check();
      if (!take()) break;
      const left = pages.length - done;
      const etaS = done ? Math.ceil(((now() - t0) / done) * left / 1000) : 0;
      onProgress({ stage: 'fetch', cat: '', step: done + 1, steps: pages.length, items: listings.length, itemsTotal: ids.size, etaS });
      const results = await trade.fetchListings(page.ids, page.queryId, opts);
      for (const r of Array.isArray(results) ? results : []) {
        const l = readListing(r);
        if (l) listings.push(l);
      }
      done += 1;
    }
    check();
  } catch (err) {
    if (err?.code === 'cancelled' || signal?.aborted || !listings.length) throw err;
    error = err;
  }
  const found = totals.all != null ? Math.max(totals.all, ids.size) : Math.max(ids.size, Object.values(totals).reduce((a, b) => a + b, 0));
  return { listings, unread: Math.max(0, found - listings.length), requests: used, capped, partial: !!error, error };
}

module.exports = {
  MAX_REQUESTS,
  RESERVE,
  WAIT_MS,
  SEARCHES,
  PatrimonyError,
  cleanText,
  cleanAccount,
  cleanIcon,
  buildQuery,
  readListing,
  buildPriceIndex,
  priceFor,
  aggregate,
  summarize,
  readStash,
  pricesUsable,
};
