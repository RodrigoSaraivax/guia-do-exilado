// Usage: node --no-warnings scripts/test-guide-engine.mjs
// Campaign guide (GuideEngine) driven by log events, with the real guide.json/areas.json and some small made-up guides.
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createApp, clock, defaultConfig, realGuide } from './leveling-harness.mjs';

const { guideStyleOf, optionalShown, showsLeague, visibleOptionals } = await import(pathToFileURL(path.resolve('renderer/src/web/leveling/guide-style.ts')).href);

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

// One app session: saved step, then the history area the log sends when it opens (if any).
function open({ step = null, finished = false, initial, config, guide, areas } = {}) {
  clock.now += 60_000;
  const app = createApp({ config, guide, areas, saved: { guide: { stepId: step, finished }, timer: { run: null, currentAct: 1, manualPause: false }, history: [] } });
  const e = app.engine();
  e.init();
  if (initial) app.area(initial, true);
  const go = (...ids) => {
    for (const id of ids) {
      clock.now += 30_000;
      app.area(id);
    }
  };
  return { app, e, go, id: () => e.current()?.id };
}

// ---------- saved progress ----------

test('no saved step: starts at the first step of Act 1', () => {
  const { e, id } = open();
  assert.equal(id(), 'a1-01');
  assert.equal(e.index(), 0);
  assert.equal(e.hasPrev(), false);
  assert.equal(e.currentAct(), 1);
});

test('saved step removed from the guide (a1-10) resumes where the guide says (a1-11)', () => {
  assert.equal(open({ step: 'a1-10' }).id(), 'a1-11');
});

test('saved step that no longer exists resumes at the start of its act', () => {
  assert.equal(open({ step: 'a2-99' }).id(), 'a2-01');
  assert.equal(open({ step: 'a4-77' }).id(), 'a4-01');
});

test('saved id that is not a step at all falls back to the first step', () => {
  for (const bad of ['xyz', '', 'a-1', 'A3-05']) assert.equal(open({ step: bad }).id(), 'a1-01', JSON.stringify(bad));
});

test('acts list comes from the guide in order; acts with no steps have no steps to show', () => {
  const { e } = open();
  assert.deepEqual(e.acts(), [1, 2, 3, 4, 5, 6]);
  assert.equal(e.stepsOfAct(7).length, 0);
  assert.equal(e.stepsOfAct(1)[0].id, 'a1-01');
  assert.equal(e.stepsOfAct(5)[0].id, 'a5-01');
  assert.equal(e.stepsOfAct(6)[0].id, 'a6-01');
});

test('saved "finished" only shows as finished on the last step', () => {
  assert.equal(open({ step: 'a6-05', finished: true }).e.finished(), true);
  assert.equal(open({ step: 'a2-01', finished: true }).e.finished(), false);
});

// ---------- walking the route ----------

test('Act 1 opening: each target area moves one step', () => {
  const { go, id } = open({ initial: 'g1_1' });
  assert.equal(id(), 'a1-01');
  go('g1_town');
  assert.equal(id(), 'a1-02');
  go('g1_2');
  assert.equal(id(), 'a1-05');
  go('g1_4');
  assert.equal(id(), 'a1-06');
  go('g1_5');
  assert.equal(id(), 'a1-07');
  go('g1_town');
  assert.equal(id(), 'a1-08');
});

test('the history area equal to the step target does not advance (it is where the player is, not a new entry)', () => {
  const { id } = open({ initial: 'g1_town' });
  assert.equal(id(), 'a1-01');
});

test('optional side area (Mud Burrow g1_3) does not move the step; coming back neither', () => {
  const { go, id } = open({ step: 'a1-05', initial: 'g1_2' });
  go('g1_3');
  assert.equal(id(), 'a1-05');
  go('g1_2');
  assert.equal(id(), 'a1-05');
  go('g1_4');
  assert.equal(id(), 'a1-06');
});

test('Act 3 optional areas (g3_4, g3_7, g3_9) never take the place of the main step', () => {
  for (const [step, area, side] of [['a3-03', 'g3_3', 'g3_4'], ['a3-12', 'g3_2_2', 'g3_7'], ['a3-13', 'g3_8', 'g3_9']]) {
    const { go, id } = open({ step, initial: area });
    go(side);
    assert.equal(id(), step, side);
  }
});

test('Act 5 optional side areas (g5_6, g5_8_2, g5_4) never take the place of the main step', () => {
  for (const [step, area, side] of [['a5-05', 'g5_5', 'g5_6'], ['a5-07', 'g5_8_1', 'g5_8_2'], ['a5-09', 'g5_10', 'g5_4']]) {
    const { go, id } = open({ step, initial: area });
    go(side);
    assert.equal(id(), step, side);
  }
});

test('Act 6 dreams in any order stay on the dreams step until Oriana\'s Dream', () => {
  for (const order of [['g6_2', 'g6_3', 'g6_4'], ['g6_4', 'g6_3', 'g6_2'], ['g6_3', 'g6_2', 'g6_4']]) {
    const { go, id } = open({ step: 'a6-01', initial: 'g6_town' });
    go('g6_1');
    for (const dream of order) {
      go(dream, 'g6_1');
      assert.equal(id(), 'a6-02', order.join(' '));
    }
    go('g6_town', 'g6_1', 'g6_5');
    assert.equal(id(), 'a6-03', order.join(' '));
  }
});

test('end of Act 1 goes into Act 2, end of Act 3 into Act 4, Act 4 into Act 5, Act 5 into Act 6', () => {
  let s = open({ step: 'a1-23', initial: 'g1_15' });
  s.go('g2_1');
  assert.equal(s.id(), 'a2-01');
  s = open({ step: 'a3-19', initial: 'g3_17' });
  s.go('g4_town');
  assert.equal(s.id(), 'a4-01');
  assert.equal(s.e.currentAct(), 4);
  s = open({ step: 'a4-22', initial: 'g4_11_2' });
  s.go('g4_town', 'g5_1');
  assert.equal(s.id(), 'a5-01');
  assert.equal(s.e.currentAct(), 5);
  s = open({ step: 'a5-15', initial: 'g5_16' });
  s.go('g5_town', 'g5_16', 'g6_town');
  assert.equal(s.id(), 'a6-01');
  assert.equal(s.e.currentAct(), 6);
});

test('Act 6 to the end, then the endgame town finishes the campaign', () => {
  const { app, e, go, id } = open({ step: 'a6-02', initial: 'g6_1' });
  go('g6_5', 'g6_6_1', 'g6_6_2');
  assert.equal(id(), 'a6-05');
  assert.equal(e.isLast(), true);
  assert.equal(e.finished(), false);
  go('g_endgame_town');
  assert.equal(e.finished(), true);
  assert.equal(app.state.get().guide.finished, true);
  assert.equal(id(), 'a6-05');
});

test('on the last step, an area past the campaign acts also ends it', () => {
  const { e, go } = open({ step: 'a6-05', initial: 'g6_6_2' });
  go('mapcreek', 'g_endgame_town');
  assert.equal(e.finished(), true);
});

test('on the last step, a waypoint back to an old act does not end it', () => {
  const { e, go } = open({ step: 'a6-05', initial: 'g6_6_2' });
  go('g6_town', 'g1_town', 'g2_3');
  assert.equal(e.finished(), false);
});

test('next() on the last step marks it finished; going back clears it', () => {
  const { e } = open({ step: 'a6-05' });
  e.next();
  assert.equal(e.finished(), true);
  e.prev();
  assert.equal(e.finished(), false);
  assert.equal(e.current().id, 'a6-04');
});

test('mid Act 5, an unknown area does nothing', () => {
  const { e, go, id } = open({ step: 'a5-05', initial: 'g5_5' });
  go('g9_1');
  assert.equal(id(), 'a5-05');
  assert.equal(e.finished(), false);
});

test('app opened in the endgame town with the guide still in Act 6: campaign is over', () => {
  const { e, id } = open({ step: 'a6-03', initial: 'g_endgame_town' });
  assert.ok(e.finished() || id() === 'a6-05', `step ${id()}, finished ${e.finished()}`);
});

test('mid Act 6, walking into the endgame town ends the campaign on the last step', () => {
  const { e, go, id } = open({ step: 'a6-02', initial: 'g6_1' });
  go('g_endgame_town');
  assert.equal(id(), 'a6-05');
  assert.equal(e.finished(), true);
});

// ---------- skipped steps (lookahead) ----------

test('skipping ahead in the same act syncs to the step of that area (within 8 steps)', () => {
  const { go, id } = open({ step: 'a1-02', initial: 'g1_town' });
  go('g1_9');
  assert.equal(id(), 'a1-13');
});

test('an area more than 8 steps ahead does not sync', () => {
  const { go, id } = open({ step: 'a1-02', initial: 'g1_town' });
  go('g1_8');
  assert.equal(id(), 'a1-02');
});

test('towns never trigger the lookahead', () => {
  const { go, id } = open({ step: 'a1-05', initial: 'g1_2' });
  go('g1_town');
  assert.equal(id(), 'a1-05');
});

test('a forward jump of one or more acts goes to that act (first step in that area)', () => {
  let s = open({ step: 'a1-09', initial: 'g1_4' });
  s.go('g2_town');
  assert.equal(s.id(), 'a2-02');
  s = open({ step: 'a1-09', initial: 'g1_4' });
  s.go('g3_town');
  assert.equal(s.id(), 'a3-02');
  s = open({ step: 'a2-10', initial: 'g2_4_1' });
  s.go('g4_7');
  assert.equal(s.id(), 'a4-14');
});

test('a forward jump to an act area with no step of its own goes to the start of that act', () => {
  const { go, id } = open({ step: 'a1-09', initial: 'g1_4' });
  go('g2_13');
  assert.equal(id(), 'a2-01');
});

// ---------- going backward ----------

test('live waypoint back to an earlier act keeps the progress', () => {
  const { go, id } = open({ step: 'a2-05', initial: 'g2_town' });
  go('g1_7', 'g1_town', 'g1_4');
  assert.equal(id(), 'a2-05');
});

test('app opened with the history in an earlier act: goes back to it', () => {
  assert.equal(open({ step: 'a3-05', initial: 'g1_4' }).id(), 'a1-06');
  assert.equal(open({ step: 'a4-10', initial: 'g2_town' }).id(), 'a2-02');
});

test('after the character selection, one area may go back (another character); the one after it may not', () => {
  const { app, go, id } = open({ step: 'a2-05', initial: 'g2_town' });
  app.login();
  go('g1_7');
  assert.equal(id(), 'a1-12');
  go('g1_town', 'g1_7');
  assert.equal(id(), 'a1-12');
});

test('after the character selection, a hideout first does not use up the way back', () => {
  const { app, go, id } = open({ step: 'a2-05', initial: 'g2_town' });
  app.login();
  go('hideoutfelled', 'g1_7');
  assert.equal(id(), 'a1-12');
  go('g1_town', 'g1_7');
  assert.equal(id(), 'a1-12');
});

test('after the character selection, same act: an unrelated area goes to its own step', () => {
  const { app, go, id } = open({ step: 'a1-16', initial: 'g1_7' });
  app.login();
  go('g1_4');
  assert.equal(id(), 'a1-06');
});

test('after the character selection, the current step target still just advances', () => {
  const { app, go, id } = open({ step: 'a1-01', initial: 'g1_1' });
  app.login();
  go('g1_town');
  assert.equal(id(), 'a1-02');
});

test('after the character selection, a town in the same act does not move the step', () => {
  const { app, go, id } = open({ step: 'a1-14', initial: 'g1_7' });
  app.login();
  go('g1_town');
  assert.equal(id(), 'a1-14');
});

// ---------- deaths, reloads and manual moves ----------

test('death then respawn does not count as reaching the target; the next real area does', () => {
  const { app, go, id } = open({ step: 'a1-13', initial: 'g1_9' });
  app.death('Zed');
  go('g1_7');
  assert.equal(id(), 'a1-13', 'respawn area ignored');
  go('g1_9', 'g1_7');
  assert.equal(id(), 'a1-14');
});

test('respawn in town after dying: then the waypoint to the target advances', () => {
  const { app, go, id } = open({ step: 'a1-13', initial: 'g1_9' });
  app.death('Zed');
  go('g1_town', 'g1_7');
  assert.equal(id(), 'a1-14');
});

test('a death more than 5 minutes before the next area is not a respawn', () => {
  const { app, id } = open({ step: 'a1-13', initial: 'g1_9' });
  app.death('Zed');
  clock.now += 5 * 60_000 + 1;
  app.area('g1_7');
  assert.equal(id(), 'a1-14');
});

test('a party member dying does not swallow our next area', () => {
  const { app, go, id } = open({ step: 'a1-13', initial: 'g1_9' });
  app.level('Zed', 12);
  app.death('Amigo');
  go('g1_7');
  assert.equal(id(), 'a1-14');
});

test('a death in the history (initial) is not a pending respawn', () => {
  const { app, go, id } = open({ step: 'a1-13', initial: 'g1_9' });
  app.death('Zed', true);
  go('g1_7');
  assert.equal(id(), 'a1-14');
});

test('the same area generated again (reload) does not advance a step that targets it', () => {
  const { e, go, id } = open({ step: 'a1-12', initial: 'g1_7' });
  clock.now += 10_000;
  e.next();
  assert.equal(id(), 'a1-13');
  clock.now += 5_000;
  go('g1_7');
  assert.equal(id(), 'a1-13');
});

test('within 2 s of a manual move, an area change is ignored; after that it counts', () => {
  const { app, e, id } = open({ step: 'a1-01', initial: 'g1_1' });
  e.next();
  assert.equal(id(), 'a1-02');
  clock.now += 1_500;
  app.area('g1_2');
  assert.equal(id(), 'a1-02');
  clock.now += 1_000;
  app.area('g1_town');
  app.area('g1_2');
  assert.equal(id(), 'a1-05');
});

test('goTo, goToAct, reset and prev at the first step', () => {
  const { e, id } = open();
  e.goTo('a3-12');
  assert.equal(id(), 'a3-12');
  e.goTo('nope');
  assert.equal(id(), 'a3-12');
  e.goToAct(4);
  assert.equal(id(), 'a4-01');
  e.goToAct(5);
  assert.equal(id(), 'a5-01');
  e.goToAct(6);
  assert.equal(id(), 'a6-01');
  e.goToAct(7);
  assert.equal(id(), 'a6-01');
  e.reset();
  assert.equal(id(), 'a1-01');
  e.prev();
  assert.equal(id(), 'a1-01');
});

test('every move is saved in the persisted state', () => {
  const { app, go } = open({ initial: 'g1_1' });
  go('g1_town');
  assert.equal(app.state.get().guide.stepId, 'a1-02');
});

// ---------- odd area ids ----------

test('unknown, empty, hideout, map and non-campaign ids never move the step', () => {
  for (const area of ['', 'zz_unknown', 'g9_1', 'g10_1', 'hideoutfelled', 'mapcrypt', 'p1_1', 'g1_10', 'g_endgame_town']) {
    const { go, id, e } = open({ step: 'a2-05', initial: 'g2_town' });
    go(area);
    assert.equal(id(), 'a2-05', JSON.stringify(area));
    assert.equal(e.finished(), false, JSON.stringify(area));
  }
});

test('auto-advance off: no area moves the step, not even the history', () => {
  const config = defaultConfig({ guide: { autoAdvance: false } });
  const { go, id } = open({ step: 'a1-01', initial: 'g3_town', config });
  assert.equal(id(), 'a1-01');
  go('g1_town', 'g2_1');
  assert.equal(id(), 'a1-01');
});

// ---------- made-up guides: optional-tagged steps and empty data ----------

const AREAS = [
  { id: 'g1_1', act: 1 }, { id: 'g1_town', act: 1, town: true }, { id: 'g1_2', act: 1 }, { id: 'g1_3', act: 1 }, { id: 'g1_4', act: 1 }, { id: 'g1_5', act: 1 },
  { id: 'g2_1', act: 2 }, { id: 'g_endgame_town', act: 8, town: true },
];
const tagged = {
  meta: {},
  acts: [
    {
      act: 1,
      steps: [
        { id: 'a1-01', area: 'g1_1', target: 'g1_2', kind: 'travel', title: '' },
        { id: 'a1-02', area: 'g1_2', target: 'g1_4', kind: 'quest', title: '' },
        { id: 'a1-03', area: 'g1_3', target: 'g1_2', kind: 'quest', title: '', tags: ['optional'] },
        { id: 'a1-04', area: 'g1_4', target: 'g1_5', kind: 'boss', title: '' },
        { id: 'a1-05', area: 'g1_5', target: 'g2_1', kind: 'travel', title: '' },
      ],
    },
    { act: 2, steps: [{ id: 'a2-01', area: 'g2_1', kind: 'quest', title: '' }] },
  ],
};
const optionalsOff = defaultConfig({ guide: { style: 'rush' } });

test('optional-tagged steps are hidden in Basic too (no style tag = Complete only)', () => {
  const { e } = open({ guide: tagged, areas: AREAS, config: defaultConfig({ guide: { style: 'basic' } }) });
  assert.deepEqual(e.steps().map((s) => s.id), ['a1-01', 'a1-02', 'a1-04', 'a1-05', 'a2-01']);
});

test('optional-tagged steps are hidden when optionals are off', () => {
  const { e } = open({ guide: tagged, areas: AREAS, config: optionalsOff });
  assert.deepEqual(e.steps().map((s) => s.id), ['a1-01', 'a1-02', 'a1-04', 'a1-05', 'a2-01']);
});

test('saved on a hidden optional step: shows the next visible one', () => {
  const { id } = open({ step: 'a1-03', guide: tagged, areas: AREAS, config: optionalsOff });
  assert.equal(id(), 'a1-04');
});

test('optionals off: entering the optional area does not jump to the hidden step', () => {
  const { go, id } = open({ step: 'a1-02', initial: 'g1_2', guide: tagged, areas: AREAS, config: optionalsOff });
  go('g1_3');
  assert.equal(id(), 'a1-02');
  go('g1_4');
  assert.equal(id(), 'a1-04');
});

test('optionals on: entering the optional area goes to the optional step', () => {
  const { go, id } = open({ step: 'a1-02', initial: 'g1_2', guide: tagged, areas: AREAS });
  go('g1_3');
  assert.equal(id(), 'a1-03');
});

test('optionals on: reaching the main target skips the optional the player did not enter', () => {
  const { go, id } = open({ step: 'a1-02', initial: 'g1_2', guide: tagged, areas: AREAS });
  go('g1_4');
  assert.equal(id(), 'a1-04');
});

test('optionals on: reaching a target that is the optional step\'s area goes to the optional step', () => {
  const { go, id } = open({ step: 'a1-01', initial: 'g1_1', guide: tagged, areas: AREAS });
  go('g1_2');
  assert.equal(id(), 'a1-02');
  const t = open({ step: 'a1-02', initial: 'g1_2', guide: { ...tagged, acts: [{ act: 1, steps: tagged.acts[0].steps.map((x) => (x.id === 'a1-02' ? { ...x, target: 'g1_3' } : x)) }, tagged.acts[1]] }, areas: AREAS });
  t.go('g1_3');
  assert.equal(t.id(), 'a1-03');
});

test('guide not loaded yet: no current step and area events do nothing', () => {
  const { e, go } = open({ guide: null });
  assert.equal(e.current(), null);
  assert.equal(e.index(), -1);
  go('g1_town', 'g2_1');
  assert.equal(e.current(), null);
});

// ---------- guide style: which optionals of the real guide show ----------

const realSteps = realGuide.acts.flatMap((a) => a.steps.map((s) => ({ ...s, act: a.act, draft: false })));
const shownEn = (style) => realSteps.flatMap((s) => visibleOptionals(s, style).map((o) => `${s.id} ${typeof o === 'string' ? o : o.en}`));
const RUSH = ['a5-04 Restoring the Supply', 'a5-05 Thrax, Cyclops of Trarthus (The Grand Arena)', 'a5-07 Heart of the Blight (Blighted Crypt)', 'a5-09 Armando, the Showman (Den of Pleasure)'];
const BASIC_ONLY = [
  'a1-05 The Devourer (Mud Burrow)', 'a1-05 Mysterious Camp', "a1-06 The Brambleghast (arena)", "a1-06 Witch's Hut", 'a1-11 The Rotten Druid', 'a1-13 Tomb treasure',
  'a1-15 Forgotten Riches', 'a1-18 Extra ritual', 'a1-20 Crop Circle', 'a2-01 Raided Camp', 'a2-17 Tomb', 'a3-01 Rootdredge (arena)',
  'a3-17 Treasures of Utzaal (optional quest)', 'a4-09 Whakapanu Island quest', 'a4-12 Abandoned Prison quest', 'a5-10 Gemling Apparatus', 'a5-11 Rescue Rafe in the Makeshift Prison',
];
const total = realSteps.reduce((n, s) => n + (s.optionals?.length ?? 0), 0);
const startsWithAny = (list) => (x) => list.some((p) => x.startsWith(p));

test('style Complete: every optional of the guide shows', () => {
  assert.equal(shownEn('complete').length, total);
});

test('style Rush: only the four permanent-bonus optionals', () => {
  const got = shownEn('rush');
  assert.equal(got.length, RUSH.length);
  assert.ok(got.every(startsWithAny(RUSH)), got.join(' | '));
});

test('style Basic: the Rush ones plus the gem/bonus extras', () => {
  const got = shownEn('basic');
  assert.equal(got.length, RUSH.length + BASIC_ONLY.length);
  assert.ok(got.every(startsWithAny([...RUSH, ...BASIC_ONLY])), got.join(' | '));
  assert.ok(!got.some((x) => /Refined Arms|Venom Crypts|Fair Marylene|Profane Colossus|Discarded Prototype/.test(x)));
});

test('style: untagged optionals and plain strings show only in Complete', () => {
  assert.equal(optionalShown('Some text', 'complete'), true);
  assert.equal(optionalShown('Some text', 'basic'), false);
  assert.equal(optionalShown({ text: 'x' }, 'rush'), false);
  assert.equal(optionalShown({ text: 'x', style: 'basic' }, 'rush'), false);
  assert.equal(optionalShown({ text: 'x', style: 'rush' }, 'basic'), true);
});

test('style: league rewards hidden only in Rush; unknown values act as Complete', () => {
  assert.deepEqual(['complete', 'basic', 'rush'].map(showsLeague), [true, true, false]);
  assert.deepEqual([guideStyleOf('rush'), guideStyleOf('fast'), guideStyleOf(undefined), guideStyleOf(true)], ['rush', 'complete', 'complete', 'complete']);
});

console.log(errors ? `\n${errors} de ${checked} testes falharam.` : `guia da campanha: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
