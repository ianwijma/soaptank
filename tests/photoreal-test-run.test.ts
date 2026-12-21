import { expect, test } from 'bun:test';
import { captureCheckpoint } from '../src/game/simulation/checkpoint';
import { restoreCheckpoint } from '../src/game/simulation/checkpoint-restore';
import { placeAtDepth } from '../src/game/simulation/test-run';
import { World, emptyInput } from '../src/game/simulation/world';
import { RunKeeper, type RunSaves } from '../src/game/services/run-saves';

function fakeSaves() {
  const writes: unknown[] = [];
  const saves = {
    write: (_slot: number, save: unknown) => writes.push(save),
    writeNow: (_slot: number, save: unknown) => writes.push(save),
  } as unknown as RunSaves;
  return { saves, writes };
}

test('a normal world is captured, a test run is refused', () => {
  expect(captureCheckpoint(new World([], [], 5)).safe).toBe(true);
  const test = new World(
    [],
    [],
    5,
    undefined,
    undefined,
    undefined,
    undefined,
    false,
    false,
    undefined,
    {
      testRun: true,
    },
  );
  expect(test.testRun).toBe(true);
  expect(captureCheckpoint(test)).toEqual({ safe: false, reason: 'test-run' });
});

test('a run keeper writes nothing for a test run, even when a save is due', () => {
  const world = new World(
    [],
    [],
    5,
    undefined,
    undefined,
    undefined,
    undefined,
    false,
    false,
    undefined,
    {
      testRun: true,
    },
  );
  world.saveDue = true;
  const { saves, writes } = fakeSaves();
  const keeper = new RunKeeper(world, 0, 'profile', saves);
  keeper.takeDue();
  keeper.leave();
  keeper.tabExit();
  expect(writes).toEqual([]);
  // The same keeper does write for a normal world: the refusal is the test run's.
  const normal = new World([], [], 5);
  normal.saveDue = true;
  new RunKeeper(normal, 0, 'profile', saves).takeDue();
  expect(writes.length).toBe(1);
});

test('stepping a test run never makes it saveable', () => {
  const world = new World(
    [],
    [],
    5,
    undefined,
    undefined,
    undefined,
    undefined,
    false,
    false,
    undefined,
    {
      testRun: true,
    },
  );
  const { saves, writes } = fakeSaves();
  const keeper = new RunKeeper(world, 0, 'profile', saves);
  for (let i = 0; i < 200; i++) {
    world.step(emptyInput());
    keeper.takeDue();
  }
  expect(writes).toEqual([]);
});

test('a restored run takes the test options from the caller, not from the checkpoint', () => {
  const checkpoint = captureCheckpoint(new World([], [], 5));
  if (!checkpoint.safe) throw new Error('not safe');
  expect(JSON.stringify(checkpoint.checkpoint)).not.toContain('testRun');
  const plain = restoreCheckpoint(checkpoint.checkpoint);
  const marked = restoreCheckpoint(checkpoint.checkpoint, { testRun: true });
  if (!plain.ok || !marked.ok) throw new Error('not restored');
  expect(plain.world.testRun).toBe(false);
  expect(marked.world.testRun).toBe(true);
});

test('placeAtDepth keeps origin, map and cache consistent, so a level-zero death goes back to depth - 1', () => {
  const world = new World(
    [],
    [],
    3,
    undefined,
    undefined,
    undefined,
    undefined,
    false,
    false,
    undefined,
    {
      journey: true,
      testRun: true,
    },
  );
  expect(placeAtDepth(world, 60)).toBe(true);
  expect(world.cameFrom).toEqual({ col: 59, row: 0 });
  expect(world.cache.get(59, 0)).toBeDefined();
  expect([...world.fields.keys()].sort()).toEqual(['59,0', '60,0']);
  const back = world.cameFrom!;
  expect(world.fields.get(`${back.col},${back.row}`)).toBeDefined();
  // The throw after a level-zero death lands in the field the run came from.
  world.escapeAtLevelZero();
  for (let i = 0; i < 1000 && world.transit; i++) world.step(emptyInput());
  expect(world.mapPosition).toEqual({ col: 59, row: 0 });
});

test('placeAtDepth puts a new run at field (d, 0) with the field of that distance', () => {
  let near = 0;
  for (const depth of [0, 20, 40, 60]) {
    const world = new World(
      [],
      [],
      9,
      undefined,
      undefined,
      undefined,
      undefined,
      false,
      false,
      undefined,
      { journey: true, testRun: true },
    );
    expect(placeAtDepth(world, depth)).toBe(true);
    expect(world.transit).toBeNull();
    expect(world.mapPosition).toEqual({ col: depth, row: 0 });
    expect(world.field.col).toBe(depth);
    // The field grows with the distance (field growth), so the deeper field is never smaller.
    expect(world.field.scale).toBeGreaterThanOrEqual(near);
    near = world.field.scale;
  }
  expect(near).toBeGreaterThan(1);
});
