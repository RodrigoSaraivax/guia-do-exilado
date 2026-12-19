// Usage: npm run test:obs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ObsServer } = require('../main/src/server/obs-server.cjs');

let errors = 0;
let checked = 0;
const test = async (name, fn) => {
  checked++;
  try {
    await fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${String(err.message).split('\n').join('\n  ')}`);
  }
};

const KEY = 'chave-de-teste-123';
const PORT = 47000 + Math.floor(Math.random() * 900);
const config = { obs: { enabled: true, key: KEY, port: PORT } };

function get(urlPath, { host = `127.0.0.1:${PORT}`, waitMs = 0 } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: urlPath, headers: { host } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, body }));
      if (waitMs) setTimeout(() => (req.destroy(), resolve({ status: res.statusCode, body })), waitMs);
    });
    req.on('error', (err) => (err.code === 'ECONNRESET' ? null : reject(err)));
  });
}

const events = (body) =>
  body
    .split('\n\n')
    .filter((b) => b.startsWith('event:'))
    .map((b) => ({ event: /^event: (.*)$/m.exec(b)[1], data: JSON.parse(/^data: (.*)$/m.exec(b)[1]) }));

const appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-obs-'));
fs.writeFileSync(path.join(appDir, 'index.html'), '<html><head><base href="/"></head><body></body></html>');
fs.writeFileSync(path.join(appDir, 'font.woff2'), 'x');

const server = new ObsServer(() => config, () => {});
server.rendererDir = appDir;
server.start(PORT);
await new Promise((r) => setTimeout(r, 200));

await test('página do OBS sai sem chave e só reproduz as janelas gravadas', async () => {
  const r = await get('/');
  assert.equal(r.status, 200);
  assert.match(r.body, /rrweb\.Replayer/);
  assert.match(r.body, /'drop'/, 'sem o aviso de janela fechada');
  assert.doesNotMatch(r.body, /createElement\('iframe'\)|GDE_OBS_BUS|obs-api\/layer\//, 'sobrou a remontagem de telas');
});

await test('link antigo de fonte individual (&only=) não desenha nada', async () => {
  const r = await get('/');
  assert.match(r.body, /if \(qs\.get\('only'\)\) return;[\s\S]*new EventSource/);
});

await test('dados exigem a chave', async () => {
  assert.equal((await get('/obs-api/events')).status, 401);
  assert.equal((await get('/obs-api/rrweb.js?key=errada-errada-errad')).status, 401);
});

await test('Host diferente é recusado (DNS rebinding)', async () => {
  assert.equal((await get('/', { host: 'example.com' })).status, 403);
});

await test('fluxo manda a versão e cada janela com ordem, canto e fundo', async () => {
  server.setLayer('main', { x: 10, y: 20, w: 1320, h: 822 }, 1, { round: 8, bg: '#181613' });
  server.setLayer('w7', { x: 5, y: 5, w: 338, h: 360 }, 3, { round: 0, bg: '' });
  server.setLayer('w9', { x: 0, y: 0, w: 100, h: 50 }, 2, { round: 0, bg: '' });
  server.hideLayer('w9');
  const ev = events((await get(`/obs-api/events?key=${KEY}`, { waitMs: 300 })).body);
  assert.deepEqual(ev[0], { event: 'ver', data: 13 });
  const main = ev.find((e) => e.event === 'layer' && e.data.name === 'main').data;
  assert.deepEqual(main, { name: 'main', x: 10, y: 20, w: 1320, h: 822, z: 1, round: 8, bg: '#181613' });
  const item = ev.find((e) => e.event === 'layer' && e.data.name === 'w7').data;
  assert.equal(item.bg, '', 'janela transparente veio com fundo');
  assert.ok(ev.some((e) => e.event === 'hide' && e.data.name === 'w9'), 'janela escondida não veio escondida');
  assert.equal(ev.some((e) => e.event === 'ov'), false, 'ainda manda dados de overlay para remontar telas');
});

await test('janela fechada sai do OBS e não volta para quem conecta depois', async () => {
  server.removeLayer('w7');
  const ev = events((await get(`/obs-api/events?key=${KEY}`, { waitMs: 300 })).body);
  assert.equal(ev.some((e) => e.event === 'layer' && e.data.name === 'w7'), false);
  assert.equal(server.layers.has('w7'), false);
});

await test('página troca o reprodutor a cada quadro completo (memória não cresce sem fim)', async () => {
  const r = await get('/');
  assert.match(r.body, /m\.type === 4 && rec\.ready\) swap\(/, 'quadro novo não troca o reprodutor');
  assert.match(r.body, /r\.destroy\(\)/, 'reprodutor antigo não é destruído');
  assert.match(r.body, /fullsnapshot-rebuilded/, 'troca sem esperar o quadro novo ficar pronto');
  assert.match(r.body, /style\.display === 'none'\) \{\s*kill\(rec\.shown\);/, 'janela reaberta pode mostrar a tela anterior');
});

await test('OBS travado (não lê) é desligado em vez de acumular dados', async () => {
  const sock = net.connect(PORT, '127.0.0.1');
  await new Promise((r) => sock.once('connect', r));
  sock.write(`GET /obs-api/events?key=${KEY} HTTP/1.1\r\nHost: 127.0.0.1:${PORT}\r\n\r\n`);
  sock.pause();
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(server.clients.size, 1);
  const chunk = 'x'.repeat(1024 * 1024);
  for (let i = 0; i < 80 && server.clients.size; i++) server.publishApp('main', '', { type: 3, data: chunk });
  assert.equal(server.clients.size, 0, 'cliente parado continua recebendo');
  sock.destroy();
});

await test('endereços antigos não existem mais', async () => {
  for (const p of ['/obs-api/shim.js', '/obs-api/config', '/obs-api/layer/main.png']) assert.equal((await get(`${p}?key=${KEY}`)).status, 404, p);
});

await test('arquivos do app saem como estão, só de dentro da pasta do app', async () => {
  const page = await get('/app/index.html');
  assert.equal(page.status, 200);
  assert.doesNotMatch(page.body, /<script/, 'o app ainda recebe o shim');
  assert.equal((await get('/app/font.woff2')).status, 200);
  const head = await new Promise((resolve) => http.get({ host: '127.0.0.1', port: PORT, path: '/app/font.woff2', headers: { host: `127.0.0.1:${PORT}` } }, (res) => (res.resume(), resolve(res.headers))));
  assert.match(String(head['cache-control']), /max-age=\d+/, 'ícones e fontes sem cache no OBS');
  assert.equal((await get('/app/%2e%2e%2fsegredo.txt')).status, 404);
});

server.stop();
fs.rmSync(appDir, { recursive: true, force: true });
console.log(errors ? `\n${errors} de ${checked} testes falharam.` : `OBS: ${checked} testes ok.`);
process.exit(errors ? 1 : 0);
