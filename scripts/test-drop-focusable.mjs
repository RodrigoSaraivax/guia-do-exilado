// Usage: npm run test:focus
// Simulates Chromium's Deactivate(): an overlay made unfocusable while visible hands the foreground to the next window.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const win32Path = require.resolve('../main/src/app/win32.cjs');
const logPath = require.resolve('../main/src/app/debug-log.cjs');
const logged = [];
require.cache[logPath] = { id: logPath, filename: logPath, loaded: true, exports: { dlog: (msg) => logged.push(msg) } };

const os = { fg: 'game', restored: [] };
require.cache[win32Path] = {
  id: win32Path,
  filename: win32Path,
  loaded: true,
  exports: {
    foregroundHandle: () => os.fg,
    sameWindow: (a, b) => a === b,
    restoreForeground: (h) => {
      os.restored.push(h);
      os.fg = h;
      return true;
    },
    focusGameWindow: () => {
      os.restored.push('game');
      os.fg = 'game';
      return true;
    },
  },
};
const { dropFocusable } = require('../main/src/windowing/overlay-show.cjs');

function fakeWin({ visible = true, focused = false, focusable = true } = {}) {
  const w = { visible, focused, focusable, destroyed: false };
  return Object.assign(w, {
    isDestroyed: () => w.destroyed,
    isVisible: () => w.visible,
    isFocused: () => w.focused,
    isFocusable: () => w.focusable,
    setFocusable(v) {
      w.focusable = v;
      // Electron: Focus(false) only on a visible window, then the next visible window takes the foreground.
      if (!v && w.visible) os.fg = 'taskbar';
    },
  });
}

let passed = 0;
function test(name, fn) {
  os.fg = 'game';
  os.restored = [];
  fn();
  passed++;
  console.log('ok -', name);
}

if (process.platform === 'linux') {
  test('linux: overlay stays focusable so clicks still arrive', () => {
    const w = fakeWin();
    dropFocusable(w);
    assert.equal(w.focusable, true);
    assert.equal(os.fg, 'game');
  });

  test('linux: focused overlay gives the keyboard back to the game', () => {
    const w = fakeWin({ focused: true });
    os.fg = 'overlay';
    dropFocusable(w);
    assert.equal(w.focusable, true);
    assert.deepEqual(os.restored, ['game']);
  });
} else {
  test('visible overlay: the game keeps the foreground', () => {
    const w = fakeWin();
    dropFocusable(w);
    assert.equal(w.focusable, false);
    assert.equal(os.fg, 'game');
    assert.deepEqual(os.restored, ['game']);
    assert.ok(logged.includes('foco: protegido ao soltar janela'));
  });

  test('hidden overlay: nothing moves and nothing is restored', () => {
    const w = fakeWin({ visible: false });
    dropFocusable(w);
    assert.equal(w.focusable, false);
    assert.equal(os.fg, 'game');
    assert.deepEqual(os.restored, []);
  });

  test('already unfocusable: untouched', () => {
    const w = fakeWin({ focusable: false });
    dropFocusable(w);
    assert.equal(os.fg, 'game');
    assert.deepEqual(os.restored, []);
  });

  test('focused overlay: the caller hands focus back, the overlay is not restored', () => {
    const w = fakeWin({ focused: true });
    os.fg = 'overlay';
    dropFocusable(w);
    assert.deepEqual(os.restored, []);
  });

  test('another program the player picked keeps the foreground', () => {
    const w = fakeWin();
    os.fg = 'browser';
    dropFocusable(w);
    assert.equal(os.fg, 'browser');
  });
}

test('destroyed or missing window: no error', () => {
  dropFocusable(null);
  const w = fakeWin();
  w.destroyed = true;
  dropFocusable(w);
  assert.equal(w.focusable, true);
});

console.log(`\n${passed} testes ok`);
