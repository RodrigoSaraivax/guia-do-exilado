'use strict';
// Today's war history per league (userData/castles-history.json): events of the last 24 h and the faction counts
// at the start of the local day. The API reply itself is never stored.
const { FACTIONS, countFactions, isCastleEvent, cleanLeague } = require('./castles.cjs');

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_EVENTS = 200;
const MAX_LEAGUES = 8;

function localDay(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function cleanCounts(v) {
  if (!v || typeof v !== 'object') return null;
  const out = {};
  for (const f of FACTIONS) {
    if (!Number.isInteger(v[f]) || v[f] < 0) return null;
    out[f] = v[f];
  }
  return out;
}

const pickEvent = ({ at, kind, index, faction, previousFaction, account, mine }) => (previousFaction ? { at, kind, index, faction, previousFaction, account, mine } : { at, kind, index, faction, account, mine });

// A damaged or hand-edited file only loses the entries that do not check out.
function readLeagues(raw) {
  const list = Array.isArray(raw?.leagues) ? raw.leagues : [];
  const out = new Map();
  for (const item of list.slice(0, MAX_LEAGUES)) {
    if (!Array.isArray(item) || item.length !== 2) continue;
    const name = cleanLeague(item[0]);
    const e = item[1];
    if (!name || !e || typeof e !== 'object') continue;
    const events = (Array.isArray(e.events) ? e.events : []).filter(isCastleEvent).map(pickEvent).slice(0, MAX_EVENTS);
    out.set(name, { day: typeof e.day === 'string' ? e.day.slice(0, 10) : '', dayStart: cleanCounts(e.dayStart), events });
  }
  return out;
}

class CastlesHistory {
  constructor({ store, now = Date.now, dayOf = localDay, log = () => {} }) {
    Object.assign(this, { store, now, dayOf, log });
    let raw = null;
    try {
      raw = store.read();
    } catch (err) {
      log('castelos: histórico não abriu', { msg: String(err?.message || err) });
    }
    this.leagues = readLeagues(raw);
  }

  entry(league) {
    return this.leagues.get(league) || { day: '', dayStart: null, events: [] };
  }

  record(league, events, castles) {
    if (!cleanLeague(league)) return;
    const at = this.now();
    const today = this.dayOf(at);
    const cur = this.entry(league);
    const newDay = cur.day !== today || !cur.dayStart;
    const fresh = (events || []).filter(isCastleEvent).map(pickEvent);
    const kept = cur.events.filter((e) => e.at > at - DAY_MS);
    if (!newDay && !fresh.length && kept.length === cur.events.length) return;
    const next = {
      day: today,
      dayStart: newDay ? countFactions(castles) : cur.dayStart,
      events: [...fresh.sort((a, b) => b.at - a.at), ...kept].slice(0, MAX_EVENTS),
    };
    this.leagues.delete(league);
    this.leagues.set(league, next);
    while (this.leagues.size > MAX_LEAGUES) this.leagues.delete(this.leagues.keys().next().value);
    this.save();
  }

  // Saved only after a reply with a war, so the tab button can show before this run's first answer.
  has(league) {
    return this.leagues.has(league);
  }

  view(league) {
    const at = this.now();
    const e = this.entry(league);
    return { events: e.events.filter((ev) => ev.at > at - DAY_MS), dayStart: e.day === this.dayOf(at) ? e.dayStart : null };
  }

  save() {
    // Pairs instead of an object: a league named "__proto__" stays a plain entry.
    const ok = this.store.write({ version: 1, leagues: [...this.leagues.entries()] });
    if (!ok) this.log('castelos: histórico não foi salvo', {});
  }
}

module.exports = { CastlesHistory, localDay, DAY_MS };
