// Usage: npm run test:linux-x11
// Linux X11 helpers: mouse buttons, ozone relaunch, PATH lookup, overlay focus, AppImage toolset.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { mouseButtonMask, findOnPath } = require('../main/src/app/linux-x11.cjs');
const { ozoneRelaunchPlan } = require('../main/src/app/linux-ozone.cjs');
const { overlayFocusable } = require('../main/src/windowing/overlay-show.cjs');

let checked = 0;
let errors = 0;
const test = (name, fn) => {
  checked++;
  try {
    fn();
  } catch (err) {
    errors++;
    console.error(`FALHOU: ${name}\n  ${err.message}`);
  }
};

test('X11 mouse masks: left 256, middle 512, right 1024', () => {
  // Windows VK_LBUTTON 0x01, VK_RBUTTON 0x02, VK_MBUTTON 0x04.
  // XQueryPointer: Button1Mask 1<<8, Button2Mask 1<<9 (middle), Button3Mask 1<<10 (right).
  assert.equal(mouseButtonMask(0x01), 256);
  assert.equal(mouseButtonMask(0x02), 1024);
  assert.equal(mouseButtonMask(0x04), 512);
  assert.equal(mouseButtonMask(0x11), 0);
});

test('postToFocus does not select keyboard events on the game window', () => {
  const src = fs.readFileSync(new URL('../main/src/app/linux-x11.cjs', import.meta.url), 'utf8');
  const post = src.slice(src.indexOf('function postToFocus'), src.indexOf('function keycodeFor'));
  assert.ok(post.includes('XSendEvent'), 'still sends the key with XSendEvent');
  assert.equal(post.includes('XSelectInput'), false);
});

test('xdotool is found on PATH without a blocking spawn', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-path-'));
  const bin = path.join(dir, 'xdotool');
  fs.writeFileSync(bin, '');
  fs.chmodSync(bin, 0o755);
  try {
    assert.equal(findOnPath('xdotool', { PATH: dir }), bin);
    assert.equal(findOnPath('xdotool', { PATH: '/no/such/dir' }), '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const src = fs.readFileSync(new URL('../main/src/app/linux-x11.cjs', import.meta.url), 'utf8');
  assert.equal(src.includes('spawnSync'), false);
});

test('Wayland without the X11 flag relaunches once', () => {
  const plan = ozoneRelaunchPlan({
    platform: 'linux',
    argv: ['electron', '.'],
    env: { WAYLAND_DISPLAY: 'wayland-0', DISPLAY: ':0' },
    ozoneSwitch: '',
  });
  assert.equal(plan.relaunch, true);
  assert.deepEqual(plan.args.slice(-1), ['--ozone-platform=x11']);
});

test('already on --ozone-platform=x11: no relaunch', () => {
  const plan = ozoneRelaunchPlan({
    platform: 'linux',
    argv: ['electron', '.', '--ozone-platform=x11'],
    env: { WAYLAND_DISPLAY: 'wayland-0', DISPLAY: ':0' },
    ozoneSwitch: 'x11',
  });
  assert.equal(plan.relaunch, false);
});

test('explicit --ozone-platform=wayland is left alone', () => {
  const plan = ozoneRelaunchPlan({
    platform: 'linux',
    argv: ['app', '--ozone-platform=wayland'],
    env: { XDG_SESSION_TYPE: 'wayland', DISPLAY: ':0' },
    ozoneSwitch: 'wayland',
  });
  assert.equal(plan.relaunch, false);
});

test('relaunch marker stops a loop if the flag did not stick', () => {
  const plan = ozoneRelaunchPlan({
    platform: 'linux',
    argv: ['app'],
    env: { WAYLAND_DISPLAY: 'wayland-0', DISPLAY: ':0', GDE_OZONE_RELAUNCHED: '1' },
    ozoneSwitch: '',
  });
  assert.equal(plan.relaunch, false);
});

test('native X11 session does not relaunch', () => {
  const plan = ozoneRelaunchPlan({
    platform: 'linux',
    argv: ['app'],
    env: { XDG_SESSION_TYPE: 'x11', DISPLAY: ':0' },
    ozoneSwitch: '',
  });
  assert.equal(plan.relaunch, false);
});

test('Windows overlays stay unfocusable; Linux clickable overlays are focusable', () => {
  assert.equal(overlayFocusable('win32'), false);
  assert.equal(overlayFocusable('linux'), true);
});

test('electron-builder uses the static AppImage runtime', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.build.toolsets.appimage, '1.0.3');
});

console.log(errors ? `\n${errors} de ${checked} testes falharam.` : `linux x11: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
