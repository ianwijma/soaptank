import { expect, test } from 'bun:test';
import type { WorldCommand } from '../src/game/core/commands';
import type { InputFrame } from '../src/game/core/types';
import { World, emptyInput } from '../src/game/simulation/world';

interface Step {
  input: InputFrame;
  commands: readonly WorldCommand[];
}

/** A world in a field with enemies, so that rule draws and movement show any difference. */
function start() {
  const world = new World([], [], 7);
  world.jump({ x: 1, y: 0 });
  for (let i = 0; i < 300 && world.mode === 'transit'; i++) world.step(emptyInput());
  let lockCycles = 0;
  world.targetLocks = { cycle: () => lockCycles++, clear() {} };
  return { world, lockCycles: () => lockCycles };
}

const input = (index: number): InputFrame => ({
  ...emptyInput(),
  right: index % 40 < 20,
  down: index % 60 < 30,
  fire: index % 50 < 35,
});

function snapshot(world: World) {
  return {
    rng: world.rng.state,
    mode: world.mode,
    mapMode: world.mapMode,
    design: world.player.design,
    life: world.player.life,
    player: { x: world.player.x, y: world.player.y },
    enemies: world.field.enemies.map(({ x, y, life }) => ({ x, y, life })),
    stats: world.stats,
  };
}

/** Runs live: `choose` issues commands between steps. Returns what a recorder would keep. */
function record(world: World, steps: number, choose: (index: number) => void) {
  const record: Step[] = [];
  for (let index = 0; index < steps; index++) {
    choose(index);
    world.step(input(index));
    record.push({ input: input(index), commands: world.lastStepCommands });
  }
  // A recording is data: it must survive being written out and read back.
  return JSON.parse(JSON.stringify(record)) as Step[];
}

test('commands issued between steps replay as the commands of the next step', () => {
  const live = start();
  expect(live.world.field.enemies.length).toBeGreaterThan(0);
  const choices: Record<number, WorldCommand[]> = {
    20: [{ type: 'cycle-lock' }],
    30: [{ type: 'release-fire' }, { type: 'cycle-map' }],
    40: [{ type: 'pause' }],
    60: [{ type: 'resume' }],
    80: [{ type: 'pause' }, { type: 'cycle-map' }, { type: 'resume' }],
  };
  const steps = record(live.world, 120, (index) => {
    for (const command of choices[index] ?? []) live.world.command(command);
  });
  expect(steps.flatMap((step, index) => (step.commands.length ? [index] : []))).toEqual([
    20, 30, 40, 60, 80,
  ]);
  for (const [index, commands] of Object.entries(choices))
    expect(steps[Number(index)].commands).toEqual(commands);

  const replay = start();
  for (const step of steps) {
    replay.world.step(step.input, step.commands);
    expect(replay.world.lastStepCommands).toEqual(step.commands);
  }
  expect(snapshot(replay.world)).toEqual(snapshot(live.world));
  expect(replay.lockCycles()).toBe(1);
  expect(live.lockCycles()).toBe(1);
});

test('a command takes effect at once and is filed under one step only', () => {
  const { world } = start();
  world.command({ type: 'pause' });
  expect(world.mode).toBe('paused');
  world.step(emptyInput());
  expect(world.lastStepCommands).toEqual([{ type: 'pause' }]);
  world.step(emptyInput());
  expect(world.lastStepCommands).toEqual([]);
});
