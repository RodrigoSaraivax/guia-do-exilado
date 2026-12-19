'use strict';
// The last net-worth reading (userData/patrimony.json): items with the prices used, checked tabs and one value per update.
// Pure checks: a damaged or hand-edited file only loses what does not check out.
const { cleanText, cleanAccount, cleanIcon, summarize } = require('./patrimony.cjs');

const VERSION = 1;
const MAX_ITEMS = 3000;
const MAX_HISTORY = 200;
const MAX_TABS = 300;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_QTY = 1_000_000;
// Above any real price: a hand-edited file cannot blow up the totals.
const MAX_PRICE_DIV = 1_000_000;
const MAX_EX_PER_DIV = 100_000;
// One Update every 30 min, counted from the last reading that read items (also after reopening the app).
const REFRESH_COOLDOWN_MS = 30 * 60 * 1000;
const PARTIAL_CODES = new Set(['wait', 'login', 'blocked', 'error']);
const KIND_RE = /^(?:[A-Z][A-Za-z]{1,30}|unique)?$/;
const LEAGUE_RE = /^[\w .'()-]{1,80}$/;

const num = (v, min = 0, max = Number.MAX_SAFE_INTEGER) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);

function cleanItem(v) {
  if (!v || typeof v !== 'object') return null;
  const name = cleanText(v.name);
  const tab = cleanText(v.tab, 40);
  const qty = Number.isInteger(v.qty) && v.qty > 0 ? Math.min(v.qty, MAX_QTY) : 0;
  const kind = typeof v.kind === 'string' && KIND_RE.test(v.kind) ? v.kind : '';
  if (!name || !tab || !qty) return null;
  const price = v.price == null ? null : num(v.price, 0, MAX_PRICE_DIV);
  return { name, base: cleanText(v.base), icon: cleanIcon(v.icon), qty, price, tab, kind, unique: v.unique === true };
}

function cleanTabs(v) {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.slice(0, MAX_TABS * 2).map((t) => cleanText(t, 40)).filter(Boolean))].slice(0, MAX_TABS);
}

function cleanHistory(v) {
  if (!Array.isArray(v)) return [];
  return v
    .filter((p) => p && num(p.at, 1) != null && num(p.div) != null)
    .map((p) => ({ at: p.at, div: p.div }))
    .sort((a, b) => a.at - b.at)
    .slice(-MAX_HISTORY);
}

// Why the last reading stopped early (null = it went to the end).
function cleanPartial(v) {
  if (!v || typeof v !== 'object' || !PARTIAL_CODES.has(v.code)) return null;
  const retry = Number.isInteger(v.retry) && v.retry > 0 && v.retry < 86_400 ? v.retry : 0;
  return { code: v.code, retry };
}

function cleanSaved(raw) {
  if (!raw || typeof raw !== 'object' || raw.v !== VERSION) return null;
  const items = Array.isArray(raw.items) ? raw.items.slice(0, MAX_ITEMS).map(cleanItem).filter(Boolean) : [];
  const league = typeof raw.league === 'string' && LEAGUE_RE.test(raw.league) ? raw.league : '';
  return {
    v: VERSION,
    league,
    account: cleanAccount(raw.account),
    at: num(raw.at, 0) ?? 0,
    pricesAt: num(raw.pricesAt, 0) ?? 0,
    exPerDiv: num(raw.exPerDiv, 0, MAX_EX_PER_DIV) ?? 0,
    unread: Number.isInteger(raw.unread) && raw.unread >= 0 ? raw.unread : 0,
    capped: raw.capped === true,
    partial: cleanPartial(raw.partial),
    items,
    off: cleanTabs(raw.off),
    history: cleanHistory(raw.history),
    lockAt: num(raw.lockAt, 0) ?? 0,
  };
}

// A complete reading always counts; one that stopped early only when it read something.
function countsForCooldown(reading) {
  return !reading.partial || reading.items.length > 0;
}

// When Update may be clicked again (0 = now). A clock set back never stretches it past one cooldown.
function readyAt(lockAt, now = Date.now()) {
  if (!lockAt) return 0;
  const at = Math.min(lockAt, now) + REFRESH_COOLDOWN_MS;
  return at > now ? at : 0;
}

// A new reading keeps the unchecked tabs; only a complete one (not stopped early, not over the cap) adds a point to the history.
function nextSaved(prev, reading) {
  const items = reading.items.slice(0, MAX_ITEMS);
  const tabs = new Set(items.map((i) => i.tab));
  const partial = cleanPartial(reading.partial);
  const complete = !partial && !reading.capped;
  // Another league or account starts a new history.
  const same = !!prev && prev.league === reading.league && prev.account === reading.account;
  // A partial reading may miss whole tabs: their unchecked mark stays.
  const off = same ? (complete ? prev.off.filter((t) => tabs.has(t)) : prev.off) : [];
  const history = same ? prev.history : [];
  const point = { at: reading.at, div: Math.round(summarize(items, off).total * 100) / 100 };
  return {
    v: VERSION,
    league: reading.league,
    account: reading.account,
    at: reading.at,
    pricesAt: reading.pricesAt,
    exPerDiv: reading.exPerDiv,
    unread: reading.unread,
    capped: reading.capped,
    partial,
    items,
    off,
    history: complete ? [...history, point].slice(-MAX_HISTORY) : history,
    // Kept across leagues and accounts: switching account does not skip the wait.
    lockAt: countsForCooldown({ partial, items }) ? reading.at : prev?.lockAt || 0,
  };
}

function withTabs(saved, off) {
  const tabs = new Set(saved.items.map((i) => i.tab));
  // Tabs a partial reading did not reach keep their mark.
  const unseen = saved.partial ? saved.off.filter((t) => !tabs.has(t)) : [];
  return { ...saved, v: VERSION, off: cleanTabs([...cleanTabs(off).filter((t) => tabs.has(t)), ...unseen]) };
}

module.exports = { VERSION, REFRESH_COOLDOWN_MS, readyAt, MAX_ITEMS, MAX_HISTORY, MAX_TABS, MAX_FILE_BYTES, MAX_PRICE_DIV, cleanSaved, nextSaved, withTabs };
