'use strict';
// Which Path of Building folders may have their lua51.dll (native code) loaded.
// The page can name any folder, so the main process decides: folders found by the discovery, picked in the
// Windows folder dialog, saved before this version, or confirmed by the player in a native dialog.
const path = require('node:path');

const key = (p) => path.resolve(String(p || '').trim()).toLowerCase();

class PobTrust {
  // store: a main-process-only file (not the config the page writes); confirm: asks the player, true = allow.
  constructor(store, confirm) {
    this.store = store;
    this.confirm = confirm;
    const saved = store?.read();
    this.paths = new Set(Array.isArray(saved?.paths) ? saved.paths.map(key) : []);
    this.asking = new Map();
  }

  isTrusted(folder) {
    return !!String(folder || '').trim() && this.paths.has(key(folder));
  }

  trust(folder) {
    if (!String(folder || '').trim()) return;
    const k = key(folder);
    if (this.paths.has(k)) return;
    this.paths.add(k);
    this.store?.write({ paths: [...this.paths] });
  }

  // Discovery reply: only the pick it verified as the official PoB2 on its own; scanned or page-sent folders still ask.
  trustDiscovery(data) {
    const sel = data && typeof data === 'object' ? data.selected : null;
    if (sel?.path && sel.identity_status === 'verified' && sel.source !== 'saved' && sel.source !== 'explicit') this.trust(sel.path);
  }

  // Asks once per folder: parallel calls share the same question.
  async allow(folder) {
    if (!String(folder || '').trim()) return false;
    if (this.isTrusted(folder)) return true;
    const k = key(folder);
    if (!this.asking.has(k)) {
      this.asking.set(
        k,
        Promise.resolve()
          .then(() => this.confirm(path.resolve(String(folder).trim())))
          .catch(() => false)
          .then((ok) => {
            if (ok) this.trust(folder);
            return !!ok;
          })
          .finally(() => this.asking.delete(k)),
      );
    }
    return this.asking.get(k);
  }
}

// Commands that only read files; every other one may boot Lua from pob_path.
const READ_ONLY_METHODS = new Set(['ping', 'shutdown', 'discover_pob', 'validate_pob', 'import_pob_code']);

module.exports = { PobTrust, READ_ONLY_METHODS };
