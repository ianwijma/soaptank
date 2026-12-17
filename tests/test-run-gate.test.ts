import { expect, test } from 'bun:test';
import type { Profile } from '../src/game/core/types';
import {
  gatedProfileUpdate,
  gatedUses,
  linkRunToProfile,
} from '../src/game/services/test-run-gate';
import { placeAtDepth } from '../src/game/simulation/test-run';
import { World, emptyInput } from '../src/game/simulation/world';

const run = (testRun: boolean, arena = false) =>
  new World([], [], 5, undefined, undefined, undefined, undefined, false, arena, undefined, {
    journey: testRun,
    testRun,
  });

/** What a run could write: every profile change and every report is noted. */
function sinks() {
  const writes: string[] = [];
  const update = (change: (p: Profile) => Profile) => {
    const base = { achievements: [], progression: [] } as unknown as Profile;
    writes.push(JSON.stringify(Object.keys(change(base))));
  };
  const reports: string[] = [];
  const reporter = {
    startRun: () => reports.push('startRun'),
    endRun: () => reports.push('endRun'),
    addUses: () => reports.push('addUses'),
  };
  return { writes, update, reports, reporter };
}

test('with the switch on no profile write passes the gate; off, all of them do', () => {
  for (const testing of [true, false]) {
    const { writes, update } = sinks();
    gatedProfileUpdate(testing, update)((p) => ({ ...p, enemySources: p.enemySources }));
    gatedProfileUpdate(testing, update)((p) => ({ ...p, favoriteTanks: [] }));
    expect(writes).toHaveLength(testing ? 0 : 2);
  }
});

test('with the switch on no workshop use is reported: start, end, or a tank taken in the upgrade', () => {
  for (const testing of [true, false]) {
    const { reports, reporter } = sinks();
    const uses = gatedUses(testing, () => reporter as never);
    uses.startRun('p', []);
    uses.endRun('p');
    uses.addUses('p', []);
    expect(reports).toEqual(testing ? [] : ['startRun', 'endRun', 'addUses']);
  }
});

test('a test run connects nothing to the profile: help, level, achievement, upgrade, win, death', () => {
  const { writes, update } = sinks();
  const world = run(true);
  const links = linkRunToProfile(world, update, false);
  // The hooks a normal run would have connected are the world's own no-ops.
  world.onSecondaryHelp();
  world.onProgression([]);
  world.onAchievement('Explorer');
  links.levelReached();
  // A death at level 0 and a plain step are the rules' own; neither writes anything.
  world.player.life = 0;
  for (let i = 0; i < 300; i++) world.step(emptyInput());
  expect(writes).toEqual([]);
});

test('a normal run connects every one of them', () => {
  const { writes, update } = sinks();
  const world = run(false);
  const links = linkRunToProfile(world, update, false);
  world.onSecondaryHelp();
  world.onProgression([]);
  world.onAchievement('Explorer');
  links.levelReached();
  expect(writes).toHaveLength(4);
  // A try-out from the editor keeps its levels out of the profile.
  const tried = sinks();
  const other = run(false);
  linkRunToProfile(other, tried.update, true);
  other.onProgression([]);
  expect(tried.writes).toEqual([]);
});

test('a depth jump writes nothing, and one that does not land says so', () => {
  const { writes, update } = sinks();
  const world = run(true);
  linkRunToProfile(world, update, false);
  expect(placeAtDepth(world, 40)).toBe(true);
  expect(writes).toEqual([]);
  // The test arena does not cross: the jump cannot land, and the answer is false.
  expect(placeAtDepth(run(true, true), 40)).toBe(false);
});
