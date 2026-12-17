// Usage: npm run test:copy
// Item copy keys against a fake Windows keyboard: what the game receives for each player press.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// The fake user32 below is the Windows keyboard. On Linux the real module would open X11.
process.env.GDE_FORCE_WIN32 = '1';
const kb = { down: new Set(), sent: [] };
const fakeKoffi = {
  load: () => ({
    func(sig) {
      const name = /\s(\w+)\(/.exec(sig)[1];
      if (name === 'GetAsyncKeyState') return (vk) => (kb.down.has(vk) ? -32768 : 0);
      if (name === 'keybd_event')
        return (vk, _scan, flags) => {
          const up = (flags & 2) !== 0;
          kb.sent.push(`${up ? '-' : '+'}${vk}`);
          if (up) kb.down.delete(vk);
          else kb.down.add(vk);
        };
      return () => 0;
    },
  }),
  struct: () => ({}),
  address: () => 0n,
};
const koffiPath = require.resolve('koffi');
require.cache[koffiPath] = { id: koffiPath, filename: koffiPath, loaded: true, exports: fakeKoffi };
const win32 = require('../main/src/app/win32.cjs');

const CTRL = 0x11;
const ALT = 0x12;
// Unassigned key tapped before Alt goes up, so the game window does not open its menu.
const MASK = 0xe8;
const SHIFT = 0x10;
const C = 0x43;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const copies = () => kb.sent.filter((e) => e === `+${C}`).length;

let passed = 0;
async function test(name, fn) {
  await sleep(300); // lets the previous copy's busy flag clear
  kb.down.clear();
  kb.sent.length = 0;
  await fn();
  passed++;
  console.log('ok -', name);
}

await test('compare: no copy while the letter is held, one clean Ctrl+C after release', async () => {
  for (const k of [CTRL, SHIFT, C]) kb.down.add(k);
  let sent = 0;
  win32.copyItemAfterRelease('Ctrl+Shift+C', () => sent++, () => true);
  await sleep(60);
  assert.equal(copies(), 0);
  kb.down.delete(C);
  await sleep(60);
  assert.equal(copies(), 0, 'no copy in the same instant as the Shift release');
  assert.ok(kb.sent.includes(`-${SHIFT}`), 'Shift lifted at the release');
  await sleep(100);
  assert.equal(copies(), 1);
  assert.equal(sent, 1);
  assert.ok(kb.sent.indexOf(`-${SHIFT}`) < kb.sent.indexOf(`+${C}`), 'Shift lifted before the copy');
  await sleep(200);
  assert.ok(!kb.down.has(ALT), 'Alt not left down');
});

await test('compare: game lost focus before the release, nothing is sent', async () => {
  for (const k of [CTRL, SHIFT, C]) kb.down.add(k);
  let focused = true;
  let sent = 0;
  win32.copyItemAfterRelease('Ctrl+Shift+C', () => sent++, () => focused);
  await sleep(30);
  focused = false;
  kb.down.delete(C);
  await sleep(60);
  assert.equal(kb.sent.length, 0);
  assert.equal(sent, 0);
});

await test('compare: cancelled wait sends nothing on release', async () => {
  kb.down.add(C);
  win32.copyItemAfterRelease('Ctrl+Shift+C', () => {}, () => true);
  await sleep(30);
  win32.cancelCopyAfterRelease();
  kb.down.delete(C);
  await sleep(60);
  assert.equal(copies(), 0);
});

await test("price expiring does not cancel compare's wait", async () => {
  kb.down.add(C);
  const id = win32.copyItemAfterRelease('Ctrl+Shift+C', () => {}, () => true);
  win32.cancelCopyAfterRelease(id + 1);
  win32.cancelCopyAfterRelease(-1);
  kb.down.delete(C);
  await sleep(60);
  assert.equal(copies(), 1);
});

await test('compare: game lost focus during the wait after the Shift release, nothing is sent', async () => {
  for (const k of [CTRL, SHIFT, C]) kb.down.add(k);
  let focused = true;
  win32.copyItemAfterRelease('Ctrl+Shift+C', () => {}, () => focused);
  kb.down.delete(C);
  await sleep(40);
  focused = false;
  await sleep(120);
  assert.equal(copies(), 0);
});

await test('chat macro with Alt+F5: Alt lifted (masked), Enter Ctrl+V Enter sent after the wait', async () => {
  kb.down.add(ALT);
  const done = win32.sendChatPaste('Alt+F5');
  assert.deepEqual(kb.sent, [`+${MASK}`, `-${MASK}`, `-${ALT}`]);
  assert.equal(await done, true);
  assert.deepEqual(kb.sent.slice(3), ['+13', '-13', `+${CTRL}`, '+86', '-86', `-${CTRL}`, '+13', '-13']);
});

await test('chat macro: game lost focus during the wait, nothing typed', async () => {
  kb.down.add(ALT);
  assert.equal(await win32.sendChatPaste('Alt+F5', () => false), false);
  assert.ok(!kb.sent.includes('+13'));
});

await test('chat macro with F5: no wait, typed at once', async () => {
  win32.sendChatPaste('F5');
  assert.deepEqual(kb.sent, ['+13', '-13', `+${CTRL}`, '+86', '-86', `-${CTRL}`, '+13', '-13']);
});

await test('compare right after another copy: still copies once the first one finishes', async () => {
  win32.sendItemCopy();
  let sent = 0;
  win32.copyItemAfterRelease('Ctrl+Shift+C', () => sent++, () => true);
  await sleep(450);
  assert.equal(copies(), 2);
  assert.equal(sent, 1);
});

await test('locked price Ctrl+Alt+D: letter and Alt lifted (Alt masked), player Ctrl kept, C tapped after the wait', async () => {
  for (const k of [CTRL, ALT, 0x44]) kb.down.add(k);
  let rep = null;
  win32.copyItemForPrice('Ctrl+Alt+D', false, (r) => (rep = r));
  assert.deepEqual(kb.sent, ['-68', `+${MASK}`, `-${MASK}`, `-${ALT}`]);
  assert.equal(copies(), 0, 'no copy in the same instant as the Alt release');
  await sleep(150);
  assert.deepEqual(kb.sent, ['-68', `+${MASK}`, `-${MASK}`, `-${ALT}`, `+${C}`, `-${C}`]);
  assert.ok(kb.down.has(CTRL), 'player Ctrl untouched');
  assert.ok(!kb.sent.includes(`+${ALT}`), 'Alt never pressed');
  assert.deepEqual(rep, { atPress: [], held: ['ctrl'], pressedCtrl: false });
});

await test('locked price Alt+D: Ctrl pressed by the app after the wait and let go after', async () => {
  for (const k of [ALT, 0x44]) kb.down.add(k);
  win32.copyItemForPrice('Alt+D', false);
  await sleep(150);
  assert.deepEqual(kb.sent, ['-68', `+${MASK}`, `-${MASK}`, `-${ALT}`, `+${CTRL}`, `+${C}`, `-${C}`, `-${CTRL}`]);
});

await test('locked price: game lost focus during the wait, nothing is sent', async () => {
  for (const k of [CTRL, ALT, 0x44]) kb.down.add(k);
  let rep = null;
  win32.copyItemForPrice('Ctrl+Alt+D', false, (r) => (rep = r), () => false);
  await sleep(150);
  assert.equal(copies(), 0);
  assert.equal(rep.cancelled, true);
});

await test('locked price: a key call that throws during the wait is reported, not thrown', async () => {
  for (const k of [CTRL, ALT, 0x44]) kb.down.add(k);
  let rep = null;
  win32.copyItemForPrice('Ctrl+Alt+D', false, (r) => (rep = r), () => {
    throw new Error('boom');
  });
  await sleep(150);
  assert.equal(rep.cancelled, true);
  assert.equal(rep.error, 'boom');
});

await test('hold price Ctrl+D with Ctrl held (keep the held keys): only the letter lifted and C tapped', async () => {
  kb.down.add(CTRL);
  let rep = null;
  win32.copyItemForPrice('Ctrl+D', true, (r) => (rep = r));
  assert.deepEqual(kb.sent, ['-68', `+${C}`, `-${C}`]);
  await sleep(30);
  assert.ok(kb.down.has(CTRL), 'player Ctrl untouched');
  assert.deepEqual(rep, { atPress: [], held: ['ctrl'], pressedCtrl: false });
});

await test('hold price Ctrl+D with Ctrl already let go: Ctrl pressed for the copy and let go 10 ms later', async () => {
  win32.copyItemForPrice('Ctrl+D', true);
  assert.deepEqual(kb.sent, ['-68', `+${CTRL}`, `+${C}`, `-${C}`]);
  await sleep(30);
  assert.ok(!kb.down.has(CTRL));
  assert.equal(copies(), 1);
});

await test('omnikey: one Ctrl+C, no Alt, Ctrl let go after', async () => {
  assert.equal(win32.sendItemCopy(), true);
  assert.equal(win32.sendItemCopy(), false, 'a repeat while busy is ignored');
  assert.deepEqual(kb.sent, [`+${CTRL}`, `+${C}`, `-${C}`]);
  await sleep(30);
  assert.ok(!kb.down.has(CTRL));
  assert.ok(!kb.sent.includes(`+${ALT}`));
});

console.log(`\n${passed} testes ok`);
