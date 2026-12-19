'use strict';
// Faction war of the Conquerors of Wraeclast league: one public GGG file (no login), read on a slow timer.
// Pure: fetch, clock and timers come in, so scripts/test-castles.mjs runs it in plain Node.

const HOST = 'web.poecdn.com';
const PATH = '/api/endgame-castles/';
const FACTIONS = ['Ezomyte', 'Maraketh', 'Karui'];
const EVENT_KINDS = ['captured', 'lost', 'attacked'];
const LEAGUE_RE = /^[\w .'()-]{1,80}$/;
const WAR_LEAGUE_RE = /Conquerors of Wraeclast/i;
// Used when the trade site's league list is not available (the HC name is a guess).
const FALLBACK_LEAGUES = ['Conquerors of Wraeclast', 'HC Conquerors of Wraeclast', 'SSF Conquerors of Wraeclast', 'HC SSF Conquerors of Wraeclast'];
const AUTO_MIN_MS = 5 * 60 * 1000;
const MANUAL_MIN_MS = 60 * 1000;
const NO_WAR_MS = 30 * 60 * 1000;
// After errors; never under AUTO_MIN_MS.
const RETRY_MS = [5, 10, 20, 30].map((m) => m * 60 * 1000);
const PROBE_MS = 20 * 1000;
const TIMEOUT_MS = 10 * 1000;
const MAX_BYTES = 1024 * 1024;
const MAX_CASTLES = 2000;
const MAX_ADJACENT = 32;
const MAX_FLAGS = 16;
const MAX_ACCOUNT = 64;
const MAX_LEAGUES_KEPT = 10;
const MAX_CANDIDATES = 8;
const NOTIFY_KEYS_MAX = 500;
const USER_AGENT = 'GuiaDoExilado';

class CastlesError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const CONTROL = /[\u0000-\u001f\u007f]/;

function cleanLeague(league) {
  const name = String(league ?? '').trim();
  return LEAGUE_RE.test(name) ? name : '';
}

function cleanAccount(account) {
  const a = typeof account === 'string' ? account.trim() : '';
  return a.length <= MAX_ACCOUNT && !CONTROL.test(a) ? a : '';
}

function castlesUrl(league) {
  const name = cleanLeague(league);
  if (!name) throw new CastlesError('league');
  const u = new URL(`https://${HOST}${PATH}${encodeURIComponent(name)}`);
  // ".." would climb out of the API folder after URL normalization.
  const rest = u.pathname.slice(PATH.length);
  if (u.protocol !== 'https:' || u.host !== HOST || !u.pathname.startsWith(PATH) || !rest || rest.includes('/')) throw new CastlesError('league');
  return u.toString();
}

function isoOf(v) {
  if (typeof v !== 'string' || v.length > 40) return '';
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : '';
}

// The flag format is still unknown: an object of flags or a list of names are both read.
function flagNames(flags) {
  let names = [];
  if (Array.isArray(flags)) names = flags.filter((f) => typeof f === 'string');
  else if (isObj(flags)) names = Object.keys(flags).filter((k) => !!flags[k]);
  const clean = names.map((n) => n.replace(/[^\w .:-]/g, '').trim().slice(0, 40)).filter(Boolean);
  return [...new Set(clean)].slice(0, MAX_FLAGS);
}

function toCastle(r) {
  if (!isObj(r)) return null;
  const { index, block_x: x, block_y: y, commanders, relative_strength: strength, faction } = r;
  if (!Number.isInteger(index) || index < 0 || index > 1_000_000) return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1e6 || Math.abs(y) > 1e6) return null;
  if (!FACTIONS.includes(faction)) return null;
  if (!Number.isInteger(commanders) || commanders < 0 || commanders > 1e7) return null;
  if (typeof strength !== 'number' || !(strength >= 0 && strength <= 1)) return null;
  if (!Array.isArray(r.adjacent_castle_indices)) return null;
  const captured = isoOf(r.captured);
  if (!captured) return null;
  // A strange account name only blanks the owner: the castle still counts and stays on the map.
  const account = typeof r.account === 'string' ? cleanAccount(r.account) : '';
  const adjacent = [...new Set(r.adjacent_castle_indices.filter((i) => Number.isInteger(i) && i >= 0))].slice(0, MAX_ADJACENT);
  const flags = flagNames(r.flags);
  return {
    index,
    x,
    y,
    captured,
    faction,
    account,
    strength,
    commanders,
    adjacent,
    flags,
    underAttack: flags.some((f) => /attack|siege/i.test(f)),
    bloodMoon: flags.some((f) => /blood/i.test(f)),
  };
}

// Bad rows are dropped; a reply whose overall shape is wrong is refused whole (the last good data stays).
function parseReply(json) {
  if (!isObj(json) || !Array.isArray(json.data) || json.data.length > MAX_CASTLES) throw new CastlesError('shape');
  if (json.meta !== undefined && json.meta !== null && !isObj(json.meta)) throw new CastlesError('shape');
  const rows = json.data.map(toCastle).filter(Boolean);
  if (json.data.length && !rows.length) throw new CastlesError('shape');
  const byIndex = new Map();
  for (const c of rows) if (!byIndex.has(c.index)) byIndex.set(c.index, c);
  // Neighbours are official indexes, not list positions; a neighbour the reply does not have is left out.
  const castles = [...byIndex.values()].map((c) => ({ ...c, adjacent: c.adjacent.filter((i) => i !== c.index && byIndex.has(i)) })).sort((a, b) => a.index - b.index);
  return { castles, updatedAt: isoOf(json.meta?.last_update) };
}

function isMine(castleAccount, account) {
  return !!account && !!castleAccount && castleAccount.toLowerCase() === account.toLowerCase();
}

function diffCastles(prev, next, account, at) {
  if (!Array.isArray(prev) || !prev.length) return [];
  const before = new Map(prev.map((c) => [c.index, c]));
  const events = [];
  for (const c of next) {
    const old = before.get(c.index);
    if (!old) continue;
    const base = { at, index: c.index, faction: c.faction, account: c.account };
    if (old.faction !== c.faction || old.account !== c.account) {
      // One event per change: the player's own loss replaces the plain capture so lists do not show it twice.
      const lost = isMine(old.account, account) && !isMine(c.account, account);
      events.push({ ...base, kind: lost ? 'lost' : 'captured', previousFaction: old.faction, mine: lost || isMine(c.account, account) });
    } else if (c.underAttack && !old.underAttack) {
      events.push({ ...base, kind: 'attacked', mine: isMine(c.account, account) });
    }
  }
  return events;
}

const ACCOUNT_RE = /^[^#\s][^#]{1,40}#\d{4}$/;
const MAX_FOLLOWED = 20;

// Followed accounts from the config: Name#1234 only, no repeats, capped.
function cleanFollowed(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const v of list) {
    const a = cleanAccount(v);
    if (a && ACCOUNT_RE.test(a) && !out.some((x) => isMine(x, a))) out.push(a);
    if (out.length >= MAX_FOLLOWED) break;
  }
  return out;
}

const ownerChanged = (old, c) => old.faction !== c.faction || old.account !== c.account;

// "The war came close": a neighbour of one of the player's castles changed owner (not to or from the player).
function nearbyCaptures(prev, next, account) {
  if (!account || !Array.isArray(prev) || !prev.length) return [];
  const before = new Map(prev.map((c) => [c.index, c]));
  const mine = next.filter((c) => isMine(c.account, account));
  const near = new Map();
  for (const m of mine) for (const i of m.adjacent) if (!near.has(i)) near.set(i, m.index);
  const out = [];
  for (const c of next) {
    const old = before.get(c.index);
    if (!old || !near.has(c.index) || !ownerChanged(old, c)) continue;
    if (isMine(c.account, account) || isMine(old.account, account)) continue;
    out.push({ index: c.index, faction: c.faction, previousFaction: old.faction, near: near.get(c.index), captured: c.captured });
  }
  return out;
}

// A followed account lost a castle (taken by anyone else, the player included).
// The player's own account is skipped: its loss already has the own-castle "lost" alert.
function followedLosses(prev, next, followed, account = '') {
  const others = Array.isArray(followed) ? followed.filter((a) => !isMine(a, account)) : [];
  if (!Array.isArray(prev) || !prev.length || !others.length) return [];
  const before = new Map(prev.map((c) => [c.index, c]));
  const out = [];
  for (const c of next) {
    const old = before.get(c.index);
    if (!old || !ownerChanged(old, c)) continue;
    const friend = others.find((a) => isMine(old.account, a));
    if (friend && !isMine(c.account, friend)) out.push({ index: c.index, account: friend, faction: c.faction, captured: c.captured });
  }
  return out;
}

// Same rules as the player's own alerts: one per castle and capture, and at most one notification per kind per reading.
function pickAlerts(list, kind, cfg, once) {
  const on = kind === 'near' ? cfg.notifyAttack !== false : cfg.notifyLost !== false;
  if (!on) return [];
  const fresh = list.filter((a) => once.take(`${kind}:${a.index}:${a.captured || ''}`));
  return fresh.slice(0, 1);
}

function countFactions(castles) {
  const counts = { Ezomyte: 0, Maraketh: 0, Karui: 0 };
  for (const c of castles || []) if (FACTIONS.includes(c.faction)) counts[c.faction]++;
  return counts;
}

function isCastleEvent(e) {
  return (
    isObj(e) &&
    EVENT_KINDS.includes(e.kind) &&
    Number.isFinite(e.at) &&
    Number.isInteger(e.index) &&
    FACTIONS.includes(e.faction) &&
    (e.previousFaction === undefined || FACTIONS.includes(e.previousFaction)) &&
    typeof e.account === 'string' &&
    e.account.length <= MAX_ACCOUNT &&
    typeof e.mine === 'boolean'
  );
}

// One notification per castle and event: the owner's capture time tells a new attack from the same one seen again.
class NotifyOnce {
  constructor(max = NOTIFY_KEYS_MAX) {
    this.max = max;
    this.seen = new Set();
  }

  take(key) {
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    if (this.seen.size > this.max) this.seen.delete(this.seen.values().next().value);
    return true;
  }
}

function pickNotifications(events, castles, cfg, once) {
  const byIndex = new Map((castles || []).map((c) => [c.index, c]));
  return events.filter((ev) => {
    if (!ev.mine) return false;
    const on = (ev.kind === 'lost' && cfg.notifyLost !== false) || (ev.kind === 'attacked' && cfg.notifyAttack !== false);
    return on && once.take(`${ev.kind}:${ev.index}:${byIndex.get(ev.index)?.captured || ''}`);
  });
}

async function readCapped(res, max) {
  const len = Number(res.headers?.get?.('content-length'));
  if (len > max) throw new CastlesError('size');
  const reader = res.body?.getReader?.();
  if (!reader) {
    const text = await res.text();
    if (text.length > max) throw new CastlesError('size');
    return text;
  }
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => null);
      throw new CastlesError('size');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

const EMPTY = Object.freeze({ status: 'idle', castles: [], updatedAt: '', fetchedAt: 0, checkedAt: 0, failures: 0, error: '' });

class CastlesWatcher {
  constructor({ fetch, now = Date.now, timers, log = () => {}, getLeague, getAccount = () => '', getFollowed = () => [], wants = () => false, onUpdate = () => {}, onChange = () => {} }) {
    Object.assign(this, { fetchImpl: fetch, now, timers, log, getLeague, getAccount, getFollowed, wants, onUpdate, onChange });
    this.snaps = new Map();
    this.inflight = new Map();
    this.league = '';
    this.leagues = [];
    this.leaguesChecked = false;
    this.timer = null;
    this.probeTimer = null;
    this.nextAt = 0;
    this.stopped = false;
  }

  snap(league = this.league) {
    return this.snaps.get(league) || EMPTY;
  }

  setSnap(league, patch) {
    const next = { ...this.snap(league), ...patch };
    this.snaps.delete(league);
    this.snaps.set(league, next);
    for (const key of this.snaps.keys()) {
      if (this.snaps.size <= MAX_LEAGUES_KEPT) break;
      if (key !== this.league) this.snaps.delete(key);
    }
  }

  view() {
    const s = this.snap();
    const leagues = s.status === 'ok' && this.league && !this.leagues.includes(this.league) ? [...this.leagues, this.league] : this.leagues;
    return { league: this.league, status: s.status, castles: s.castles, updatedAt: s.updatedAt, fetchedAt: s.fetchedAt, nextAt: this.nextAt, error: s.error, leagues };
  }

  // One quiet check a little after start, so the tab button knows whether there is a war.
  start() {
    this.probeTimer = this.timers.set(() => {
      this.probeTimer = null;
      this.update();
      if (this.league && !this.snap().checkedAt) void this.run(this.league);
    }, PROBE_MS);
  }

  stop() {
    this.stopped = true;
    if (this.timer) this.timers.clear(this.timer);
    if (this.probeTimer) this.timers.clear(this.probeTimer);
    this.timer = this.probeTimer = null;
    this.nextAt = 0;
  }

  // Called when the league, the config or what needs the data changed.
  update() {
    if (this.stopped) return;
    const league = cleanLeague(this.getLeague());
    if (league !== this.league) {
      this.league = league;
      this.schedule();
      return this.onChange();
    }
    this.schedule();
  }

  interval(s) {
    if (s.status === 'no-war') return NO_WAR_MS;
    if (s.status === 'error') return RETRY_MS[Math.min(Math.max(s.failures - 1, 0), RETRY_MS.length - 1)];
    return AUTO_MIN_MS;
  }

  schedule() {
    if (this.timer) this.timers.clear(this.timer);
    this.timer = null;
    this.nextAt = 0;
    if (this.stopped || !this.league || !this.wants()) return;
    const s = this.snap();
    const now = this.now();
    const at = s.checkedAt ? Math.max(now, s.checkedAt + this.interval(s)) : now;
    this.nextAt = at;
    const league = this.league;
    this.timer = this.timers.set(() => {
      this.timer = null;
      void this.run(league);
    }, at - now);
  }

  async run(league) {
    await this.check(league);
    this.schedule();
    this.onChange();
  }

  // The "update now" button: never more than once a minute (counting automatic checks too).
  async refresh() {
    this.update();
    const s = this.snap();
    if (!this.league || (s.checkedAt && this.now() - s.checkedAt < MANUAL_MIN_MS)) return false;
    await this.run(this.league);
    return true;
  }

  check(league) {
    if (this.inflight.has(league)) return this.inflight.get(league);
    const p = this.fetchLeague(league).finally(() => this.inflight.delete(league));
    this.inflight.set(league, p);
    return p;
  }

  async fetchLeague(league) {
    const at = this.now();
    const prev = this.snap(league);
    if (prev.status === 'idle') {
      this.setSnap(league, { status: 'loading' });
      if (league === this.league) this.onChange();
    }
    try {
      const reply = await this.get(castlesUrl(league));
      if (reply === 'no-war') {
        this.setSnap(league, { status: 'no-war', castles: [], updatedAt: '', fetchedAt: at, checkedAt: at, failures: 0, error: '' });
        return 'no-war';
      }
      const me = cleanAccount(this.getAccount());
      const events = diffCastles(prev.castles, reply.castles, me, at);
      const near = nearbyCaptures(prev.castles, reply.castles, me);
      const friends = followedLosses(prev.castles, reply.castles, cleanFollowed(this.getFollowed()), me);
      this.setSnap(league, { status: 'ok', castles: reply.castles, updatedAt: reply.updatedAt, fetchedAt: at, checkedAt: at, failures: 0, error: '' });
      // History or a notification failing must not turn a good reading into a network error.
      try {
        this.onUpdate({ league, castles: reply.castles, events, near, friends, at });
      } catch (err) {
        this.log('castelos: depois da consulta falhou', { league, msg: String(err?.message || err).slice(0, 120) });
      }
      return 'ok';
    } catch (err) {
      const code = err instanceof CastlesError ? err.code : 'network';
      this.log('castelos: consulta falhou', { league, code, msg: String(err?.message || err).slice(0, 120) });
      this.setSnap(league, { status: 'error', checkedAt: at, failures: prev.failures + 1, error: code });
      return 'error';
    }
  }

  async get(url) {
    const ctl = new AbortController();
    const t = this.timers.set(() => ctl.abort(), TIMEOUT_MS);
    try {
      let res;
      try {
        res = await this.fetchImpl(url, { signal: ctl.signal, redirect: 'error', headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
      } catch (err) {
        throw new CastlesError(ctl.signal.aborted ? 'timeout' : 'network', err?.message);
      }
      if (res.status === 404) return 'no-war';
      if (!res.ok) throw new CastlesError('http', 'HTTP ' + res.status);
      let json;
      try {
        json = JSON.parse(await readCapped(res, MAX_BYTES));
      } catch (err) {
        throw err instanceof CastlesError ? err : new CastlesError(ctl.signal.aborted ? 'timeout' : 'shape', err?.message);
      }
      return parseReply(json);
    } finally {
      this.timers.clear(t);
    }
  }

  // Which leagues have a war (for the picker): asked once per session, only while the tab is open.
  async checkLeagues(candidates) {
    if (this.leaguesChecked || this.stopped) return this.leagues;
    const found = (candidates || []).map(cleanLeague).filter((n) => n && WAR_LEAGUE_RE.test(n));
    // With no list from the trade site the names are a guess: ask again on the next visit.
    this.leaguesChecked = found.length > 0;
    const names = [...new Set(found.length ? found : FALLBACK_LEAGUES)].slice(0, MAX_CANDIDATES);
    for (const name of names) {
      const s = this.snap(name);
      if (!s.checkedAt || this.now() - s.checkedAt >= AUTO_MIN_MS) await this.check(name);
    }
    this.leagues = names.filter((n) => this.snap(n).status === 'ok');
    this.onChange();
    return this.leagues;
  }
}

module.exports = {
  CastlesWatcher,
  NotifyOnce,
  castlesUrl,
  parseReply,
  diffCastles,
  countFactions,
  pickNotifications,
  pickAlerts,
  nearbyCaptures,
  followedLosses,
  cleanFollowed,
  isCastleEvent,
  isMine,
  cleanAccount,
  cleanLeague,
  FACTIONS,
  LEAGUE_RE,
  AUTO_MIN_MS,
  MANUAL_MIN_MS,
  NO_WAR_MS,
  PROBE_MS,
  MAX_BYTES,
};
