import { expect, test } from 'bun:test';
import type { WorldCommand } from '../src/game/core/commands';
import type { InputFrame, TankDesign } from '../src/game/core/types';
import { STARTER } from '../src/game/data/catalog';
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

const beamer: TankDesign = {
  ...STARTER,
  id: 'beamer',
  name: 'Beamer',
  parts: [...STARTER.parts, { ...STARTER.parts[1], key: 'beam', type: 2017 }],
};

const beamOf = (world: World) => world.player.guns.find((gun) => gun.part.type === 2017)?.beamRef;

/** What a frame-by-frame replay must reproduce: draws, the player, enemies and beams. */
function frame(world: World) {
  return {
    rng: world.rng.state,
    mode: world.mode,
    player: { x: world.player.x, y: world.player.y, life: world.player.life },
    enemies: world.field.enemies.map(({ x, y, life }) => ({ x, y, life })),
    beams: world.bullets
      .filter((bullet) => bullet.kind === 'beam')
      .map(({ x, y, angle, dead }) => ({ x, y, angle, dead })),
  };
}

const firing = (index: number): InputFrame => ({ ...emptyInput(), fire: true, right: index < 30 });

/** Live run of `steps` frames, noting the state after each; replay it and compare each frame. */
function matchEveryFrame(
  make: () => World,
  steps: number,
  choose: (world: World, index: number) => void,
) {
  const live = make();
  const liveFrames: ReturnType<typeof frame>[] = [];
  const record: Step[] = [];
  for (let index = 0; index < steps; index++) {
    choose(live, index);
    live.step(firing(index));
    liveFrames.push(frame(live));
    record.push({ input: firing(index), commands: live.lastStepCommands });
  }
  const recorded = JSON.parse(JSON.stringify(record)) as Step[];
  const replay = make();
  recorded.forEach((step, index) => {
    replay.step(step.input, step.commands);
    expect(frame(replay)).toEqual(liveFrames[index]);
  });
  return { live, replay, steps: recorded, frames: liveFrames };
}

function startBeaming() {
  const { world } = start();
  world.editPlayer(beamer);
  world.player.life = world.player.maxLife - 5;
  return world;
}

test('a pause during a field crossing replays frame by frame', () => {
  const crossing = () => {
    const world = new World([], [], 7);
    world.jump({ x: 1, y: 0 });
    return world;
  };
  const { live, steps } = matchEveryFrame(crossing, 90, (world, index) => {
    if (index === 3) expect(world.mode).toBe('transit');
    if (index === 4) world.command({ type: 'pause' });
    if (index === 40) world.command({ type: 'resume' });
  });
  expect(steps[4].commands).toEqual([{ type: 'pause' }]);
  expect(live.stats.frames).toBeGreaterThan(40);
});

test('releasing an active beam replays frame by frame', () => {
  const { steps, frames } = matchEveryFrame(startBeaming, 60, (world, index) => {
    if (index === 20) {
      expect(beamOf(world)).toBeDefined();
      world.command({ type: 'release-fire' });
      expect(beamOf(world)).toBeUndefined();
    }
  });
  expect(frames[19].beams.length).toBe(1);
  expect(steps[20].commands).toEqual([{ type: 'release-fire' }]);
});

test('a command issued inside a step waits for the step to end', () => {
  const world = startBeaming();
  const seen: boolean[] = [];
  world.onUpgradeMenuOpen = () => {
    world.command({ type: 'release-fire' });
    // Nothing moved mid-step: the beam fired this frame is still there.
    seen.push(beamOf(world) !== undefined);
  };
  world.player.life = world.player.maxLife;
  world.step({ ...emptyInput(), fire: true });
  expect(seen).toEqual([true]);
  expect(world.mode).toBe('upgrade');
  expect(beamOf(world)).toBeUndefined();
  // It was applied after the step, so it belongs to the next one, not this one.
  expect(world.lastStepCommands).toEqual([]);
  world.step(emptyInput());
  expect(world.lastStepCommands).toEqual([{ type: 'release-fire' }]);
  world.step(emptyInput());
  expect(world.lastStepCommands).toEqual([]);
});

test('an in-step command replays: each step starts from the same state live and replayed', () => {
  const make = () => {
    const world = startBeaming();
    world.player.life = world.player.maxLife;
    return world;
  };
  const live = make();
  live.onUpgradeMenuOpen = () => live.command({ type: 'release-fire' });
  const entries: ReturnType<typeof frame>[] = [];
  const record: Step[] = [];
  for (let index = 0; index < 12; index++) {
    entries.push(frame(live));
    live.step(firing(index));
    record.push({ input: firing(index), commands: live.lastStepCommands });
  }
  const steps = JSON.parse(JSON.stringify(record)) as Step[];
  expect(steps.flatMap((step, index) => (step.commands.length ? [index] : []))).toEqual([1]);

  // The replay has no menu callback. Each recorded command is applied at the start of its
  // step, which is where the live run applied it (the end of the step before).
  const replay = make();
  steps.forEach((step, index) => {
    for (const command of step.commands) replay.command(command);
    expect(frame(replay)).toEqual(entries[index]);
    replay.step(step.input);
    expect(replay.lastStepCommands).toEqual(step.commands);
  });
  expect(frame(replay)).toEqual(frame(live));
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
