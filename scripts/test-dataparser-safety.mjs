// Image download guard of the dataParser scripts (no network: fetch is faked).
import assert from 'node:assert/strict';
import { checkHost, isImage, downloadImage } from '../dataParser/lib/safe-download.mjs';

const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const HTML = Buffer.from('<!doctype html><html>nope</html>');
const HOSTS = ['web.poecdn.com', 'poe2db.tw'];

const fakeFetch = (body, finalUrl, status = 200) => {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    return { ok: status === 200, status, url: finalUrl ?? url, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length) };
  };
  fn.calls = calls;
  return fn;
};

let n = 0;
const test = async (name, fn) => {
  await fn();
  n++;
  console.log('ok', name);
};

await test('accepts allowed hosts and subdomains', () => {
  checkHost('https://web.poecdn.com/gen/image/a.png', HOSTS);
  checkHost('https://cdn.poe2db.tw/image/a.webp', HOSTS);
});
await test('refuses a host outside the list', () => assert.throws(() => checkHost('https://evil.example/a.png', HOSTS)));
await test('refuses http', () => assert.throws(() => checkHost('http://web.poecdn.com/a.png', HOSTS)));
await test('refuses a look-alike suffix', () => assert.throws(() => checkHost('https://notpoe2db.tw/a.webp', HOSTS)));
await test('refuses "https://web.poecdn.com" + ".evil.com/x"', () => assert.throws(() => checkHost('https://web.poecdn.com' + '.evil.com/x', HOSTS)));
await test('recognizes webp and png only', () => {
  assert.equal(isImage(WEBP), true);
  assert.equal(isImage(PNG), true);
  assert.equal(isImage(HTML), false);
  assert.equal(isImage(Buffer.alloc(0)), false);
});
await test('downloads a real image', async () => {
  const buf = await downloadImage('https://cdn.poe2db.tw/a.webp', { hosts: HOSTS, fetchImpl: fakeFetch(WEBP) });
  assert.ok(buf.equals(WEBP));
});
await test('never asks a host outside the list', async () => {
  const f = fakeFetch(WEBP);
  await assert.rejects(downloadImage('https://evil.example/a.webp', { hosts: HOSTS, fetchImpl: f }));
  assert.equal(f.calls.length, 0);
});
await test('refuses a redirect to another host', async () => {
  await assert.rejects(downloadImage('https://cdn.poe2db.tw/a.webp', { hosts: HOSTS, fetchImpl: fakeFetch(WEBP, 'https://evil.example/a.webp') }), /fora dos sites/);
});
await test('refuses bytes that are not webp/png', async () => {
  await assert.rejects(downloadImage('https://cdn.poe2db.tw/a.webp', { hosts: HOSTS, fetchImpl: fakeFetch(HTML) }), /não é imagem/);
});
await test('refuses an HTTP error', async () => {
  await assert.rejects(downloadImage('https://cdn.poe2db.tw/a.webp', { hosts: HOSTS, fetchImpl: fakeFetch(WEBP, undefined, 404) }), /HTTP 404/);
});
console.log(`${n} testes ok`);
