'use strict';
// Mirrors only the app's own windows, never the screen or the game.
// Listens on 127.0.0.1 only, checks Host (anti DNS rebinding), sends data only with the key; read only, nothing goes online.
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream');
const { tr } = require('../app/lang.cjs');

const PAGE = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Guia do Exilado - OBS</title>
<style>
  html, body { margin: 0; background: transparent; overflow: hidden; }
  #screen { position: fixed; left: 0; top: 0; }
  .replayer-mouse, .replayer-mouse-tail { display: none !important; }
  #cur { position: absolute; width: 24px; height: 24px; pointer-events: none; z-index: 9; display: none; will-change: left, top; }
  #cur svg { display: block; filter: drop-shadow(0 1px 1px rgba(0,0,0,.5)); }
  #cur i { position: absolute; left: -14px; top: -14px; width: 28px; height: 28px; border-radius: 50%; background: rgba(255,255,255,.28); display: none; }
  #cur.down i { display: block; }
  .replayer-wrapper, .replayer-wrapper iframe { background: transparent !important; border: 0 !important; outline: 0 !important; }
  /* Same color scheme as the app's pages (dark): otherwise the browser paints an opaque backdrop behind transparent windows. */
  .replayer-wrapper iframe { color-scheme: dark; }
</style></head>
<body><div id="screen"></div>
<script>
(function () {
  var qs = new URLSearchParams(location.search);
  var key = qs.get('key') || '';
  /*
   * Old per-overlay links (&only=hud, alarm, note, main) are gone: such a source stays empty instead of showing the whole
   * Guide inside a box the streamer placed for one overlay.
   */
  if (qs.get('only')) return;
  var screenEl = document.getElementById('screen');
  var layers = {};
  var live = {};
  var size = { w: 16, h: 9 };
  /* Nobody clicks in OBS: the drag handles and close buttons of the HUD, timer and notes are left out. */
  var LIVE_RULES = [
    'app-hud .grip, app-hud .hclose, app-widget-alarm .grip, app-widget-alarm .close, app-widget-note .grip, app-widget-note .close { display: none !important; }',
    /* A canvas is not replayed: the tree sends a copy of its drawing as an image that only OBS shows. */
    'app-tree-overlay .obs-frame { display: block !important; }',
    /* rrweb keeps the live page paused, freezing fade-ins at opacity 0; "body" beats its own later rule. */
    'html.rrweb-paused body *, html.rrweb-paused body *::before, html.rrweb-paused body *::after { animation-play-state: running !important; }',
  ];
  /* Each window is its own recorded page, scaled to fill exactly its place on screen (scale from the recorded page size). */
  function place(l) {
    var f = layers[l.name];
    var rd = recs[l.name] && recs[l.name].dims;
    if (!f || !rd) return;
    var sc = (screenEl.clientWidth * l.w / size.w) / rd.w;
    f.style.width = rd.w + 'px'; f.style.height = rd.h + 'px';
    f.style.left = pct(l.x, size.w); f.style.top = pct(l.y, size.h);
    f.style.zIndex = l.z;
    /* Windows 11 rounds the corners of a window that is not maximized (8 px on screen); the recorded page is square. */
    f.style.borderRadius = l.round ? (l.round * rd.w / l.w) + 'px' : '0';
    f.style.background = l.bg || 'transparent';
    f.style.transform = 'scale(' + sc + ')';
  }
  /* Recorded windows: replays live the events recorded by each window itself (rrweb), no images. */
  var recs = {}, early = {}, earlyMeta = {}, rrLoading = false, rrQueue = [];
  function loadCss(href) { var c = document.createElement('link'); c.rel = 'stylesheet'; c.href = href; document.head.appendChild(c); }
  function withRr(cb) {
    if (window.rrweb) return cb();
    rrQueue.push(cb);
    if (rrLoading) return;
    rrLoading = true;
    loadCss('obs-api/rrweb.css?key=' + encodeURIComponent(key));
    var sc = document.createElement('script');
    sc.src = 'obs-api/rrweb.js?key=' + encodeURIComponent(key);
    sc.onload = function () { var q = rrQueue; rrQueue = []; q.forEach(function (f) { f(); }); };
    sc.onerror = function () { rrLoading = false; rrQueue = []; };
    document.head.appendChild(sc);
  }
  function ensureRec(name) {
    if (layers[name]) return;
    var box = document.createElement('div');
    box.style.cssText = 'position:absolute;transform-origin:0 0;overflow:hidden;pointer-events:none';
    layers[name] = box;
    screenEl.appendChild(box);
    var rec = recs[name] = { replayer: null, shown: null, buf: [], ready: false, meta: null, dims: null, cursor: null };
    if (name === 'main') {
      rec.cursor = document.createElement('div');
      rec.cursor.id = 'cur';
      rec.cursor.innerHTML = '<i></i><svg width="24" height="24" viewBox="0 0 12 19"><path d="M0.6 0.6 L0.6 15 L4.2 11.8 L6.7 17.8 L9 16.8 L6.5 10.9 L11.2 10.9 Z" fill="#fff" stroke="#000" stroke-width="1" stroke-linejoin="round"/></svg>';
      box.appendChild(rec.cursor);
    }
    withRr(function () {
      if (recs[name] !== rec) return;
      rec.replayer = rec.shown = newPlayer(box);
      var q = rec.buf; rec.buf = [];
      q.forEach(function (m) { feedApp(name, m); });
    });
    var pend = early[name] || []; early[name] = [];
    pend.forEach(function (m) { feedApp(name, m); });
  }
  function feedApp(name, m) {
    var rec = recs[name];
    if (!rec) {
      if (m.type === 4) earlyMeta[name] = m;
      (early[name] = early[name] || []).push(m);
      if (m.type === 2) early[name] = earlyMeta[name] ? [earlyMeta[name], m] : [m];
      return;
    }
    if (m.type === 4 && m.data) { rec.meta = m; rec.dims = { w: m.data.width, h: m.data.height }; if (live[name]) place(live[name]); }
    if (m.type === 3 && m.data && m.data.source === 4) { rec.dims = { w: m.data.width, h: m.data.height }; if (live[name]) place(live[name]); }
    if (!rec.replayer) { if (m.type === 2) rec.buf = rec.meta ? [rec.meta] : []; rec.buf.push(m); return; }
    /* A new full frame (its Meta comes first) goes to a fresh player: the old one is thrown away with every event it kept. */
    if (m.type === 4 && rec.ready) swap(name, rec);
    if (m.type === 2) rec.ready = true;
    if (!rec.ready && m.type !== 4) return;
    try { rec.replayer.addEvent(m); } catch (err) {}
  }
  function newPlayer(root) {
    var r = new rrweb.Replayer([], { root: root, liveMode: true, mouseTail: false, showWarning: false, skipInactive: false, insertStyleRules: LIVE_RULES });
    r.startLive();
    return r;
  }
  function kill(r) { if (r) { try { r.destroy(); } catch (err) {} } }
  /*
   * A live player keeps every event it ever got, so a long live would only grow. Each new full frame of a window starts
   * a new player, hidden until its page and icons are ready; then it replaces the old one (no blink).
   * A window that is hidden in OBS (closed, reopening with another item) drops the old one right away: when it shows
   * again it must never show the previous screen.
   */
  function swap(name, rec) {
    if (rec.replayer !== rec.shown) kill(rec.replayer);
    if (layers[name].style.display === 'none') {
      kill(rec.shown);
      rec.replayer = rec.shown = newPlayer(layers[name]);
      return;
    }
    var next = rec.replayer = newPlayer(layers[name]);
    next.wrapper.style.visibility = 'hidden';
    next.on('fullsnapshot-rebuilded', function () {
      whenLoaded(next, function () {
        if (recs[name] !== rec || rec.replayer !== next || rec.shown === next) return;
        kill(rec.shown);
        next.wrapper.style.visibility = '';
        rec.shown = next;
      });
    });
  }
  /* Waits (1 s at most) for the images and fonts of a new frame. */
  function whenLoaded(r, cb) {
    var t0 = Date.now();
    (function check() {
      var d = r.iframe && r.iframe.contentDocument;
      var ok = d && Array.prototype.every.call(d.images, function (i) { return i.complete; }) && (!d.fonts || d.fonts.status === 'loaded');
      if (ok || Date.now() - t0 > 1000) cb(); else setTimeout(check, 50);
    })();
  }
  /* Window closed for good (menus and popups are created on demand): its replay goes away too. */
  function drop(name) {
    var rec = recs[name];
    if (rec) { if (rec.replayer !== rec.shown) kill(rec.replayer); kill(rec.shown); }
    if (layers[name]) layers[name].remove();
    delete layers[name]; delete recs[name]; delete live[name]; delete early[name]; delete earlyMeta[name];
  }
  function fit() {
    var w = Math.min(innerWidth, innerHeight * size.w / size.h);
    screenEl.style.width = w + 'px';
    screenEl.style.height = (w * size.h / size.w) + 'px';
    for (var n in live) place(live[n]);
  }
  addEventListener('resize', fit);
  function pct(v, t) { return (v / t * 100) + '%'; }
  var es = new EventSource('obs-api/events?key=' + encodeURIComponent(key));
  /* Every connection starts clean: windows of an earlier run of the app (same names) must not stay on screen. */
  es.addEventListener('ver', function (e) {
    if (e.data !== '13') return location.reload();
    for (var n in layers) drop(n);
  });
  es.addEventListener('screen', function (e) { size = JSON.parse(e.data); fit(); });
  es.addEventListener('layer', function (e) {
    var l = JSON.parse(e.data);
    ensureRec(l.name);
    live[l.name] = l;
    place(l);
    layers[l.name].style.display = 'block';
  });
  es.addEventListener('app', function (e) { var m = JSON.parse(e.data); feedApp(m.w, m.e); });
  es.addEventListener('cur', function (e) {
    var rm = recs.main;
    if (!rm || !rm.cursor || !rm.dims) return;
    var c = JSON.parse(e.data);
    rm.cursor.style.display = c.i ? 'block' : 'none';
    rm.cursor.style.left = (c.x * rm.dims.w) + 'px';
    rm.cursor.style.top = (c.y * rm.dims.h) + 'px';
    rm.cursor.className = c.d ? 'down' : '';
  });
  es.addEventListener('hide', function (e) {
    var el = layers[JSON.parse(e.data).name];
    if (el) el.style.display = 'none';
  });
  es.addEventListener('drop', function (e) { drop(JSON.parse(e.data).name); });
  fit();
})();
</script></body></html>`;

/** Data waiting for one OBS client that is not reading; past it, that client is dropped. */
const MAX_PENDING_BYTES = 16 * 1024 * 1024;
/** App files (icons, fonts) stay in OBS's cache for a while: every new frame of a window would fetch them again. */
const APP_FILES_CACHE = 'private, max-age=600';

// pipeline closes the file when OBS drops the request halfway.
function pipeFile(file, res) {
  pipeline(fs.createReadStream(file), res, () => {});
}

class ObsServer {
  constructor(getConfig, log) {
    this.getConfig = getConfig;
    this.log = log;
    this.server = null;
    this.port = 0;
    this.error = '';
    this.clients = new Set();
    this.screen = null;
    this.layers = new Map();
    this.hidden = new Set();
    this.keepAlive = null;
    this.onConnect = null;
    this.rendererDir = '';
  }

  // Local file URLs become paths of this server (/app/).
  publishApp(win, base, event) {
    if (!this.clients.size) return;
    let txt = JSON.stringify(event);
    if (base) txt = txt.split(base).join('/app/');
    this.broadcast('event: app\ndata: {"w":' + JSON.stringify(win) + ',"e":' + txt + '}\n\n');
  }

  publishCursor(c) {
    if (this.clients.size) this.broadcast('event: cur\ndata: ' + JSON.stringify(c) + '\n\n');
  }

  get running() {
    return !!this.server;
  }

  get hasClients() {
    return this.clients.size > 0;
  }

  keyOk(url) {
    const want = String(this.getConfig()?.obs?.key || '');
    const got = String(url.searchParams.get('key') || '');
    if (!want || want.length !== got.length) return false;
    return crypto.timingSafeEqual(Buffer.from(want), Buffer.from(got));
  }

  start(port) {
    this.stop();
    this.error = '';
    this.port = port;
    const server = http.createServer((req, res) => this.handle(req, res));
    server.on('error', (err) => {
      this.error = err.code === 'EADDRINUSE' ? tr('porta em uso', 'port already in use') : String(err.message || err).slice(0, 120);
      this.log?.('obs-server', { error: this.error });
      if (this.server !== server) return;
      this.server = null;
      if (this.keepAlive) clearInterval(this.keepAlive);
      this.keepAlive = null;
    });
    server.listen(port, '127.0.0.1', () => this.log?.('obs-server', { listening: port }));
    this.server = server;
    this.keepAlive = setInterval(() => this.broadcast(': ping\n\n'), 15000);
  }

  stop() {
    if (this.keepAlive) clearInterval(this.keepAlive);
    this.keepAlive = null;
    for (const c of this.clients) c.end();
    this.clients.clear();
    if (this.server) this.server.close();
    this.server = null;
  }

  // A client that stopped reading (OBS frozen) is dropped; OBS reconnects by itself.
  broadcast(text) {
    for (const c of this.clients) {
      if (c.writableLength > MAX_PENDING_BYTES) {
        this.clients.delete(c);
        c.destroy();
        continue;
      }
      c.write(text);
    }
  }

  setScreen(w, h) {
    if (this.screen && this.screen.w === w && this.screen.h === h) return;
    this.screen = { w, h };
    this.broadcast(`event: screen\ndata: ${JSON.stringify(this.screen)}\n\n`);
  }

  setLayer(name, rect, z, extra) {
    const layer = { ...rect, z, ...(extra || {}) };
    this.layers.set(name, layer);
    this.hidden.delete(name);
    this.broadcast(`event: layer\ndata: ${JSON.stringify(this.meta(name, layer))}\n\n`);
  }

  hideLayer(name) {
    if (this.hidden.has(name) || !this.layers.has(name)) return;
    this.hidden.add(name);
    this.broadcast(`event: hide\ndata: ${JSON.stringify({ name })}\n\n`);
  }

  removeLayer(name) {
    if (!this.layers.delete(name)) return;
    this.hidden.delete(name);
    this.broadcast(`event: drop\ndata: ${JSON.stringify({ name })}\n\n`);
  }

  meta(name, l) {
    return { name, x: l.x, y: l.y, w: l.w, h: l.h, z: l.z, round: l.round || 0, bg: l.bg || '' };
  }

  serveApp(res, pathname) {
    const root = this.rendererDir;
    if (!root) return void res.writeHead(404).end();
    let rel;
    try {
      rel = decodeURIComponent(pathname.replace(/^\/app\/?/, '')) || 'index.html';
    } catch {
      return void res.writeHead(400).end(); // address with an invalid %: does not take the app down
    }
    const file = path.normalize(path.join(root, rel));
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return void res.writeHead(404).end();
    const ext = path.extname(file).toLowerCase();
    const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon' };
    res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream', 'Cache-Control': APP_FILES_CACHE });
    pipeFile(file, res);
  }

  handle(req, res) {
    try {
      this.handleInner(req, res);
    } catch (err) {
      this.log?.('obs-server', { error: String(err?.message || err).slice(0, 120) });
      try {
        if (!res.headersSent) res.writeHead(400);
        res.end();
      } catch {
        /* connection already closed */
      }
    }
  }

  handleInner(req, res) {
    const host = String(req.headers.host || '');
    const okHost = host === `127.0.0.1:${this.port}` || host === `localhost:${this.port}`;
    if (!okHost || (req.method !== 'GET' && req.method !== 'HEAD')) {
      res.writeHead(403).end();
      return;
    }
    const url = new URL(req.url || '/', `http://${host}`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(PAGE);
      return;
    }
    // App files (open source, read only) used by the recorded pages; the data still requires the key.
    if (url.pathname.startsWith('/app/') && !url.pathname.includes('..')) return this.serveApp(res, url.pathname);
    if (!this.keyOk(url)) return void res.writeHead(401).end();
    if (url.pathname === '/obs-api/rrweb.js' || url.pathname === '/obs-api/rrweb.css') {
      const js = url.pathname.endsWith('.js');
      res.writeHead(200, { 'Content-Type': js ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8' });
      pipeFile(path.join(__dirname, 'vendor', js ? 'rrweb.min.js' : 'rrweb.css'), res);
      return;
    }
    if (url.pathname === '/obs-api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' });
      res.write('event: ver\ndata: 13\n\n');
      if (this.screen) res.write(`event: screen\ndata: ${JSON.stringify(this.screen)}\n\n`);
      for (const [name, l] of this.layers) {
        res.write(`event: layer\ndata: ${JSON.stringify(this.meta(name, l))}\n\n`);
        if (this.hidden.has(name)) res.write(`event: hide\ndata: ${JSON.stringify({ name })}\n\n`);
      }
      this.clients.add(res);
      if (this.onConnect) setTimeout(() => this.onConnect(), 50);
      req.on('close', () => this.clients.delete(res));
      return;
    }
    res.writeHead(404).end();
  }
}

module.exports = { ObsServer };
