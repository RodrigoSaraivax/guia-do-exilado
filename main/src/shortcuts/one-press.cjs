'use strict';
// One key press = one action (GGG rule): Windows repeats held hotkeys, so repeats are ignored until the key is let go.
// Hotkeys that fake a key-up of their letter (item copy) also wait until the keyboard repeats stop.

const KEY_POLL_MS = 25;
/** Extra wait after the Windows repeat delay before a key whose release the app fakes counts as a new press. */
const REPEAT_MARGIN_MS = 80;
const UNKNOWN_KEY_SHOW_MS = 3000;
const MODIFIER_RE = /^(ctrl|control|alt|shift|super|meta|cmd|command|cmdorctrl|commandorcontrol)$/i;

function createPressGuard(deps) {
  const now = deps.now || Date.now;
  const every = deps.setInterval || setInterval;
  const stop = deps.clearInterval || clearInterval;
  const held = new Map();

  function mainKeyOf(accel) {
    const keys = String(accel || '')
      .split('+')
      .map((t) => t.trim())
      .filter((t) => t && !MODIFIER_RE.test(t));
    return keys.length ? deps.vkOf(keys[keys.length - 1]) : 0;
  }

  function oncePerPress(accel, fn, opts = {}) {
    const vk = mainKeyOf(accel);
    return () => {
      const lock = held.get(accel);
      if (lock) {
        lock.lastEvent = now();
        return;
      }
      // A key whose state cannot be read (punctuation, other layouts) stays locked while Windows keeps repeating it.
      // blindRepeatMs: Linux cannot see the physical key (X keymap stays empty), so a repeat would look like a new press.
      const blind = !opts.fakesRelease && vk && deps.blindRepeatMs ? deps.blindRepeatMs() : 0;
      const quietMs = opts.fakesRelease || !vk ? deps.repeatDelayMs() + REPEAT_MARGIN_MS : blind;
      const entry = { lastEvent: now(), timer: null };
      entry.timer = every(() => {
        if ((vk && deps.isKeyDown(vk)) || now() - entry.lastEvent < quietMs) return;
        stop(entry.timer);
        held.delete(accel);
      }, KEY_POLL_MS);
      held.set(accel, entry);
      fn();
    };
  }

  // A key whose release cannot be read shows for UNKNOWN_KEY_SHOW_MS.
  function whileHeld(accel, onDown, onUp) {
    const vk = mainKeyOf(accel);
    return () => {
      const lock = held.get(accel);
      if (lock) {
        lock.lastEvent = now();
        return;
      }
      const started = now();
      const entry = { lastEvent: started, timer: null, onRelease: onUp };
      const release = () => {
        stop(entry.timer);
        held.delete(accel);
        onUp();
      };
      entry.timer = every(() => {
        const down = vk ? deps.isKeyDown(vk) : now() - started < UNKNOWN_KEY_SHOW_MS;
        if (!down) release();
      }, KEY_POLL_MS);
      held.set(accel, entry);
      onDown();
    };
  }

  function reset() {
    const releases = [];
    for (const entry of held.values()) {
      stop(entry.timer);
      if (entry.onRelease) releases.push(entry.onRelease);
    }
    held.clear();
    for (const fn of releases) fn();
  }

  return { oncePerPress, whileHeld, reset, mainKeyOf };
}

module.exports = { createPressGuard, KEY_POLL_MS, UNKNOWN_KEY_SHOW_MS };
