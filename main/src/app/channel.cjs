'use strict';
// Only reads a status file: no Twitch calls, no user data, no keys.
const { net } = require('electron');

// Empty = GitHub file only. A per-user Worker poll blew the account-wide 100k/day Workers limit.
const WORKER_URL = '';
const GITHUB_URL = 'https://raw.githubusercontent.com/zahduk/guia-do-exilado-status/main/twitch.json';
const STATUS_URLS = [WORKER_URL, GITHUB_URL].filter(Boolean);
const POLL_MS = WORKER_URL ? 3 * 60 * 1000 : 5 * 60 * 1000;
/** A status older than this is ignored (the bot stopped or GitHub is late). */
const MAX_AGE_MS = 40 * 60 * 1000;

function clean(v, max) {
  return typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '';
}

class ChannelWatcher {
  constructor(emit, log, enabled) {
    this.emit = emit;
    this.log = log;
    this.enabled = enabled;
    this.timer = null;
    this.status = null;
  }

  start() {
    // Visual tests only: GDE_FAKE_LIVE=1 simulates a live stream.
    if (process.env.GDE_FAKE_LIVE) {
      setTimeout(() => this.set({ live: true, title: 'Campanha do zero', game: 'Path of Exile 2', viewers: 128 }), 1500);
      return;
    }
    void this.check();
    this.timer = setInterval(() => void this.check(), POLL_MS);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async check() {
    if (!this.enabled() || process.env.GDE_FAKE_LIVE) return this.status;
    try {
      let raw = null;
      let lastError = null;
      for (const url of STATUS_URLS) {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 10000);
        try {
          const res = await net.fetch(url, { signal: ctl.signal, headers: { 'Cache-Control': 'no-cache' } });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const parsed = JSON.parse((await res.text()).slice(0, 4000));
          if (typeof parsed.live !== 'boolean') throw new Error('resposta sem "live"');
          raw = parsed;
          break;
        } catch (err) {
          lastError = err;
        } finally {
          clearTimeout(t);
        }
      }
      if (!raw) throw lastError || new Error('sem endereço de status');
      const updated = Date.parse(raw.updated);
      const fresh = Number.isFinite(updated) && Date.now() - updated < MAX_AGE_MS;
      this.set({
        live: fresh && raw.live === true,
        title: clean(raw.title, 140),
        game: clean(raw.game, 80),
        viewers: Math.max(0, Math.min(10_000_000, Number(raw.viewers) || 0)),
      });
    } catch (err) {
      // No network or file not there yet: stays "offline" (shows YouTube).
      this.log?.('channel-status', { error: String(err?.message || err).slice(0, 120) });
      this.set({ live: false, title: '', game: '', viewers: 0 });
    }
    return this.status;
  }

  set(next) {
    const same = this.status && JSON.stringify(this.status) === JSON.stringify(next);
    this.status = next;
    if (!same) this.emit(next);
  }
}

module.exports = { ChannelWatcher };
