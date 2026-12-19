// Usage: node --no-warnings scripts/test-updater.mjs
// Update check (main/src/app/updater.cjs): version comparison through check(), with GitHub faked. Nothing is downloaded.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collector, requireMain } from './fixtures/test-harness.mjs';

const { ok, same, throwsNot, done } = collector('atualização');

const opened = [];
const electron = {
  app: { getVersion: () => '0.8.3', isPackaged: false, getPath: () => os.tmpdir(), quit: () => undefined },
  shell: { openExternal: async (url) => opened.push(url) },
};
const { Updater } = requireMain('app/updater.cjs', { electron, real: ['app/lang.cjs'] });

let reply = null;
let fetched = [];
globalThis.fetch = async (url, opts) => {
  fetched.push(String(url));
  if (reply instanceof Error) throw reply;
  return { status: reply.status ?? 200, ok: (reply.status ?? 200) < 400, json: async () => reply.body };
};

async function check(current, tag, extra = {}) {
  process.env.GDE_FAKE_VERSION = current;
  reply = { body: { tag_name: tag, html_url: 'https://github.com/x/releases/tag/' + tag, body: 'notas', assets: [], ...extra } };
  const events = [];
  const up = new Updater((s) => events.push(s));
  const st = await up.check();
  return { st, events, up };
}
const newer = async (current, tag) => (await check(current, tag)).st.state === 'available';

// Plain versions.
for (const [current, tag, want] of [
  ['0.8.3', '0.8.10', true],
  ['0.8.10', '0.8.3', false],
  ['0.8.3', '0.8.3', false],
  ['0.8.3', '0.8.4', true],
  ['0.8.3', '0.9.0', true],
  ['0.8.3', '1.0.0', true],
  ['0.9.0', '0.8.99', false],
  ['1.0.0', '0.99.99', false],
  ['0.8.9', '0.8.10', true],
  ['0.10.0', '0.9.9', false],
  ['0.8.3', 'v0.8.4', true],
  ['0.8.3', 'V0.8.4', true],
  ['v0.8.4', '0.8.4', false],
  ['0.8.3', 'v0.8.3', false],
  ['0.8.3', '0.9', true],
  ['0.9.0', '0.9', false],
  ['1.0.0', '1', false],
  ['0.8.3', '01.00.00', true],
  ['0.8.3', '0.8.3.1', false],
]) {
  same(await newer(current, tag), want, `versão: atual ${current}, GitHub ${tag}`);
}

// Pre-releases (semver: 1.0.0-beta < 1.0.0).
for (const [current, tag, want] of [
  ['0.8.3', '0.9.0-beta.1', true],
  ['0.8.3', '0.8.3-beta', false],
  ['0.9.0', '0.9.0-rc.1', false],
  ['0.9.0-beta.1', '0.9.0-beta.1', false],
  // Regression: the pre-release tag used to be dropped, so a beta build was never offered its final release.
  ['0.9.0-beta.1', '0.9.0', true],
  ['0.9.0-rc.2', 'v0.9.0', true],
]) {
  same(await newer(current, tag), want, `pré-lançamento: atual ${current}, GitHub ${tag}`);
}

// Garbage tags are never offered as an update.
for (const tag of ['', null, undefined, 'latest', 'nightly', 'abc.def.ghi', 'v', '...', '-1.-2.-3', ' ', '0.0.0', 'release-2026', 'build-99', 'v0.8.3-hotfix-for-12', { major: 1 }]) {
  // Regression: "release-2026" / "build-99" used to become 0.2026.0 / 0.99.0 and were offered as newer.
  same(await newer('0.8.3', tag), false, `tag estranha ${JSON.stringify(tag)} não é atualização`);
}
{
  // A two-part current version (only possible with GDE_FAKE_VERSION) still compares by numbers.
  // Regression: a missing third part used to compare as undefined, so 0.9 never saw 0.9.1.
  same(await newer('0.9', '0.9.1'), true, 'versão atual com duas partes vê 0.9.1');
}

// What the status carries.
{
  const { st, events } = await check('0.8.3', 'v0.8.10', { body: 'x'.repeat(10000) });
  same([st.state, st.latest, st.current, st.kind], ['available', '0.8.10', '0.8.3', 'dev'], 'status: disponível sem o "v"');
  same(st.notes.length, 4000, 'status: notas cortadas em 4000');
  same(events[0].state, 'checking', 'status: avisa que está conferindo');
  ok(typeof st.checkedAt === 'number', 'status: hora da conferência');
  same(fetched.at(-1), 'https://api.github.com/repos/zahduk/guia-do-exilado/releases/latest', 'status: consulta só o repositório do app');
}
{
  const { st } = await check('0.8.3', '0.8.4', { body: null });
  same(st.notes, '', 'status: release sem notas');
}
{
  process.env.GDE_FAKE_VERSION = '0.8.3';
  const up = new Updater(() => undefined);
  reply = { status: 404, body: {} };
  same((await up.check()).state, 'none', 'GitHub sem release (404) = nada novo');
  reply = { status: 500, body: {} };
  const st = await up.check();
  same(st.state, 'error', 'GitHub com erro 500 = erro');
  ok(/500/.test(st.error), 'erro mostra o código');
  reply = new Error('offline');
  same((await up.check()).state, 'error', 'sem internet = erro, sem quebrar');
  reply = { status: 200, body: null };
  const nul = await throwsNot(() => up.check(), 'resposta vazia');
  same(nul?.state, 'error', 'resposta vazia do GitHub = erro');
  reply = { status: 200, body: { tag_name: '0.8.4' } };
  same((await up.check()).state, 'available', 'depois de um erro, confere de novo normalmente');
}
{
  process.env.GDE_FAKE_VERSION = '0.8.3';
  const up = new Updater(() => undefined);
  up.busy = true;
  fetched = [];
  await up.check();
  same(fetched.length, 0, 'baixando: não confere de novo');
}

// Asset choice and download guard (no network: these fail before fetching).
{
  process.env.GDE_FAKE_VERSION = '0.8.3';
  const up = new Updater(() => undefined);
  up.release = { assets: [{ name: 'Guia-0.8.4-portatil.exe' }, { name: 'Guia-0.8.4-instalador.exe' }, { name: 'notes.txt' }] };
  up.kind = 'installed';
  same(up.pickAsset()?.name, 'Guia-0.8.4-instalador.exe', 'instalado pega o instalador');
  up.kind = 'portable';
  same(up.pickAsset()?.name, 'Guia-0.8.4-portatil.exe', 'portátil pega o portátil');
  up.release = { assets: null };
  same(up.pickAsset(), undefined, 'release sem arquivos');
  up.release = null;
  same(up.pickAsset(), undefined, 'sem release');

  const dest = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gde-up-')), 'x.exe');
  fetched = [];
  for (const url of ['https://evil.example/x.exe', 'https://github.com.evil.example/x.exe', 'http://evil.example/github.com/x.exe', 'file:///C:/Windows/notepad.exe']) {
    let refused = false;
    try {
      await up.download({ browser_download_url: url, name: 'x.exe', size: 1 }, dest);
    } catch {
      refused = true;
    }
    ok(refused, `download de fora do GitHub recusado: ${url}`);
  }
  same(fetched.length, 0, 'nenhum download de fora foi pedido');
  ok(!fs.existsSync(dest) && !fs.existsSync(dest + '.part'), 'nada gravado no disco');
  fs.rmSync(path.dirname(dest), { recursive: true, force: true });

  const devUp = new Updater(() => undefined);
  fetched = [];
  await devUp.install();
  same([devUp.status.state, fetched.length], ['error', 0], 'modo dev: instalar só avisa');

  // A cached release that is not newer never gets downloaded (install is reachable without a fresh "available").
  for (const tag of ['0.8.3', '0.8.0', 'nightly']) {
    const old = new Updater(() => undefined);
    old.kind = 'portable';
    old.portableFile = path.join(os.tmpdir(), 'gde-fake-portable.exe');
    old.release = { tag_name: tag, assets: [{ name: 'Guia-portatil.exe', browser_download_url: 'https://github.com/x/Guia-portatil.exe', size: 1, digest: 'sha256:00' }] };
    fetched = [];
    await old.install();
    same(fetched.length, 0, `release ${tag} não é mais nova: não baixa`);
    ok(old.status.state !== 'downloading' && old.status.state !== 'installing', `release ${tag}: não instala`);
  }
}
{
  const up = new Updater(() => undefined);
  up.kind = 'linux';
  up.status = { state: 'available', url: 'https://github.com/zahduk/guia-do-exilado/releases/tag/v0.9.0', current: '0.8.3' };
  fetched = [];
  await up.install();
  same(opened.at(-1), up.status.url, 'linux abre a página da release');
  same(fetched.length, 0, 'linux não baixa o EXE');
  same(up.status.state, 'available', 'linux continua na página, sem instalador');
}

done();
