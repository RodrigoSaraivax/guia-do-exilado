// Usage: npm run test:clip-restore
// Clipboard given back after a price check, against a fake Electron clipboard and a fake Windows sequence number.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// Fake user32 sequence number. On Linux the module would open X11 instead.
process.env.GDE_FORCE_WIN32 = '1';

const board = { seq: 1, text: '', html: '', rtf: '', image: null, writes: 0, files: false };
const set = (data) => {
  board.text = data.text || '';
  board.html = data.html || '';
  board.rtf = data.rtf || '';
  board.image = data.image || null;
  board.seq++;
};
const fakeClipboard = {
  readText: () => board.text,
  availableFormats: () => (board.text ? ['text/plain'] : []),
  readHTML: () => board.html,
  readRTF: () => board.rtf,
  readImage: () => board.image || { isEmpty: () => true },
  writeText: (t) => set({ text: t }),
  write: (d) => {
    board.writes++;
    set(d);
  },
  clear: () => {
    board.writes++;
    set({});
  },
};
const electronPath = require.resolve('electron');
require.cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: { clipboard: fakeClipboard, app: { getPath: () => { throw new Error('no app'); } } } };
const fakeKoffi = {
  load: () => ({ func: (sig) => (/GetClipboardSequenceNumber/.test(sig) ? () => board.seq : /IsClipboardFormatAvailable/.test(sig) ? (f) => f === 15 && board.files : () => 0) }),
  struct: () => ({}),
  address: () => 0n,
};
const koffiPath = require.resolve('koffi');
require.cache[koffiPath] = { id: koffiPath, filename: koffiPath, loaded: true, exports: fakeKoffi };

const shared = require('../main/src/app/shared.cjs');
const clip = require('../main/src/shortcuts/clip-restore.cjs');

const ITEM_A = 'Item Class: Rings\nRarity: Rare\nGale Loop\nRuby Ring\n';
const ITEM_B = 'Item Class: Amulets\nRarity: Rare\nDoom Charm\nJade Amulet\n';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const gameCopies = (text) => set({ text });

let passed = 0;
async function test(name, fn) {
  clip.resetClipRestore();
  Object.assign(board, { text: '', html: '', rtf: '', image: null, writes: 0, files: false });
  shared.config = { price: { restoreClipboard: true } };
  await fn();
  passed++;
  console.log('ok -', name);
}

await test('off by default: nothing saved, nothing written', async () => {
  shared.config = { price: {} };
  set({ text: 'my note' });
  clip.beforeCopy();
  gameCopies(ITEM_A);
  assert.equal(clip.afterItem(board.seq, ITEM_A), null);
  assert.equal(board.text, ITEM_A);
  assert.equal(board.writes, 0);
});

await test('item read: old text and its formats come back at once', async () => {
  set({ text: 'my note', html: '<b>my note</b>' });
  clip.beforeCopy();
  gameCopies(ITEM_A);
  const w = clip.afterItem(board.seq, ITEM_A);
  assert.equal(board.text, 'my note');
  assert.equal(board.html, '<b>my note</b>');
  assert.equal(w.seq, board.seq, 'the watcher is told the new sequence, so it never reads it as a copy');
});

await test('clipboard that held an item text counts as empty', async () => {
  set({ text: ITEM_B });
  clip.beforeCopy();
  gameCopies(ITEM_A);
  clip.afterItem(board.seq, ITEM_A);
  assert.equal(board.text, '');
});

await test('a copy made between the item and the restore is kept', async () => {
  set({ text: 'my note' });
  clip.beforeCopy();
  gameCopies(ITEM_A);
  const itemSeq = board.seq;
  set({ text: 'player copy' });
  assert.equal(clip.afterItem(itemSeq, ITEM_A), null);
  assert.equal(board.text, 'player copy');
});

await test('timeout with no copy: clipboard untouched', async () => {
  set({ text: 'my note' });
  clip.beforeCopy();
  assert.equal(clip.afterNoItem(), null);
  assert.equal(board.text, 'my note');
  assert.equal(board.writes, 0);
});

await test('timeout after the game copied anyway: restored', async () => {
  set({ text: 'my note' });
  clip.beforeCopy();
  gameCopies(ITEM_A);
  clip.afterNoItem();
  assert.equal(board.text, 'my note');
});

await test('timeout after another program copied text: kept', async () => {
  set({ text: 'my note' });
  clip.beforeCopy();
  set({ text: 'other app' });
  clip.afterNoItem();
  assert.equal(board.text, 'other app');
});

await test('two quick presses: the first save is kept and the late copy is put back too', async () => {
  set({ text: 'my note' });
  clip.beforeCopy();
  clip.beforeCopy();
  gameCopies(ITEM_A);
  clip.afterItem(board.seq, ITEM_A);
  assert.equal(board.text, 'my note');
  assert.ok(clip.lateCopyExpected());
  gameCopies(ITEM_A);
  assert.ok(clip.takeLateCopy(ITEM_A));
  assert.equal(board.text, 'my note');
  assert.ok(!clip.lateCopyExpected());
});

await test('second check after the first finished saves the restored text, not the item', async () => {
  set({ text: 'my note' });
  clip.beforeCopy();
  gameCopies(ITEM_A);
  clip.afterItem(board.seq, ITEM_A);
  clip.beforeCopy();
  gameCopies(ITEM_B);
  clip.afterItem(board.seq, ITEM_B);
  assert.equal(board.text, 'my note');
});

await test('press during the late window while the late item sits there keeps the first save', async () => {
  set({ text: 'my note' });
  clip.beforeCopy();
  clip.beforeCopy();
  gameCopies(ITEM_A);
  clip.afterItem(board.seq, ITEM_A);
  gameCopies(ITEM_A);
  clip.beforeCopy();
  gameCopies(ITEM_B);
  clip.afterItem(board.seq, ITEM_B);
  assert.equal(board.text, 'my note');
});

await test('late window ends: a later item copy by the player is left alone', async () => {
  set({ text: 'my note' });
  clip.beforeCopy();
  clip.beforeCopy();
  gameCopies(ITEM_A);
  clip.afterItem(board.seq, ITEM_A);
  await sleep(clip.LATE_COPY_MS + 50);
  gameCopies(ITEM_B);
  assert.equal(clip.takeLateCopy(ITEM_B), null);
  assert.equal(board.text, ITEM_B);
});

await test('empty clipboard before: item text is cleared after the check', async () => {
  clip.beforeCopy();
  gameCopies(ITEM_A);
  clip.afterItem(board.seq, ITEM_A);
  assert.equal(board.text, '');
});

await test('files copied in Explorer: nothing restored, nothing wiped', async () => {
  board.files = true;
  clip.beforeCopy();
  board.files = false;
  gameCopies(ITEM_A);
  assert.equal(clip.afterItem(board.seq, ITEM_A), null);
  assert.equal(board.text, ITEM_A);
  assert.equal(board.writes, 0);
});

console.log(`\n${passed} tests passed`);
