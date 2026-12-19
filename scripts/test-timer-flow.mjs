// Usage: node --no-warnings scripts/test-timer-flow.mjs
// Campaign timer (TimerService) driven by log events and a fake clock: pauses, act splits, end of campaign,
// new character, saved state round trip and CSV. The restart rules alone are in test-timer-reset.mjs.
import assert from 'node:assert/strict';
import { createApp, clock, bridgeCalls, defaultConfig, formatSeconds, TIMER_ACTS } from './leveling-harness.mjs';

let checked = 0;
let errors = 0;
const test = async (name, fn) => {
  checked++;
  try {
    await fn();
  } catch (err) {
    errors++;
    console.error(`FALHOU: ${name}\n  ${err.message}`);
  }
};

const EMPTY = { guide: { stepId: null }, timer: { run: null, currentAct: 1, manualPause: false }, history: [] };
const ENV = { focusDetection: true, poeFocused: true, appFocused: false, idleSec: 0, gameMissing: false };

function boot({ saved = EMPTY, config, guide } = {}) {
  clock.now += 24 * 3_600_000;
  bridgeCalls.stateSets.length = 0;
  bridgeCalls.exports.length = 0;
  bridgeCalls.exportFails = false;
  const app = createApp({ saved, config, guide });
  app.log.env.set({ ...ENV });
  const t = app.timer();
  app.withFakeIntervals(() => t.init());
  const tickCb = app.intervals.find((i) => i.ms === 1000).cb;
  // One timer tick per elapsed `step` seconds.
  const play = (seconds, step = 1) => {
    for (let s = 0; s < seconds; s += step) {
      clock.now += step * 1000;
      tickCb();
    }
  };
  const go = (...ids) => ids.forEach((id) => app.area(id));
  const env = (over) => app.log.env.set({ ...ENV, ...over });
  return { app, t, play, go, env };
}

// A run of Zed already started in the Riverbank.
function running(opts) {
  const s = boot(opts);
  s.app.level('Zed', 1);
  s.go('g1_1');
  return s;
}

const near = (a, b) => Math.abs(a - b) < 1e-6;

// ---------- starting ----------

await test('no run: idle; entering the Riverbank starts one for the current character', () => {
  const { app, t, go } = boot();
  assert.equal(t.status(), 'idle');
  app.level('Zed', 1);
  go('g1_1');
  assert.equal(t.status(), 'running');
  assert.equal(t.run().character, 'Zed');
  assert.equal(t.run().acts.length, TIMER_ACTS);
  assert.equal(t.currentAct(), 1);
});

await test('the history read (initial area) never starts the timer', () => {
  const { app, t } = boot();
  app.area('g1_1', true);
  assert.equal(t.run(), null);
});

await test('auto start off, or timer off: the Riverbank does not start a run', () => {
  for (const timer of [{ autoStart: false }, { enabled: false }]) {
    const { t, go } = boot({ config: defaultConfig({ timer }) });
    go('g1_1');
    assert.equal(t.run(), null, JSON.stringify(timer));
  }
});

await test('other first areas do not auto start', () => {
  const { t, go } = boot();
  go('g1_town', 'g1_2', 'g2_1', 'hideoutfelled');
  assert.equal(t.run(), null);
});

await test('manual start takes the act from where the player is', () => {
  const { t, go } = boot();
  go('g3_5');
  t.start();
  assert.equal(t.currentAct(), 3);
  assert.equal(t.status(), 'running');
});

await test('manual start in a hideout or unknown area starts at Act 1', () => {
  for (const area of ['hideoutfelled', 'mapcrypt']) {
    const { t, go } = boot();
    go(area);
    t.start();
    assert.equal(t.currentAct(), 1, area);
  }
});

await test('start() on a paused run only resumes it', () => {
  const { t, play } = running();
  play(4);
  const id = t.run().id;
  t.togglePause();
  t.start();
  assert.equal(t.run().id, id);
  assert.equal(t.manualPause(), false);
  assert.ok(near(t.totalSeconds(), 4));
});

await test('togglePause with no run starts one', () => {
  const { t } = boot();
  t.togglePause();
  assert.equal(t.status(), 'running');
});

// ---------- counting and pauses ----------

await test('counts one second per tick in the current act', () => {
  const { t, play } = running();
  play(5);
  assert.ok(near(t.run().acts[0], 5));
  assert.equal(t.totalLabel(), '00:05');
  assert.equal(t.actLabel(), '00:05');
});

await test('a long gap (PC asleep) adds at most 2 s', () => {
  const { t, play } = running();
  play(600, 600);
  assert.ok(near(t.totalSeconds(), 2), String(t.totalSeconds()));
});

await test('a clock that went backwards adds nothing negative', () => {
  const { t, play, app } = running();
  play(3);
  clock.now -= 60_000;
  app.intervals.find((i) => i.ms === 1000).cb();
  assert.ok(t.totalSeconds() >= 3 - 1e-6, String(t.totalSeconds()));
});

await test('manual pause stops counting and the paused time is not added later', () => {
  const { t, play } = running();
  play(3);
  t.togglePause();
  assert.equal(t.pauseReason(), 'manual');
  assert.equal(t.status(), 'paused');
  play(50);
  t.togglePause();
  play(2);
  assert.ok(near(t.totalSeconds(), 5), String(t.totalSeconds()));
});

await test('game closed pauses (with focus detection); without detection it keeps counting', () => {
  const s = running();
  s.play(2);
  s.env({ gameMissing: true });
  assert.equal(s.t.pauseReason(), 'nogame');
  s.play(10);
  assert.ok(near(s.t.totalSeconds(), 2));
  s.env({ focusDetection: false, gameMissing: true });
  assert.equal(s.t.pauseReason(), '');
  s.play(3);
  assert.ok(near(s.t.totalSeconds(), 5));
});

await test('alt-tab (game and app both out of focus) still counts', () => {
  const { t, play, env } = running();
  env({ poeFocused: false, appFocused: false });
  play(4);
  assert.equal(t.status(), 'running');
  assert.ok(near(t.totalSeconds(), 4));
});

await test('AFK from 10 s of no input; 9 s still counts', () => {
  const { t, play, env } = running();
  env({ idleSec: 9 });
  play(2);
  env({ idleSec: 10 });
  assert.equal(t.pauseReason(), 'afk');
  play(20);
  env({ idleSec: 0 });
  play(1);
  assert.ok(near(t.totalSeconds(), 3));
});

await test('pause reasons have an order: off > manual > nogame > afk', () => {
  const { app, t, env } = running();
  env({ gameMissing: true, idleSec: 99 });
  assert.equal(t.pauseReason(), 'nogame');
  t.togglePause();
  assert.equal(t.pauseReason(), 'manual');
  app.setConfig((c) => (c.timer.enabled = false));
  assert.equal(t.pauseReason(), 'off');
});

await test('town, hideout and the login screen keep counting', () => {
  const { t, play, go, app } = running();
  go('g1_town');
  play(1);
  go('hideoutfelled');
  play(1);
  app.login();
  play(1);
  assert.ok(near(t.totalSeconds(), 3));
});

// ---------- act splits and the end ----------

await test('each act keeps its own time; one act at a time', () => {
  const { t, play, go } = running();
  play(3);
  go('g1_town', 'g2_1');
  assert.equal(t.currentAct(), 2);
  play(2);
  go('g1_town');
  assert.equal(t.currentAct(), 2, 'waypoint back does not move the split');
  go('g4_town');
  assert.equal(t.currentAct(), 2, 'jump of two acts is ignored');
  go('g3_1');
  play(4);
  assert.equal(t.currentAct(), 3);
  assert.deepEqual(t.run().acts.map((s) => Math.round(s)), [3, 2, 4, 0, 0, 0]);
  assert.equal(t.actLabel(), '00:04');
});

await test('every act change is saved at once and exports the CSV', async () => {
  const { go } = running();
  bridgeCalls.stateSets.length = 0;
  go('g2_1');
  await Promise.resolve();
  assert.equal(bridgeCalls.stateSets.at(-1).timer.currentAct, 2);
  assert.equal(bridgeCalls.exports.length, 1);
  assert.equal(bridgeCalls.exports[0].name, 'campanhas-poe2.csv');
});

await test('reaching the endgame from the last act finishes the run and keeps it in the records', () => {
  const { t, play, go } = running();
  for (const area of ['g2_1', 'g3_1', 'g4_town', 'g5_1', 'g6_town']) {
    play(2);
    go(area);
  }
  play(5);
  go('g_endgame_town');
  assert.equal(t.status(), 'finished');
  assert.equal(t.run().lastAct, 6);
  assert.equal(t.history()[0].id, t.run().id);
  assert.ok(near(t.actSeconds(), 5));
  play(10);
  assert.ok(near(t.totalSeconds(), 15), 'finished run does not count');
});

await test('reaching Act 6 moves the timer to Act 6 without ending the run', () => {
  const { t, go } = running();
  go('g2_1', 'g3_1', 'g4_town', 'g5_1', 'g6_town');
  assert.equal(t.run().finished, false);
  assert.equal(t.currentAct(), 6);
});

await test('the endgame town reached by a run still in Act 2 (another character) does not finish it', () => {
  const { t, go } = running();
  go('g2_1', 'g_endgame_town');
  assert.equal(t.run().finished, false);
  assert.equal(t.currentAct(), 2);
});

await test('unknown, map and hideout areas never change the act', () => {
  const { t, go } = running();
  go('mapcrypt', 'hideoutfelled', 'zz', '', 'g9_1', 'p2_1');
  assert.equal(t.currentAct(), 1);
  assert.equal(t.run().finished, false);
});

await test('guide not loaded: no act is the last, so the endgame town cannot end the run early', () => {
  const { t, go } = running({ guide: null });
  assert.equal(t.lastAct(), TIMER_ACTS);
  go('g2_1', 'g3_1', 'g4_town', 'g_endgame_town');
  assert.equal(t.run().finished, false);
  go('g5_1');
  assert.equal(t.currentAct(), 5);
});

await test('a finished run plus the Riverbank starts a fresh run', () => {
  const { t, go } = running();
  go('g2_1', 'g3_1', 'g4_town', 'g5_1', 'g6_town', 'g_endgame_town');
  const old = t.run().id;
  go('g1_1');
  assert.notEqual(t.run().id, old);
  assert.equal(t.run().finished, false);
  assert.equal(t.history()[0].id, old);
});

// ---------- deaths and level-ups ----------

await test('deaths are counted and saved at once; a finished run counts no more', () => {
  const { app, t, go } = running();
  app.death('Zed');
  app.death('Zed');
  assert.equal(t.run().deaths, 2);
  assert.equal(bridgeCalls.stateSets.at(-1).timer.run.deaths, 2);
  go('g2_1', 'g3_1', 'g4_town', 'g5_1', 'g6_town', 'g_endgame_town');
  app.death('Zed');
  assert.equal(t.run().deaths, 2);
});

await test('a party member dying is not counted', () => {
  const { app, t } = running();
  app.death('Amigo');
  assert.equal(t.run().deaths ?? 0, 0);
});

await test('owner levelling up in a later act confirms a jump the area alone did not', () => {
  const { app, t, go } = running();
  go('g3_1');
  assert.equal(t.currentAct(), 1);
  app.level('Zed', 30);
  assert.equal(t.currentAct(), 3);
});

await test('owner levelling up in the endgame does not move the act past the last one', () => {
  const { app, t, go } = running();
  go('g_endgame_town');
  app.level('Zed', 60);
  assert.equal(t.currentAct(), 1);
});

await test('a new character starting over after a long run: old run saved, new one seeded from its first area', () => {
  const { app, t, play, go } = running();
  play(30);
  go('g2_1');
  play(30);
  const oldId = t.run().id;
  clock.now += 30 * 60_000;
  go('g1_1');
  clock.now += 90_000;
  app.level('Novo', 2);
  assert.notEqual(t.run().id, oldId);
  assert.equal(t.run().character, 'Novo');
  assert.equal(t.currentAct(), 1);
  assert.ok(near(t.run().acts[0], 90), String(t.run().acts[0]));
  assert.equal(t.history()[0].id, oldId);
});

await test('the Riverbank entered from a hideout is not a fresh start (no seed time)', () => {
  const { app, t, play, go } = running();
  play(30);
  go('g2_1');
  clock.now += 30 * 60_000;
  go('hideoutfelled', 'g1_1');
  clock.now += 90_000;
  app.level('Novo', 2);
  assert.equal(t.run().character, 'Novo');
  assert.equal(t.run().acts[0], 0);
});

await test('a new level-2 character right after the run began only takes the run over', () => {
  const { app, t, play } = running();
  play(20);
  const id = t.run().id;
  app.level('Novo', 2);
  assert.equal(t.run().id, id);
  assert.equal(t.run().character, 'Novo');
  assert.ok(near(t.totalSeconds(), 20));
});

// ---------- saved state ----------

await test('saved state round trip: run, act, pause and records come back the same', () => {
  const a = running();
  a.play(7);
  a.go('g2_1');
  a.play(3);
  a.app.death('Zed');
  a.t.togglePause();
  const saved = structuredClone(a.app.state.get());
  const b = boot({ saved });
  assert.deepEqual(b.t.run(), a.t.run());
  assert.equal(b.t.currentAct(), 2);
  assert.equal(b.t.manualPause(), true);
  assert.equal(b.t.status(), 'paused');
  assert.deepEqual(b.t.history(), a.t.history());
  assert.equal(bridgeCalls.stateSets.length, 0, 'nothing to migrate: no write on load');
});

await test('saved state written by the ticks is the same object the next start reads', () => {
  const a = running();
  a.play(12);
  const saved = JSON.parse(JSON.stringify(a.app.state.get()));
  const b = boot({ saved });
  assert.ok(near(b.t.totalSeconds(), 12));
  b.play(1);
  assert.ok(near(b.t.totalSeconds(), 13));
});

await test('old 7-slot run in an interlude (act 5 then): finished at Act 4 and moved to the records', () => {
  const run = { id: 'old', startedAt: '2026-11-01T10:00:00.000Z', acts: [10, 20, 30, 40, 5, 6, 7], finished: false, character: 'Zed' };
  const { t } = boot({ saved: { ...EMPTY, timer: { run, currentAct: 5, manualPause: false } } });
  assert.deepEqual(t.run().acts, [10, 20, 30, 40, 0, 0]);
  assert.equal(t.run().finished, true);
  assert.equal(t.run().lastAct, 4);
  assert.equal(t.currentAct(), 4);
  assert.equal(t.history()[0].id, 'old');
  assert.equal(bridgeCalls.stateSets.length, 1, 'migration is saved at once');
});

await test('old 7-slot run still in Act 2: keeps running with 6 slots', () => {
  const run = { id: 'mid', startedAt: '2026-11-01T10:00:00.000Z', acts: [10, 20, 0, 0, 0, 0, 0], finished: false };
  const { t, play } = boot({ saved: { ...EMPTY, timer: { run, currentAct: 2, manualPause: false } } });
  assert.equal(t.run().finished, false);
  assert.equal(t.currentAct(), 2);
  assert.equal(t.history().length, 0);
  play(1);
  assert.ok(near(t.run().acts[1], 21));
});

await test('old records are converted too; a run already converted is left alone', () => {
  const legacy = { id: 'h1', startedAt: '2026-10-01T10:00:00.000Z', acts: [1, 2, 3, 4, 9, 9, 9], finished: true };
  const modern = { id: 'h2', startedAt: '2026-10-02T10:00:00.000Z', acts: [1, 2, 3, 4, 0, 0], finished: true, lastAct: 4 };
  const { t } = boot({ saved: { ...EMPTY, history: [legacy, modern] } });
  assert.deepEqual(t.history()[0].acts, [1, 2, 3, 4, 0, 0]);
  assert.equal(t.history()[0].lastAct, 4);
  assert.equal(t.history()[1], t.history()[1]);
  assert.deepEqual(t.history()[1], modern);
});

await test('reset clears the run and is saved at once', () => {
  const { t, play } = running();
  play(5);
  t.reset();
  assert.equal(t.status(), 'idle');
  assert.equal(t.currentAct(), 1);
  assert.equal(bridgeCalls.stateSets.at(-1).timer.run, null);
});

// ---------- CSV ----------

await test('CSV: header with the acts, one row per run, current run first, quotes escaped', async () => {
  const { t, play, go } = running();
  play(65);
  go('g2_1');
  play(3);
  t.history.set([{ id: 'x', startedAt: '2026-11-01T10:00:00.000Z', acts: [3600, 0, 0, 0, 0, 0], finished: true, character: 'A"B' }]);
  const file = await t.exportCsv();
  assert.equal(file, 'C:/exports/campanhas-poe2.csv');
  const rows = bridgeCalls.exports.at(-1).text.split('\r\n');
  assert.equal(rows[0], '"timer.csv.date";"Ato 1";"Ato 2";"Ato 3";"Ato 4";"Ato 5";"Ato 6";"timer.total";"timer.csv.done"');
  assert.equal(rows.length, 3);
  assert.match(rows[1], /;"01:05";"00:03";"";"";"";"";"01:08";"timer.csv.no"$/);
  assert.match(rows[2], /;"1:00:00";"";"";"";"";"";"1:00:00";"timer.csv.yes"$/);
});

await test('CSV: file open in Excel marks the failure and passes the error on; the next save clears it', async () => {
  const { t } = running();
  bridgeCalls.exportFails = true;
  await assert.rejects(() => t.exportCsv(), /EBUSY/);
  assert.equal(t.csvFailed(), true);
  bridgeCalls.exportFails = false;
  await t.exportCsv();
  assert.equal(t.csvFailed(), false);
});

await test('formatSeconds: minutes, hours, rounding down, negatives', () => {
  const cases = [[0, '00:00'], [0.99, '00:00'], [59.99, '00:59'], [60, '01:00'], [3599, '59:59'], [3600, '1:00:00'], [36_061, '10:01:01'], [-5, '00:00']];
  for (const [s, want] of cases) assert.equal(formatSeconds(s), want, String(s));
});

console.log(errors ? `\n${errors} de ${checked} testes falharam.` : `cronômetro da campanha: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
