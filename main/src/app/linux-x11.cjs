'use strict';
// Foreground window and key injection for PoE2 on Linux (X11 or XWayland).
// Same sequence as libuiohook post_event.c when USE_XTEST is off, which is how
// uiohook-napi (Exiled Exchange 2, MIT) is built: XSendEvent to XGetInputFocus.
// Ctrl is its own KeyPress/KeyRelease; the letter carries ControlMask in state.
// XTest is not used: on GNOME/Xwayland it opens the RemoteDesktop portal and steals focus.
// This file is original; it is not a copy of that project.
// Overlay placement stays on the screen under the mouse: reading the game's client rect is not implemented.
const fs = require('node:fs');
const path = require('node:path');
const { installDirFromBlob } = require('../host-files/linux-paths.cjs');

const BROWSER = /(chrome|chromium|edge|firefox|brave|opera|vivaldi|discord|youtube|twitch)/i;
// Proton opens several windows with the game's class. Only the real client is the game.
const HELPER_TITLE = /^(default ime|steam|input|xalia event window)$/i;

function isGameWindow(title, className, resName) {
  const t = String(title || '').trim();
  const cls = String(className || '');
  const name = String(resName || '');
  if (BROWSER.test(t) || HELPER_TITLE.test(t)) return false;
  const poe2Id = /steam_app_2694490/i.test(cls) || /steam_app_2694490/i.test(name);
  const poeExe = /pathofexile/i.test(cls) || /pathofexile/i.test(name) || cls === 'POEWindowClass';
  if (/^path of exile\s*$/i.test(t) && !poe2Id && !/path of exile 2/i.test(cls + name)) return false;
  if (/^path of exile 2$/i.test(t)) return true;
  if (!t) return false;
  if (poe2Id || poeExe) return /^path of exile 2\b/i.test(t);
  return /^path of exile 2\b/i.test(t) && t.length <= 80;
}

// koffi.decode of more than one integer comes back as a TypedArray. Array#concat does not flatten those.
function asIds(decoded) {
  if (decoded == null) return [];
  if (typeof decoded === 'number' || typeof decoded === 'bigint') return [num(decoded)];
  if (ArrayBuffer.isView(decoded)) return Array.from(decoded, (v) => num(v));
  if (Array.isArray(decoded)) return decoded.flatMap(asIds);
  return [num(decoded)];
}

// Windows virtual-key codes used by win32.cjs, as X11 keysyms (keysymdef.h).
const XK_F1 = 0xffbe;
const XK_KP_0 = 0xffb0;

function vkKeysyms(vk) {
  if (vk >= 0x41 && vk <= 0x5a) return [0x61 + (vk - 0x41)];
  if (vk >= 0x30 && vk <= 0x39) return [vk];
  if (vk >= 0x70 && vk <= 0x87) return [XK_F1 + (vk - 0x70)];
  if (vk >= 0x60 && vk <= 0x69) return [XK_KP_0 + (vk - 0x60)];
  const named = {
    0x11: [0xffe3, 0xffe4],
    0xa2: [0xffe3],
    0xa3: [0xffe4],
    0x12: [0xffe9, 0xffea],
    0xa4: [0xffe9],
    0xa5: [0xffea],
    0x10: [0xffe1, 0xffe2],
    0xa0: [0xffe1],
    0xa1: [0xffe2],
    0x20: [0x20],
    0x09: [0xff09],
    0x0d: [0xff0d],
    0x08: [0xff08],
    0x2e: [0xffff],
    0x2d: [0xff63],
    0x24: [0xff50],
    0x23: [0xff57],
    0x21: [0xff55],
    0x22: [0xff56],
    0x26: [0xff52],
    0x28: [0xff54],
    0x25: [0xff51],
    0x27: [0xff53],
    0x14: [0xffe5],
    0x1b: [0xff1b],
    0xbb: [0x3d],
    0xbd: [0x2d],
    0x6b: [0xffab],
    0x6d: [0xffad],
  };
  return named[vk] || [];
}

function writeWide(buf, text) {
  const s = String(text || '');
  const n = Math.min(s.length, Math.max(0, (buf?.length || 1) - 1));
  for (let i = 0; i < n; i++) buf[i] = s.charCodeAt(i);
  if (buf && n < buf.length) buf[n] = 0;
  return n;
}

function num(v) {
  if (typeof v === 'bigint') return Number(v);
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

// Windows VK_LBUTTON/RBUTTON/MBUTTON -> XQueryPointer masks. Button2 is the middle button, Button3 the right.
function mouseButtonMask(vk) {
  if (vk === 0x01) return 256;
  if (vk === 0x02) return 1024;
  if (vk === 0x04) return 512;
  return 0;
}

function findOnPath(name, env = process.env) {
  const pathEnv = env.PATH || env.Path || '';
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    const full = path.join(dir, name);
    try {
      fs.accessSync(full, fs.constants.X_OK);
      return full;
    } catch {
      /* next PATH entry */
    }
  }
  return '';
}

function logLine(msg, extra) {
  try {
    require('./debug-log.cjs').dlog(msg, extra);
  } catch {
    /* outside Electron (unit tests) */
  }
}

let errorHandler = null;

function createApi() {
  let koffi;
  let x11;
  try {
    koffi = require('koffi');
    x11 = koffi.load('libX11.so.6');
  } catch (err) {
    logLine('linux: X11 indisponível', { msg: String(err?.message || err) });
    return null;
  }

  const XOpenDisplay = x11.func('void* XOpenDisplay(const char* name)');
  const XFlush = x11.func('int XFlush(void* dpy)');
  const XFree = x11.func('int XFree(void* p)');
  const XInternAtom = x11.func('uintptr_t XInternAtom(void* dpy, str name, bool only)');
  const XDefaultRootWindow = x11.func('uintptr_t XDefaultRootWindow(void* dpy)');
  const XGetWindowProperty = x11.func(
    'int XGetWindowProperty(void* dpy, uintptr_t w, uintptr_t prop, int64_t off, int64_t len, bool del, uintptr_t req, _Out_ uintptr_t* type, _Out_ int32_t* fmt, _Out_ uintptr_t* nitems, _Out_ uintptr_t* after, _Out_ void** data)',
  );
  const XKeysymToKeycode = x11.func('uint32_t XKeysymToKeycode(void* dpy, uintptr_t keysym)');
  const XQueryKeymap = x11.func('int XQueryKeymap(void* dpy, _Out_ uint8_t* keys)');
  const XQueryPointer = x11.func(
    'bool XQueryPointer(void* dpy, uintptr_t w, _Out_ uintptr_t* root, _Out_ uintptr_t* child, _Out_ int32_t* rx, _Out_ int32_t* ry, _Out_ int32_t* wx, _Out_ int32_t* wy, _Out_ uint32_t* mask)',
  );
  const XRaiseWindow = x11.func('int XRaiseWindow(void* dpy, uintptr_t w)');
  const XSetInputFocus = x11.func('int XSetInputFocus(void* dpy, uintptr_t w, int revert, uint32_t time)');
  const XSetErrorHandler = x11.func('void* XSetErrorHandler(void* cb)');
  const XSendEvent = x11.func('int XSendEvent(void* dpy, uintptr_t w, bool propagate, int64_t mask, void* event)');
  const XSync = x11.func('int XSync(void* dpy, bool discard)');
  const XGetInputFocus = x11.func('int XGetInputFocus(void* dpy, _Out_ uintptr_t* win, _Out_ int32_t* revert)');
  const XQueryTree = x11.func(
    'int XQueryTree(void* dpy, uintptr_t w, _Out_ uintptr_t* root, _Out_ uintptr_t* parent, _Out_ void** children, _Out_ uint32_t* n)',
  );
  const XLockDisplay = x11.func('void XLockDisplay(void* dpy)');
  const XUnlockDisplay = x11.func('void XUnlockDisplay(void* dpy)');
  const XInitThreads = x11.func('int XInitThreads()');
  try {
    XInitThreads();
  } catch {
    /* locking still works on the thread that opened the display */
  }

  if (!errorHandler) {
    const proto = koffi.proto('int GdeXError(void* dpy, void* ev)');
    errorHandler = koffi.register(() => 0, koffi.pointer(proto));
    XSetErrorHandler(errorHandler);
  }

  const dpy = XOpenDisplay(null);
  if (!dpy) {
    logLine('linux: X11 indisponível', { msg: 'XOpenDisplay falhou (DISPLAY vazio ou sem XWayland)' });
    return null;
  }

  const atoms = new Map();
  function atom(name) {
    if (atoms.has(name)) return atoms.get(name);
    const id = num(XInternAtom(dpy, name, false));
    atoms.set(name, id);
    return id;
  }

  function readProp(win, name) {
    const prop = atom(name);
    if (!prop || !win) return null;
    const type = [0];
    const fmt = [0];
    const nitems = [0];
    const after = [0];
    const data = [null];
    const status = XGetWindowProperty(dpy, win, prop, 0, 4096, false, 0, type, fmt, nitems, after, data);
    if (status !== 0 || !data[0]) return null;
    const format = num(fmt[0]);
    const count = num(nitems[0]);
    try {
      if (!count || count > 4096) return { format, values: [] };
      if (format === 32) return { format, values: asIds(koffi.decode(data[0], 'uint32_t', count)).filter(Boolean) };
      if (format === 8) return { format, values: Buffer.from(koffi.decode(data[0], 'uint8_t', count)) };
      return null;
    } finally {
      try {
        XFree(data[0]);
      } catch {
        /* already freed */
      }
    }
  }

  function card32(win, name) {
    const got = readProp(win, name);
    return got && got.format === 32 ? got.values : [];
  }

  function textOf(win) {
    const utf = readProp(win, '_NET_WM_NAME');
    if (utf?.format === 8 && utf.values.length) return utf.values.toString('utf8').replace(/\0/g, '').trim();
    const legacy = readProp(win, 'WM_NAME');
    if (legacy?.format === 8 && legacy.values.length) return legacy.values.toString('latin1').replace(/\0/g, '').trim();
    return '';
  }

  function classOf(win) {
    const raw = readProp(win, 'WM_CLASS');
    if (raw?.format !== 8) return { name: '', cls: '' };
    const parts = raw.values.toString('latin1').split('\0');
    return { name: parts[0] || '', cls: parts[1] || '' };
  }

  function topLevel() {
    const root = num(XDefaultRootWindow(dpy));
    const listed = card32(root, '_NET_CLIENT_LIST');
    return listed.length ? listed : card32(root, '_NET_CLIENT_LIST_STACKING');
  }

  function treeChildren(win) {
    const root = [0];
    const parent = [0];
    const children = [null];
    const n = [0];
    if (!XQueryTree(dpy, win, root, parent, children, n) || !children[0] || !num(n[0])) return [];
    try {
      return asIds(koffi.decode(children[0], 'uint64_t', num(n[0]))).filter(Boolean);
    } finally {
      try {
        XFree(children[0]);
      } catch {
        /* already freed */
      }
    }
  }

  function describe(win) {
    if (!win) return { title: '', cls: '', name: '' };
    const { name, cls } = classOf(win);
    return { title: textOf(win), cls, name };
  }

  let lastMiss = '';
  let lastFound = -1;
  let stickyGame = 0;
  function noteFound(id) {
    if (id !== lastFound) {
      lastFound = id;
      logLine('linux: janela do jogo', { id, achou: !!id });
    }
    return id;
  }
  function titleOf(win) {
    try {
      return textOf(win);
    } catch {
      return null;
    }
  }
  // A short _NET_CLIENT_LIST (0 or 1 windows) is a bad read, not "the game closed".
  function stickyStillGame() {
    if (!stickyGame) return false;
    const title = titleOf(stickyGame);
    if (title === null || /^path of exile 2$/i.test(String(title).trim())) return true;
    stickyGame = 0;
    return false;
  }
  function treeGame() {
    const root = num(XDefaultRootWindow(dpy));
    const stack = treeChildren(root);
    while (stack.length) {
      const win = stack.pop();
      let info;
      try {
        info = describe(win);
      } catch {
        continue;
      }
      if (/^path of exile 2$/i.test(String(info.title || '').trim())) return win;
      try {
        stack.push(...treeChildren(win));
      } catch {
        /* window gone */
      }
    }
    return 0;
  }
  function findGame() {
    const wins = topLevel();
    let exact = 0;
    for (const win of wins) {
      let info;
      try {
        info = describe(win);
      } catch {
        continue;
      }
      if (/^path of exile 2$/i.test(info.title.trim())) {
        exact = win;
        break;
      }
    }
    if (!exact && wins.length < 2 && !stickyGame) exact = treeGame();
    if (exact) {
      stickyGame = exact;
      lastMiss = '';
      return noteFound(exact);
    }
    if (stickyStillGame()) return noteFound(stickyGame);
    const key = String(wins.length);
    if (key !== lastMiss) {
      lastMiss = key;
      logLine('linux: jogo não está na lista', { janelas: wins.length });
    }
    return noteFound(0);
  }

  function pidOf(win) {
    return card32(win, '_NET_WM_PID')[0] || 0;
  }

  function parentPid(pid) {
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      return Number(rest[1]) || 0;
    } catch {
      return 0;
    }
  }

  function dirFromPid(pid) {
    const bits = [];
    let cur = pid;
    for (let i = 0; i < 6 && cur > 1; i++) {
      try {
        bits.push(fs.readlinkSync(`/proc/${cur}/cwd`));
      } catch {
        /* process gone */
      }
      try {
        bits.push(fs.readFileSync(`/proc/${cur}/cmdline`));
      } catch {
        /* process gone */
      }
      cur = parentPid(cur);
    }
    return installDirFromBlob(bits.join('\n'));
  }

  const synthetic = new Set();
  const procs = new Map();
  const keycodeCache = new Map();
  // ShiftMask 1, ControlMask 4, Mod1Mask (Alt) 8. Tracked like libuiohook's non-XTest poster.
  const MOD_MASK = { 0x10: 1, 0xa0: 1, 0xa1: 1, 0x11: 4, 0xa2: 4, 0xa3: 4, 0x12: 8, 0xa4: 8, 0xa5: 8 };
  let modState = 0;
  let lastFocusLog = -1;

  function ptrBits(p) {
    if (typeof p === 'bigint') return p;
    if (typeof p === 'number') return BigInt(p);
    try {
      return BigInt(koffi.address(p));
    } catch {
      return 0n;
    }
  }

  function keymapDown(keys, vk) {
    for (const sym of vkKeysyms(vk)) {
      const kc = num(XKeysymToKeycode(dpy, sym));
      if (kc && keys[kc >> 3] & (1 << (kc & 7))) return true;
    }
    return false;
  }

  // XSendEvent to the focused window. The game already selects KeyPress/KeyRelease; selecting them here
  // would make this process receive every key the player types in the game.
  // state is the mask from keys we already posted, snapshotted before this key updates it.
  function postToFocus(keycode, down, state) {
    const focus = [0];
    const revert = [0];
    let win = 0;
    try {
      XGetInputFocus(dpy, focus, revert);
      win = num(focus[0]);
    } catch {
      win = 0;
    }
    const root = num(XDefaultRootWindow(dpy));
    // None is 0, PointerRoot is 1. Neither is a window.
    if (!win || win === root || win === 1) {
      logLine('linux: sem foco para a tecla', { id: win });
      return false;
    }
    if (win !== lastFocusLog) {
      lastFocusLog = win;
      logLine('linux: tecla no foco', { id: win });
    }
    const maskBit = down ? 1 : 2;
    const ev = Buffer.alloc(192);
    ev.writeInt32LE(down ? 2 : 3, 0);
    ev.writeBigUInt64LE(ptrBits(dpy), 24);
    ev.writeBigUInt64LE(BigInt(win), 32);
    ev.writeBigUInt64LE(BigInt(root), 40);
    ev.writeUInt32LE(state >>> 0, 80);
    ev.writeUInt32LE(keycode >>> 0, 84);
    ev.writeInt32LE(1, 88);
    try {
      XLockDisplay(dpy);
    } catch {
      /* single-threaded display */
    }
    let sent = 0;
    try {
      sent = XSendEvent(dpy, win, false, maskBit, ev);
      XSync(dpy, true);
    } finally {
      try {
        XUnlockDisplay(dpy);
      } catch {
        /* not locked */
      }
    }
    return sent !== 0;
  }

  function keycodeFor(vk) {
    if (keycodeCache.has(vk)) return keycodeCache.get(vk);
    let found = 0;
    for (const sym of vkKeysyms(vk)) {
      const kc = num(XKeysymToKeycode(dpy, sym));
      if (kc) {
        found = kc;
        break;
      }
    }
    keycodeCache.set(vk, found);
    return found;
  }

  logLine('linux: X11 pronto', { teclado: 'xsend-foco' });

  let watchTimer = null;

  return {
    platform: 'linux',
    koffi: {
      address(h) {
        if (typeof h === 'bigint') return h;
        if (typeof h === 'number') return BigInt(h);
        if (h && typeof h.readUInt32LE === 'function') {
          try {
            return h.length >= 8 ? h.readBigUInt64LE(0) : BigInt(h.readUInt32LE(0) >>> 0);
          } catch {
            return 0n;
          }
        }
        return BigInt(num(h));
      },
    },
    GetForegroundWindow: () => {
      try {
        return card32(num(XDefaultRootWindow(dpy)), '_NET_ACTIVE_WINDOW')[0] || 0;
      } catch {
        return 0;
      }
    },
    GetWindowTextW: (hwnd, buf) => {
      try {
        return writeWide(buf, describe(num(hwnd)).title);
      } catch {
        return 0;
      }
    },
    GetClassNameW: (hwnd, buf) => {
      try {
        return writeWide(buf, describe(num(hwnd)).cls);
      } catch {
        return 0;
      }
    },
    FindWindowW: () => {
      try {
        return findGame();
      } catch {
        return 0;
      }
    },
    SetForegroundWindow: (hwnd) => {
      const id = num(hwnd);
      if (!id) return false;
      try {
        // EWMH: the window manager activates the window. Same request xdotool windowactivate sends, without blocking.
        const root = num(XDefaultRootWindow(dpy));
        const ev = Buffer.alloc(192);
        ev.writeInt32LE(33, 0);
        ev.writeBigUInt64LE(BigInt(id), 32);
        ev.writeBigUInt64LE(BigInt(atom('_NET_ACTIVE_WINDOW')), 40);
        ev.writeInt32LE(32, 48);
        ev.writeBigInt64LE(2n, 56);
        XSendEvent(dpy, root, false, 0x180000, ev);
        XRaiseWindow(dpy, id);
        XSetInputFocus(dpy, id, 2, 0);
        XFlush(dpy);
        return true;
      } catch (err) {
        logLine('linux: foco não devolvido', { msg: String(err?.message || err) });
        return false;
      }
    },
    GetWindowThreadProcessId: (hwnd, pidBuf) => {
      const pid = pidOf(num(hwnd));
      if (pidBuf) pidBuf[0] = pid;
      return pid;
    },
    OpenProcess: (_access, _inherit, pid) => {
      const dir = dirFromPid(pid);
      if (!dir) return 0;
      procs.set(pid, dir);
      return pid;
    },
    CloseHandle: (h) => {
      procs.delete(h);
      return true;
    },
    QueryFullProcessImageNameW: (h, _flags, buf, size) => {
      const dir = procs.get(num(h));
      if (!dir) return false;
      const n = writeWide(buf, dir + '/PathOfExile.exe');
      if (size) size[0] = n;
      return true;
    },
    MapVirtualKeyW: () => 0,
    keybd_event: (vk, _scan, flags) => {
      const down = (flags & 2) === 0;
      if (down) synthetic.add(vk);
      else synthetic.delete(vk);
      const kc = keycodeFor(vk);
      if (!kc) return;
      const bit = MOD_MASK[vk] || 0;
      const state = modState;
      if (bit) {
        if (down) modState |= bit;
        else modState &= ~bit;
      }
      postToFocus(kc, down, state);
    },
    GetAsyncKeyState: (vk) => {
      // Mouse buttons are not in the keyboard map. XQueryKeymap never sees them, so a drag
      // that waits on the left button (quests, HUD, price, widgets) ended after 250 ms.
      const button = mouseButtonMask(vk);
      if (button) {
        try {
          const root = [0];
          const child = [0];
          const rx = [0];
          const ry = [0];
          const wx = [0];
          const wy = [0];
          const mask = [0];
          if (!XQueryPointer(dpy, num(XDefaultRootWindow(dpy)), root, child, rx, ry, wx, wy, mask)) return 0;
          return (num(mask[0]) & button) !== 0 ? -32768 : 0;
        } catch {
          return 0;
        }
      }
      if (synthetic.has(vk)) return -32768;
      try {
        const keys = Buffer.alloc(32);
        XQueryKeymap(dpy, keys);
        if (keymapDown(keys, vk)) return -32768;
      } catch {
        return 0;
      }
      return 0;
    },
    watchActive(onChange) {
      if (watchTimer) return true;
      let last = 0;
      try {
        last = card32(num(XDefaultRootWindow(dpy)), '_NET_ACTIVE_WINDOW')[0] || 0;
      } catch {
        last = 0;
      }
      watchTimer = setInterval(() => {
        let now = 0;
        try {
          now = card32(num(XDefaultRootWindow(dpy)), '_NET_ACTIVE_WINDOW')[0] || 0;
        } catch {
          return;
        }
        if (now === last) return;
        last = now;
        setImmediate(onChange);
      }, 200);
      if (watchTimer.unref) watchTimer.unref();
      return true;
    },
  };
}

module.exports = { createApi, isGameWindow, vkKeysyms, writeWide, mouseButtonMask, findOnPath };
