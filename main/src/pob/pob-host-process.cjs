'use strict';
/** Child process hosting the LuaJIT engine (koffi + lua51.dll) over IPC. */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { LuaHost, PobError } = require('./lua-host.cjs');
const {
  detectCommonPobInstallation,
  detectPobIdentity,
  discoverPobInstallations,
  validatePobPath,
} = require('./pob-discovery.cjs');
const { importPobCode } = require('./pob-import.cjs');
const { ItemEvaluationCache, evaluateItem, normalizeMetrics } = require('./pob-evaluator.cjs');
const {
  handleTraderDetectSlot,
  handleTraderEvaluateResults,
  handleTraderGenerateQuery,
  handleTraderGetMeta,
  handleTraderListSlotMods,
  handleTraderParseUrl,
} = require('./pob-trader.cjs');

function normalizeContext(value) {
  const ctx = String(value || 'MAP').trim().toUpperCase();
  return ctx === 'BOSS' ? 'BOSS' : 'MAP';
}

const MAX_BUILD_FILE_BYTES = 32 * 1024 * 1024;

function fileRevisionToken(filePath) {
  const st = fs.statSync(filePath);
  if (st.size > MAX_BUILD_FILE_BYTES) throw new Error('build file too large');
  const buf = fs.readFileSync(filePath);
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  return `${sha}:${Math.trunc(st.mtimeMs)}:${st.size}`;
}

class HostState {
  constructor() {
    this.host = null;
    this.pobPath = '';
    this.buildPath = '';
    this.buildRevision = '';
    this.context = 'MAP';
    this.itemSet = '';
    this.treeSet = '';
    this.loadout = '';
    this.lastLoadReloaded = false;
    this.lastBuildInfo = null;
    this.itemCache = new ItemEvaluationCache();
  }

  closeHost() {
    if (this.host) {
      try {
        if (this.host._booted) {
          this.host.dispatchBridge('shutdown', {});
        }
      } catch {
        /* ignore */
      }
      try {
        this.host.close();
      } catch {
        /* ignore */
      }
      this.host = null;
    }
    this.buildPath = '';
    this.buildRevision = '';
    this.lastBuildInfo = null;
    this.itemCache.invalidate();
  }

  ensureHost(pobPath = '') {
    let candidate = String(pobPath || this.pobPath || '').trim();
    if (!candidate) {
      // Without a trust gate (tests, CLI); the app pins pob_path in PobWorker.request first.
      candidate = detectCommonPobInstallation();
      if (!candidate) {
        throw new PobError(
          'POB_PATH_INVALID',
          'Path of Building 2 installation folder was not found. Select it in settings.',
        );
      }
    }
    const resolved = path.resolve(candidate);
    if (this.host && this.pobPath === resolved) {
      return this.host;
    }
    this.closeHost();
    const host = new LuaHost(resolved);
    try {
      host.boot();
    } catch (err) {
      // A boot that fails (PoB never opened, bad folder) must not keep its Lua state alive.
      host.close();
      throw err;
    }
    this.host = host;
    this.pobPath = resolved;
    return host;
  }

  _collectPresets(host) {
    return {
      item_sets: host.dispatchBridge('list_item_sets', {}),
      tree_sets: host.dispatchBridge('list_tree_sets', {}),
      loadouts: host.dispatchBridge('list_loadouts', {}),
    };
  }

  _decorateBuild(raw) {
    const out = raw && typeof raw === 'object' ? { ...raw } : {};
    if (out.metrics && !out.normalized) {
      out.normalized = normalizeMetrics(out.metrics);
    }
    return out;
  }

  loadBuild({ pob_path = '', build_path = '', context = 'MAP', item_set = '', tree_set = '', loadout = '' } = {}) {
    const rawBuild = String(build_path || '').trim();
    if (!rawBuild) {
      throw new PobError('NO_BUILD_LOADED', 'No PoB2 build file path was provided.');
    }
    const resolvedBuild = path.resolve(rawBuild);
    if (!fs.existsSync(resolvedBuild)) {
      throw new PobError('BUILD_NOT_FOUND', `Build XML file not found: ${resolvedBuild}`);
    }

    const normCtx = normalizeContext(context);
    const revToken = fileRevisionToken(resolvedBuild);
    const host = this.ensureHost(pob_path);
    const prevIdentity = `${this.buildPath}|${this.buildRevision}|${this.context}|${this.itemSet}|${this.treeSet}|${this.loadout}`;
    // Lua keeps the last active set when it reuses a build, so going back to the default needs a fresh parse.
    const selectionCleared = (this.itemSet && !item_set) || (this.treeSet && !tree_set) || (this.loadout && !loadout);
    if (selectionCleared) host.dispatchBridge('unload_build', {});

    let info = host.dispatchBridge('load_build', {
      path: resolvedBuild,
      context: normCtx,
      revision: revToken,
    });
    const reloaded = !!info?.reloaded;

    if (loadout) {
      host.dispatchBridge('set_active_loadout', { name: String(loadout) });
    }
    if (item_set) {
      host.dispatchBridge('set_active_item_set', { item_set_id: String(item_set) });
    }
    if (tree_set) {
      host.dispatchBridge('set_active_tree_set', { tree_set_id: String(tree_set) });
    }
    if (loadout || item_set || tree_set) {
      info = host.dispatchBridge('get_build_info', {});
    }

    const nextIdentity = `${resolvedBuild}|${revToken}|${normCtx}|${item_set || ''}|${tree_set || ''}|${loadout || ''}`;
    if (prevIdentity !== nextIdentity || reloaded) {
      this.itemCache.invalidate();
    }

    this.buildPath = resolvedBuild;
    this.buildRevision = revToken;
    this.context = normCtx;
    this.itemSet = String(item_set || '');
    this.treeSet = String(tree_set || '');
    this.loadout = String(loadout || '');
    this.lastLoadReloaded = reloaded;

    const decorated = this._decorateBuild(info);
    this.lastBuildInfo = decorated;

    return {
      build: decorated,
      presets: this._collectPresets(host),
      context: this.context,
      reloaded,
    };
  }

  setPreset({ context, item_set, tree_set, loadout } = {}) {
    if (!this.host || !this.buildPath) {
      throw new PobError('NO_BUILD_LOADED', 'Load a PoB2 build before changing presets.');
    }
    return this.loadBuild({
      pob_path: this.pobPath,
      build_path: this.buildPath,
      context: context !== undefined ? context : this.context,
      item_set: item_set !== undefined ? String(item_set) : this.itemSet,
      tree_set: tree_set !== undefined ? String(tree_set) : this.treeSet,
      loadout: loadout !== undefined ? String(loadout) : this.loadout,
    });
  }
}

const HANDLERS = {
  ping(state) {
    return {
      pong: true,
      runtime: 'node-koffi',
      node: process.versions.node,
      engine_running: !!state.host,
      pob_path: state.pobPath,
      build_path: state.buildPath,
    };
  },

  discover_pob(_state, params) {
    return discoverPobInstallations(String(params?.saved_path || '').trim());
  },

  validate_pob(_state, params) {
    const rawPath = String(params?.pob_path || '').trim();
    const res = validatePobPath(rawPath);
    if (!res.valid) {
      return { valid: false, code: res.code, message: res.message, details: res.details ?? null };
    }
    const ident = detectPobIdentity(res.path);
    return {
      valid: true,
      path: res.path,
      version: res.version || ident.version,
      layout: res.layout || ident.layout,
      status: ident.status,
    };
  },

  async import_pob_code(_state, params) {
    return importPobCode(params?.input, params?.dest_path);
  },

  load_build(state, params) {
    return state.loadBuild({
      pob_path: params?.pob_path,
      build_path: params?.build_path,
      context: params?.context || state.context || 'MAP',
      item_set: params?.item_set || '',
      tree_set: params?.tree_set || '',
      loadout: params?.loadout || '',
    });
  },

  list_presets(state) {
    if (!state.host || !state.buildPath) {
      throw new PobError('NO_BUILD_LOADED', 'Load a PoB2 build before listing presets.');
    }
    return { ...state._collectPresets(state.host), context: state.context };
  },

  set_preset(state, params) {
    return state.setPreset({
      context: params?.context,
      item_set: params?.item_set,
      tree_set: params?.tree_set,
      loadout: params?.loadout,
    });
  },

  evaluate_item(state, params) {
    const buildPath = String(params?.build_path || state.buildPath || '').trim();
    if (!buildPath) {
      throw new PobError('NO_BUILD_LOADED', 'No PoB2 build is configured or loaded.');
    }
    const pobPath = params?.pob_path || state.pobPath;
    const context = normalizeContext(params?.context || state.context || 'MAP');
    const itemSet = params?.item_set !== undefined && params?.item_set !== null ? String(params.item_set) : state.itemSet;
    const treeSet = params?.tree_set !== undefined && params?.tree_set !== null ? String(params.tree_set) : state.treeSet;
    const loadout = params?.loadout !== undefined && params?.loadout !== null ? String(params.loadout) : state.loadout;

    const loadRes = state.loadBuild({
      pob_path: pobPath,
      build_path: buildPath,
      context,
      item_set: itemSet,
      tree_set: treeSet,
      loadout,
    });

    const buildMeta = {
      identityKey: `${state.buildPath}|${state.buildRevision}|${state.itemSet}|${state.treeSet}|${state.loadout}`,
      buildPath: state.buildPath,
      context: state.context,
      itemSet: state.itemSet,
      treeSet: state.treeSet,
      loadout: state.loadout,
      reloaded: !!loadRes.reloaded,
      buildInfo: loadRes.build?.build || loadRes.build || {},
    };

    const result = evaluateItem(state.host, buildMeta, params, state.itemCache);
    attachPobLines(state.host, result, String(params?.item_raw || ''));
    return result;
  },

  trader_get_meta: (state, params) => handleTraderGetMeta(state, params),
  trader_detect_slot: (state, params) => handleTraderDetectSlot(state, params),
  trader_list_slot_mods: (state, params) => handleTraderListSlotMods(state, params),
  trader_generate_query: (state, params) => handleTraderGenerateQuery(state, params),
  trader_evaluate_results: (state, params) => handleTraderEvaluateResults(state, params),
  trader_parse_url: (state, params) => handleTraderParseUrl(state, params),

  shutdown(state) {
    state.closeHost();
    return { shutting_down: true };
  },
};

/** Optional: a failure here never fails the evaluation. */
function attachPobLines(host, result, itemRaw) {
  if (!itemRaw || !Array.isArray(result?.slots)) return;
  for (const entry of result.slots) {
    const pres = entry?.presentation;
    if (!pres || Array.isArray(pres.pob_lines) || pres.verdict === 'NOT_EVALUATED') continue;
    try {
      const reply = host.dispatchTrader('compare_lines', { slot_name: entry.pob_slot, item_raw: itemRaw });
      pres.pob_lines = Array.isArray(reply?.lines) ? reply.lines : [];
    } catch {
      // Left unset so the cached result retries next time instead of keeping an empty list.
      delete pres.pob_lines;
    }
  }
}

function toErrorPayload(err) {
  if (err instanceof PobError) return err.toPayload();
  if (err && typeof err === 'object' && err.code && err.message) {
    return { code: String(err.code), message: String(err.message), details: err.details ?? null };
  }
  return { code: 'HOST_ERROR', message: String(err?.message || err || 'Unknown PoB2 host error'), details: null };
}

function sendReply(payload) {
  if (process.parentPort) {
    process.parentPort.postMessage(payload);
  } else if (typeof process.send === 'function') {
    process.send(payload);
  }
}

const state = new HostState();
let queue = Promise.resolve();

async function handleRequest(req) {
  let reqId = null;
  try {
    if (!req || typeof req !== 'object') {
      throw new PobError('INVALID_INPUT', 'Request must be an object.');
    }
    reqId = req.id ?? null;
    const method = String(req.method || '').trim();
    const params = req.params && typeof req.params === 'object' ? req.params : {};
    const handler = HANDLERS[method];
    if (!handler) {
      sendReply({ id: reqId, ok: false, error: { code: 'UNKNOWN_METHOD', message: `Unknown method: ${method}` } });
      return;
    }
    const result = await handler(state, params);
    sendReply({ id: reqId, ok: true, result });
    if (method === 'shutdown') {
      setTimeout(() => process.exit(0), 20);
    }
  } catch (err) {
    sendReply({ id: reqId, ok: false, error: toErrorPayload(err) });
  }
}

function enqueueMessage(req) {
  queue = queue.then(
    () => handleRequest(req),
    () => handleRequest(req),
  );
}

if (process.parentPort) {
  process.parentPort.on('message', (ev) => enqueueMessage(ev?.data));
} else {
  process.on('message', (msg) => enqueueMessage(msg));
}

process.on('SIGTERM', () => {
  state.closeHost();
  process.exit(0);
});
process.on('SIGINT', () => {
  state.closeHost();
  process.exit(0);
});
