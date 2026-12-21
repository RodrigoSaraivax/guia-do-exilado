'use strict';
// One request per player action; rate limits read from `X-Rate-Limit-*` (a wait over 1.5 s warns instead of queuing).
// Closed host list; nothing from the game is sent, only the item search query.
const { app, net } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const tradeAuth = require('./trade-auth.cjs');
const checkWindow = require('./trade-check-window.cjs');

const site = require('./trade-site.cjs');

const API = site.API;
const NINJA = 'https://poe.ninja';
const ALLOWED_HOSTS = new Set([site.SITE_HOST, site.LEGACY_HOST, 'poe.ninja']);
const MAX_WAIT_MS = 1500;
// Live search: a batch that cannot go out soon is dropped, never queued (the price check shares the same limit).
const LIVE_WAIT_MS = 3000;
const REQUEST_TIMEOUT_MS = 15000;
const CACHE_TTL_MS = 5 * 60 * 1000;
// Memory only: checked every 4 min, downloaded again after 31 min, only for what was used in the last 20 min.
const PRICE_CHECK_MS = 4 * 60 * 1000;
const PRICE_AGE_MS = 31 * 60 * 1000;
const PRICE_INTEREST_MS = 20 * 60 * 1000;
const DATA_TTL_MS = 12 * 60 * 60 * 1000;
// A failed load is not asked again on every screen opening.
const FAIL_TTL_MS = 3 * 60 * 1000;
// Boot timeouts are transient: a short pause is enough before the next try.
const NETWORK_FAIL_TTL_MS = 15 * 1000;
const NETWORK_WAIT_MS = 15 * 1000;
const WARMUP_RETRY_MS = [1500, 4000];
const NINJA_RETRY_MS = 30 * 1000;
// Same names as the trade "static" group ids.
const NINJA_TYPES = new Set(['Currency', 'Fragments', 'Abyss', 'UncutGems', 'LineageSupportGems', 'Essences', 'SoulCores', 'Idols', 'Runes', 'Ritual', 'Expedition', 'Delirium', 'Breach', 'Verisium']);
// Uniques come from poe.ninja's stash listings, a different page than the currency exchange.
const NINJA_UNIQUE_TYPES = new Set(['UniqueWeapons', 'UniqueArmours', 'UniqueAccessories', 'UniqueFlasks', 'UniqueCharms', 'UniqueJewels', 'UniqueRelics', 'UniqueTablets']);
// New uniques have no price for the first days: keep only the last days in a row that have one.
const lastDays = (data) => {
  const list = Array.isArray(data) ? data : [];
  let i = list.length;
  while (i > 0 && typeof list[i - 1] === 'number') i--;
  const tail = list.slice(i);
  return tail.length >= 2 ? tail : [];
};

const { tr } = require('../app/lang.cjs');

class TradeError extends Error {
  constructor(message, extra = {}) {
    super(message);
    Object.assign(this, extra);
  }
}

const cancelled = () => new TradeError(tr('Leitura cancelada.', 'Reading cancelled.'), { code: 'cancelled' });

// Host + path only: query strings and cookies never go to debug.log.
function tradeLogUrl(url) {
  try {
    const u = new URL(String(url));
    return `${u.protocol}//${u.host}${u.pathname}`.slice(0, 180);
  } catch {
    return '?';
  }
}

function networkDetail(err) {
  const cause = err && err.cause;
  const msg = String((err && err.message) || err || '');
  const timeout = !!(err && (err.name === 'TimeoutError' || err.name === 'AbortError' || /aborted due to timeout/i.test(msg)));
  return {
    name: (err && err.name) || '',
    code: String((err && err.code) || (cause && cause.code) || (timeout ? 'timeout' : '') || ''),
    msg: msg.slice(0, 180),
    cause: cause ? String(cause.code || cause.message || cause).slice(0, 120) : '',
    timeout,
  };
}

function networkError(url, err, ms, signed) {
  const info = networkDetail(err);
  const safe = tradeLogUrl(url);
  return {
    log: { url: safe, ms, signed, name: info.name, code: info.code, timeout: info.timeout, msg: info.msg, cause: info.cause },
    extra: { network: true, detail: info.msg, url: safe, code: info.code || 'network', timeout: info.timeout, cause: info.cause },
  };
}

// A wait that ends early when the reading is cancelled.
function sleep(ms, signal) {
  if (signal?.aborted) return Promise.reject(cancelled());
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(t);
      signal?.removeEventListener('abort', stop);
    };
    const stop = () => {
      done();
      reject(cancelled());
    };
    const t = setTimeout(() => {
      done();
      resolve();
    }, ms);
    signal?.addEventListener('abort', stop, { once: true });
  });
}

// Each rule has its OWN request list: a single list made hits from a 6 h window block the short windows for minutes.
class RateGate {
  constructor(rules) {
    this.rules = rules.map((r) => ({ max: r.max, period: r.period, hits: [] })); // the server corrects it on every response
    this.blockedUntil = 0;
  }

  prune(r, now) {
    r.hits = r.hits.filter((t) => now - t < r.period * 1000);
  }

  // `reserve` keeps that many slots free in every rule (long readings leave room for the price check).
  waitMs(reserve = 0) {
    const now = Date.now();
    for (const r of this.rules) this.prune(r, now);
    return this.peekMs(now, reserve);
  }

  // Same answer as waitMs() without touching any list.
  peekMs(now = Date.now(), reserve = 0) {
    let wait = Math.max(0, this.blockedUntil - now);
    for (const r of this.rules) {
      const max = Math.max(1, r.max - Math.max(0, reserve | 0));
      const live = r.hits.filter((t) => now - t < r.period * 1000);
      if (live.length >= max) wait = Math.max(wait, live[live.length - max] + r.period * 1000 - now);
    }
    return wait;
  }

  record() {
    const now = Date.now();
    for (const r of this.rules) r.hits.push(now);
  }

  // e.g. rules "5:10:60,15:60:300" and state "1:10:0,1:60:0".
  sync(headers) {
    const names = (headers.get('x-rate-limit-rules') || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (!names.length) return;
    // Keyed by rule name too: Ip and Account may share limits, and one request counts once in each.
    const old = new Map(this.rules.map((r) => [r.key, r]));
    const next = [];
    const now = Date.now();
    for (const n of names) {
      const limits = (headers.get('x-rate-limit-' + n) || '').split(',');
      const states = (headers.get('x-rate-limit-' + n + '-state') || '').split(',');
      limits.forEach((part, i) => {
        const [max, period] = part.split(':').map(Number);
        if (!(max > 0 && period > 0)) return;
        // 1 s of slack for the clock difference with the server.
        const key = `${n}|${max}:${period + 1}`;
        const r = old.get(key) ?? { key, max, period: period + 1, hits: [] };
        next.push(r);
        this.prune(r, now);
        const [hits, , restricted] = (states[i] || '').split(':').map(Number);
        // The server also counts other programs on the same network: add the missing hits to this rule only.
        for (let k = r.hits.length; k < (hits || 0); k++) r.hits.push(now);
        if (restricted > 0) this.blockedUntil = Math.max(this.blockedUntil, now + restricted * 1000);
      });
    }
    if (next.length) this.rules = next;
  }
}

class TradeClient {
  constructor(log = () => {}) {
    this.log = log;
    this.gates = {
      search: new RateGate([{ max: 5, period: 10 }, { max: 15, period: 60 }]),
      fetch: new RateGate([{ max: 12, period: 4 }, { max: 16, period: 12 }]),
      exchange: new RateGate([{ max: 5, period: 15 }, { max: 10, period: 90 }]),
      // Hideout travel: one per click, never queued (a late token is already dead).
      travel: new RateGate([{ max: 1, period: 5 }, { max: 6, period: 60 }]),
      // Login check (the ignore list): its own gate, so it never takes a price check slot.
      auth: new RateGate([{ max: 3, period: 10 }, { max: 10, period: 60 }]),
    };
    this.cache = new Map();
    // Hideout tokens already used: a cached fetch would bring them back as live buttons.
    this.spentTokens = new Set();
    this.prices = new Map();
    this.priceTimer = null;
    this.leagueList = null;
    this.leagueGuess = null;
    this.failures = new Map();
    this.hostBlockedUntil = new Map();
    this.loading = new Map();
    this.dataDir = path.join(app.getPath('userData'), 'price-data');
  }

  userAgent() {
    const base = (app.userAgentFallback || '').replace(/\s+Electron\/\S+/i, '').replace(/\s+guia-do-exilado\/\S+/i, '');
    return `${base} GuiaDoExilado/${app.getVersion()}`.trim();
  }

  async hasLogin() {
    try {
      return await tradeAuth.canSign();
    } catch {
      return false;
    }
  }

  // After the player passes the site check, failed loads are asked again right away.
  forgetFailures() {
    this.failures.clear();
    this.leagueGuess = null;
  }

  recentFailure(key) {
    const f = this.failures.get(key);
    if (!f) return null;
    const ttl = f.err && f.err.network ? NETWORK_FAIL_TTL_MS : FAIL_TTL_MS;
    return Date.now() - f.at < ttl ? f.err : null;
  }

  forgetNetworkFailures() {
    for (const [key, f] of this.failures) {
      if (f && f.err && f.err.network) this.failures.delete(key);
    }
  }

  async waitUntilOnline(timeoutMs = NETWORK_WAIT_MS) {
    if (typeof net.isOnline !== 'function') return true;
    const started = Date.now();
    while (!net.isOnline()) {
      if (Date.now() - started >= timeoutMs) {
        this.log('preço: rede ainda offline, seguindo mesmo assim', { ms: Date.now() - started });
        return false;
      }
      await sleep(250);
    }
    return true;
  }

  failed(key, err) {
    this.failures.set(key, { at: Date.now(), err });
    return err;
  }

  cached(key, ttl) {
    const hit = this.cache.get(key);
    return hit && Date.now() - hit.at < ttl ? hit.value : undefined;
  }

  remember(key, value) {
    this.cache.set(key, { at: Date.now(), value });
    if (this.cache.size > 300) this.cache.delete(this.cache.keys().next().value);
    return value;
  }

  // A search whose listing pages would have to wait is refused before it spends a search slot.
  precheck(gates) {
    const wait = Math.max(0, ...gates.map((name) => this.gates[name].peekMs()));
    if (wait < MAX_WAIT_MS) return;
    const s = Math.ceil(wait / 1000);
    throw new TradeError(tr(`Aguarde ${s} s para pesquisar de novo.`, `Wait ${s} s before searching again.`), { retry: s });
  }

  // False while the site or the search limit is blocked: the login check is skipped (last state kept), never queued.
  beginAuthCheck() {
    const now = Date.now();
    const blocked = Math.max((this.hostBlockedUntil.get(site.SITE_HOST) || 0) - now, (this.gates.search?.blockedUntil || 0) - now);
    if (blocked > 0 || this.gates.auth.waitMs() > 0) return false;
    this.gates.auth.record();
    return true;
  }

  // Live search socket: waits out a 429 on the site, the search or the listing pages.
  liveBlockedUntil() {
    return Math.max(this.hostBlockedUntil.get(site.SITE_HOST) || 0, this.gates.search.blockedUntil, this.gates.fetch.blockedUntil);
  }

  endAuthCheck(res) {
    const g = this.gates.auth;
    g.sync(res.headers);
    if (res.status === 429) g.blockedUntil = Math.max(g.blockedUntil, Date.now() + (Number(res.headers.get('retry-after')) || 10) * 1000);
  }

  async http(url, { method = 'GET', body, gate, fresh, maxWaitMs = MAX_WAIT_MS, forceAnonymous = false, requireLogin = false, headers = {}, reserve = 0, signal } = {}) {
    const host = new URL(url).host;
    if (!ALLOWED_HOSTS.has(host)) throw new TradeError(tr('Host não permitido', 'Host not allowed'));
    const hostWait = (this.hostBlockedUntil.get(host) || 0) - Date.now();
    if (hostWait > 0) {
      const s = Math.ceil(hostWait / 1000);
      throw new TradeError(tr(`Aguarde ${s} s para pesquisar de novo.`, `Wait ${s} s before searching again.`), { retry: s });
    }
    // Login first: a signed-out request never uses up a rate slot.
    const signed = !forceAnonymous && host === site.SITE_HOST && (await this.hasLogin());
    if (requireLogin && !signed) throw new TradeError(tr('Entre na sua conta do trade em Configurações → Preço.', 'Sign in to the trade site in Settings → Price.'), { code: 'login' });
    const g = gate ? this.gates[gate] : null;
    if (g) {
      // Asks again after sleeping: another waiting request may have taken the free slot.
      let waited = 0;
      for (let wait = g.waitMs(reserve); wait > 0; wait = g.waitMs(reserve)) {
        if (waited + wait > maxWaitMs) {
          const s = Math.ceil(wait / 1000);
          throw new TradeError(gate === 'travel' ? tr(`Aguarde ${s} s e tente de novo.`, `Wait ${s} s and try again.`) : tr(`Aguarde ${s} s para pesquisar de novo.`, `Wait ${s} s before searching again.`), { retry: s });
        }
        await sleep(wait, signal);
        waited += wait;
      }
      if (signal?.aborted) throw cancelled();
      g.record(); // right after the check, with no await in between
    }
    let res;
    const t0 = Date.now();
    // Signed out, the trade site still gets the default session's cookies, so a Cloudflare pass from the check window counts.
    const ggg = host !== 'poe.ninja';
    const doFetch = signed
      ? (u, init) => tradeAuth.authSession().fetch(u, { ...init, credentials: 'include' })
      : ggg
        ? (u, init) => checkWindow.siteSession().fetch(u, { ...init, credentials: 'include' })
        : (u, init) => net.fetch(u, init);
    // Same user agent as the login or check window (Cloudflare ties its pass to it).
    const userAgent = signed ? tradeAuth.authSession().getUserAgent() : ggg ? checkWindow.siteUserAgent() : this.userAgent();
    try {
      res = await doFetch(url, {
        method,
        headers: { Accept: 'application/json', 'User-Agent': userAgent, ...(ggg ? site.EN_HEADERS : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: body ? JSON.stringify(body) : undefined,
        ...(fresh ? { cache: 'no-cache' } : {}),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]) : AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      if (signal?.aborted) throw cancelled();
      const fail = networkError(url, err, Date.now() - t0, signed);
      this.log('preço: pedido falhou', fail.log);
      throw new TradeError(tr('Sem conexão com o site de trade.', 'No connection to the trade site.'), fail.extra);
    }
    this.log('preço: pedido', { url: tradeLogUrl(url), path: new URL(url).pathname.slice(0, 40), ms: Date.now() - t0, status: res.status, signed });
    if (g) g.sync(res.headers);
    if (res.status === 429) {
      const retry = Number(res.headers.get('retry-after')) || 10;
      if (g) g.blockedUntil = Math.max(g.blockedUntil, Date.now() + retry * 1000);
      else this.hostBlockedUntil.set(host, Date.now() + retry * 1000);
      throw new TradeError(gate === 'travel' ? tr(`Aguarde ${retry} s e tente de novo.`, `Wait ${retry} s and try again.`) : tr(`Limite de pesquisas atingido. Aguarde ${retry} s.`, `Search limit reached. Wait ${retry} s.`), { retry, status: 429 });
    }
    let text = '';
    try {
      text = await res.text();
    } catch (err) {
      if (signal?.aborted) throw cancelled();
      const fail = networkError(url, err, Date.now() - t0, signed);
      this.log('preço: leitura falhou', fail.log);
      throw new TradeError(tr('Sem conexão com o site de trade.', 'No connection to the trade site.'), fail.extra);
    }
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* response that is not JSON (e.g. a Cloudflare page) */
    }
    // The site answered "not signed in": the saved cookie is dead, so stop sending it.
    const authExpired = signed && (res.status === 401 || (res.status === 403 && json !== null));
    if (authExpired) tradeAuth.markExpired();
    else if (signed && res.status === 403) tradeAuth.markMaybeExpired();
    if (!res.ok || json === null) {
      const blocked = res.status === 403 && json === null;
      // Signed out, a check page can be passed by the player in the check window.
      if (blocked && !signed && ggg)
        throw new TradeError(tr('O site de trade pediu uma verificação. Abra a verificação, passe por ela e tente de novo.', 'The trade site asked for a check. Open the check, pass it and try again.'), { status: 403, blocked, code: 'blocked' });
      const msg = json?.error?.message || (res.status === 403 ? tr('O site de trade recusou o acesso (403).', 'The trade site refused access (403).') : tr(`Resposta inesperada do site (${res.status}).`, `Unexpected response from the site (${res.status}).`));
      throw new TradeError(msg, { status: res.status, authExpired, blocked });
    }
    if (json.error) throw new TradeError(json.error.message || tr('Erro do site de trade.', 'Trade site error.'), { code: json.error.code });
    return json;
  }

  async leagues(force = false, opts = {}) {
    if (this.leagueList && !force) return this.leagueList;
    const retryNetwork = !!opts.retryNetwork;
    const guess = this.leagueGuess;
    if (guess && !force && !retryNetwork && Date.now() - guess.at < FAIL_TTL_MS) return guess.value;
    const failure = !force && this.recentFailure('leagues');
    if (failure && !(retryNetwork && failure.network)) throw failure;
    const tradeList = this.tradeLeagues(force).catch((err) => ({ err }));
    const [j, st] = await Promise.all([tradeList, this.http(`${NINJA}/poe2/api/data/index-state`, { fresh: force }).catch((err) => { this.log('liga: index-state falhou, liga adivinhada', { msg: err.message }); return null; })]);
    const list = j.err ? this.ninjaLeagues(st, j.err) : (j.result || []).map((l) => ({ id: l.id, text: l.text || l.id }));
    let suggested = '';
    try {
      const cur = (st?.economyLeagues || []).find((l) => l.indexed && !l.hardcore && l.name !== 'Standard' && list.some((x) => x.id === l.name));
      suggested = cur?.name || '';
    } catch {
      /* without poe.ninja, use the first item that is neither Standard nor Hardcore */
    }
    if (!suggested) suggested = list.find((l) => !/^(HC |Hardcore|Standard|SSF)/i.test(l.id))?.id || list[0]?.id || 'Standard';
    const result = { list, suggested };
    if (list.length && st) {
      this.leagueList = result;
      this.leagueGuess = null;
    } else if (list.length) {
      this.leagueGuess = { at: Date.now(), value: result };
    }
    return result;
  }

  // The check window only clears the new site, so a blocked old address falls back to poe.ninja's names (same ids as the trade site).
  ninjaLeagues(st, err) {
    const names = (st?.economyLeagues || []).map((l) => l?.name).filter((n) => typeof n === 'string' && n);
    if (!names.length) throw this.failed('leagues', err);
    this.log('liga: lista do trade falhou, usando a do poe.ninja', { msg: err.message });
    return [...new Set(names)].map((id) => ({ id, text: id }));
  }

  // The new site answers 401 for leagues even signed in (18/12/2026), which would drop the login; the old address still answers.
  tradeLeagues(force) {
    return this.http(`${site.LEGACY_SITE}/api/trade2/data/leagues`, { fresh: force, forceAnonymous: true });
  }

  async warmUp(league, pt = false) {
    await this.waitUntilOnline();
    // The first Portuguese download takes a few seconds.
    if (pt) void this.statsPt({ retryNetwork: true }).catch(() => null);
    let dataOk = false;
    let leaguesRes = { status: 'rejected' };
    for (let attempt = 0; attempt <= WARMUP_RETRY_MS.length; attempt++) {
      if (attempt) {
        this.forgetNetworkFailures();
        this.log('preço: aquecimento vai tentar de novo', { tentativa: attempt + 1 });
        await sleep(WARMUP_RETRY_MS[attempt - 1]);
        await this.waitUntilOnline();
      }
      const [d, l] = await Promise.allSettled([this.data({ retryNetwork: attempt > 0 }), this.leagues(false, { retryNetwork: attempt > 0 })]);
      dataOk = d.status === 'fulfilled';
      leaguesRes = l;
      if (dataOk && l.status === 'fulfilled') break;
      const netFail = [d, l].some((x) => x.status === 'rejected' && x.reason && x.reason.network);
      if (!netFail) break;
    }
    const id = league || (leaguesRes.status === 'fulfilled' ? leaguesRes.value.suggested : '');
    if (id) await this.ninja(id, 'Currency').catch(() => null);
  }

  data(opts = {}) {
    return this.siteData('data', {}, 'trade-data-en.json', true, opts);
  }

  // Same lists in the same order as the English site (same ids).
  statsPt(opts = {}) {
    return this.siteData('data-pt', site.PT_HEADERS, 'trade-data-pt.json', false, opts);
  }

  // The start-up warm-up and the window ask at the same time: one download serves both.
  siteData(key, headers, name, stamp, opts = {}) {
    const failed = this.recentFailure(key);
    const mem = this.cached(key, DATA_TTL_MS);
    // After a timeout, a player retry asks the site again even if old disk data is in memory.
    if (mem && !(opts.retryNetwork && failed && failed.network)) return Promise.resolve(mem);
    let pending = this.loading.get(key);
    if (!pending) {
      pending = this.loadSiteData(key, headers, name, stamp, opts).finally(() => this.loading.delete(key));
      this.loading.set(key, pending);
    }
    return pending;
  }

  async loadSiteData(key, headers, name, stamp, opts = {}) {
    const file = path.join(this.dataDir, name);
    try {
      const st = fs.statSync(file);
      if (Date.now() - st.mtimeMs < DATA_TTL_MS) return this.remember(key, JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch {
      /* no disk cache */
    }
    let failure = this.recentFailure(key);
    if (failure && opts.retryNetwork && failure.network) failure = null;
    if (!failure) {
      try {
        const [stats, items, stat] = await Promise.all(['stats', 'items', 'static'].map((p) => this.http(`${API}/data/${p}`, { forceAnonymous: true, headers })));
        const data = { stats: stats.result, items: items.result, static: stat.result, ...(stamp ? { at: Date.now() } : {}) };
        try {
          fs.mkdirSync(this.dataDir, { recursive: true });
          fs.writeFileSync(file, JSON.stringify(data));
        } catch {
          /* just not saved to disk */
        }
        return this.remember(key, data);
      } catch (err) {
        failure = this.failed(key, err);
        this.log('preço: dados do site falharam', { key, msg: err.message, url: err.url || '', code: err.code || '', timeout: !!err.timeout, cause: err.cause || '' });
      }
    }
    let old;
    try {
      old = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      throw failure;
    }
    // Kept only until the failure expires, so the site is asked again then.
    const failTtl = failure && failure.network ? NETWORK_FAIL_TTL_MS : FAIL_TTL_MS;
    this.cache.set(key, { at: Date.now() - DATA_TTL_MS + failTtl, value: old });
    return old;
  }

  // A dead login is dropped by http(); the same request then goes once without it.
  async httpOrAnonymous(url, init, anonRetry = true) {
    try {
      return await this.http(url, init);
    } catch (err) {
      if (!err.authExpired || init.forceAnonymous || !anonRetry) throw err;
      return this.http(url, { ...init, forceAnonymous: true });
    }
  }

  async search(league, query, opts = {}) {
    const key = 'search:' + (opts.forceAnonymous ? 'anon:' : '') + league + JSON.stringify(query);
    const hit = !opts.noCache && this.cached(key, CACHE_TTL_MS);
    if (hit) return hit;
    // Price check only: the upgrade search sets its own longer wait.
    if (opts.maxWaitMs == null) this.precheck(['search', 'fetch']);
    const j = await this.httpOrAnonymous(`${API}/search/poe2/${encodeURIComponent(league)}`, {
      method: 'POST',
      body: query,
      gate: 'search',
      maxWaitMs: opts.maxWaitMs ?? MAX_WAIT_MS,
      forceAnonymous: !!opts.forceAnonymous,
      reserve: opts.reserve || 0,
      signal: opts.signal,
    }, opts.anonRetry !== false);
    const out = { id: j.id, result: j.result || [], total: j.total || 0, inexact: !!j.inexact };
    // Long readings skip the cache both ways, so they never push out the price check entries.
    return opts.noCache ? out : this.remember(key, out);
  }

  async fetchListings(ids, queryId, opts = {}) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 10) throw new TradeError(tr('Lote inválido', 'Invalid batch'));
    if (!/^[A-Za-z0-9_-]+$/.test(queryId) || ids.some((i) => !/^[a-f0-9]+$/i.test(i))) throw new TradeError(tr('Consulta inválida', 'Invalid query'));
    const key = 'fetch:' + (opts.forceAnonymous ? 'anon:' : '') + ids.join(',');
    const hit = !opts.noCache && this.cached(key, CACHE_TTL_MS);
    if (hit) return hit.map((r) => (r.listing && this.spentTokens.has(r.listing.hideout_token) ? { ...r, listing: { ...r.listing, hideout_token: undefined } } : r));
    const j = await this.httpOrAnonymous(`${API}/fetch/${ids.join(',')}?query=${queryId}&realm=poe2`, {
      gate: 'fetch',
      maxWaitMs: opts.maxWaitMs ?? MAX_WAIT_MS,
      forceAnonymous: !!opts.forceAnonymous,
      reserve: opts.reserve || 0,
      signal: opts.signal,
    }, opts.anonRetry !== false);
    // Diagnostics (no personal data).
    const rs = (j.result || []).filter(Boolean);
    this.log('preço: anúncios', { n: rs.length, sussurro: rs.filter((r) => r.listing && r.listing.whisper).length, token: rs.filter((r) => r.listing && r.listing.whisper_token).length, esconderijo: rs.filter((r) => r.listing && r.listing.hideout_token).length, online: rs.filter((r) => r.listing && r.listing.account && r.listing.account.online).length, imediata: rs.filter((r) => r.listing && r.listing.fee != null).length });
    const rows = (j.result || []).filter(Boolean);
    return opts.noCache ? rows : this.remember(key, rows);
  }

  // Live search may send one signed token for a batch of new listings; it dies in seconds, so it is fetched once and never cached.
  async fetchLiveBatch(token, queryId) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9._-]{16,4096}$/.test(token) || !/^[A-Za-z0-9_-]+$/.test(String(queryId))) throw new TradeError(tr('Consulta inválida', 'Invalid query'));
    const j = await this.http(`${API}/fetch/${token}?query=${queryId}&realm=poe2`, { gate: 'fetch', maxWaitMs: LIVE_WAIT_MS, requireLogin: true, fresh: true });
    return (j.result || []).filter(Boolean);
  }

  // Same request as the site's "Travel to Hideout" button: one per player click, signed in only, no retry.
  async travelToHideout(token) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9._~+/=-]{16,4096}$/.test(token)) throw new TradeError(tr('Anúncio sem viagem ao esconderijo.', 'This listing has no hideout travel.'));
    // Checked before the rate gate, so a click while signed out does not use up the next slot.
    if (!(await this.hasLogin())) throw new TradeError(tr('Entre na sua conta do trade em Configurações → Preço.', 'Sign in to the trade site in Settings → Price.'), { code: 'login' });
    const j = await this.http(`${API}/whisper`, {
      method: 'POST',
      body: { token },
      gate: 'travel',
      maxWaitMs: 0,
      fresh: true,
      requireLogin: true,
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    }).catch((err) => {
      // Not in the seller's league: the token is still good once the player switches league.
      if (err.status === 400 && /same league/i.test(err.message))
        throw new TradeError(tr('Você precisa estar online na mesma liga do vendedor. Entre nessa liga e clique de novo.', 'You must be online in the same league as the seller. Join that league and click again.'), { status: 400, code: 'league' });
      throw err;
    });
    if (this.spentTokens.size > 500) this.spentTokens.clear();
    this.spentTokens.add(token);
    this.log('esconderijo: viagem pedida', { ok: !!j.success });
    return { success: !!j.success };
  }

  async exchange(league, query) {
    const key = 'exchange:' + league + JSON.stringify(query);
    const hit = this.cached(key, CACHE_TTL_MS);
    if (hit) return hit;
    this.precheck(['exchange']);
    const j = await this.httpOrAnonymous(`${API}/exchange/poe2/${encodeURIComponent(league)}`, { method: 'POST', body: query, gate: 'exchange' });
    const result = Array.isArray(j.result) ? j.result : Object.values(j.result || {});
    return this.remember(key, { id: j.id, total: j.total || 0, result });
  }

  // Prices in Divine; a failed download keeps the old prices, but with `force` the failure is reported.
  // `watch: false` = a one-off read (net worth) that must not keep the page refreshing in the background.
  async ninja(league, type, force = false, { watch = true } = {}) {
    if (!NINJA_TYPES.has(type) && !NINJA_UNIQUE_TYPES.has(type)) return null;
    const key = `${league}:${type}`;
    let entry = this.prices.get(key);
    if (!entry) this.prices.set(key, (entry = { league, type, value: null, interest: 0, loading: null }));
    if (watch) {
      entry.interest = Date.now();
      this.watchPrices();
    }
    if (entry.value && !force && Date.now() - entry.value.at < PRICE_AGE_MS) return entry.value;
    // poe.ninja just failed: keep the old prices for a while instead of waiting on it at every check.
    if (entry.value && !force && Date.now() - (entry.failedAt || 0) < FAIL_TTL_MS) return entry.value;
    // Nothing saved yet: repeat the last failure for a moment instead of asking again on every keystroke.
    if (!entry.value && !force && entry.lastError && Date.now() - (entry.failedAt || 0) < NINJA_RETRY_MS) throw entry.lastError;
    try {
      return await this.downloadPrices(entry);
    } catch (err) {
      entry.failedAt = Date.now();
      entry.lastError = err;
      if (entry.value && !force) return entry.value;
      throw err;
    }
  }

  downloadPrices(entry) {
    entry.loading ??= this.fetchPrices(entry.league, entry.type)
      .then((value) => (entry.value = value))
      .finally(() => (entry.loading = null));
    return entry.loading;
  }

  watchPrices() {
    if (this.priceTimer) return;
    this.priceTimer = setInterval(() => {
      const now = Date.now();
      for (const e of this.prices.values()) {
        if (!e.value || now - e.value.at < PRICE_AGE_MS || now - e.interest > PRICE_INTEREST_MS) continue;
        void this.downloadPrices(e).catch(() => null);
      }
    }, PRICE_CHECK_MS);
    this.priceTimer.unref?.();
  }

  async fetchPrices(league, type) {
    if (NINJA_UNIQUE_TYPES.has(type)) return this.fetchUniquePrices(league, type);
    // Always revalidated: our memory is the cache, so `at` is the real time of the prices.
    const j = await this.http(`${NINJA}/poe2/api/economy/exchange/current/overview?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`, { fresh: true });
    const names = new Map((j.items || []).map((i) => [i.id, i]));
    const lines = {};
    for (const l of j.lines || []) {
      const it = names.get(l.id);
      lines[l.id] = {
        name: it?.name || l.id,
        value: l.primaryValue,
        change: l.sparkline?.totalChange ?? null,
        volume: l.volumePrimaryValue ?? null,
        detailsId: it?.detailsId || '',
        image: it?.image || '',
        spark: Array.isArray(l.sparkline?.data) ? l.sparkline.data : [],
      };
    }
    // Divine has no line of its own: it enters with value 1.
    const primary = j.core?.primary || 'divine';
    const pit = names.get(primary);
    if (pit && !lines[primary]) lines[primary] = { name: pit.name, value: 1, change: null, volume: null, detailsId: pit.detailsId || '', image: pit.image || '', spark: [] };
    const unpriced = {};
    for (const [id, it] of names) if (!lines[id]) unpriced[id] = { name: it.name || id, image: it.image || '' };
    return { rates: j.core?.rates || {}, primary, lines, unpriced, at: Date.now() };
  }

  // Keyed by detailsId: the same unique shows once per base (e.g. its Runemastered version).
  async fetchUniquePrices(league, type) {
    let j;
    try {
      j = await this.http(`${NINJA}/poe2/api/economy/stash/current/item/overview?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`, { fresh: true });
    } catch (err) {
      // poe.ninja answers 404 for a category with nothing listed in the league yet.
      if (err?.status === 404) return { rates: {}, primary: 'divine', lines: {}, unpriced: {}, at: Date.now() };
      throw err;
    }
    const lines = {};
    for (const l of j.lines || []) {
      if (!l?.detailsId || typeof l.primaryValue !== 'number') continue;
      lines[l.detailsId] = {
        name: l.name || l.detailsId,
        base: l.baseType || '',
        value: l.primaryValue,
        change: l.sparkLine?.totalChange ?? null,
        volume: null,
        listings: typeof l.listingCount === 'number' ? l.listingCount : null,
        detailsId: l.detailsId,
        image: l.icon || '',
        spark: lastDays(l.sparkLine?.data),
      };
    }
    return { rates: j.core?.rates || {}, primary: j.core?.primary || 'divine', lines, unpriced: {}, at: Date.now() };
  }
}

// Upgrader search (pages, weight and count adjustments) lives in its own file.
require('./trade-upgrade.cjs').addUpgradeSearch(TradeClient, TradeError);

module.exports = { TradeClient, TradeError, RateGate, LIVE_WAIT_MS };
