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

const armed: TankDesign = {
  ...STARTER,
  id: 'armed',
  name: 'Armed',
  parts: [...STARTER.parts, { ...STARTER.parts[1], key: 'shield', type: 3010 }],
};

/** One step short of the first upgrade. */
function startBeforeUpgrade() {
  const { world } = start();
  world.player.life = world.player.maxLife;
  return world;
}

test('upgrade, edit and help choices replay to the same run', () => {
  const live = startBeforeUpgrade();
  const modes: string[] = [];
  let picked: TankDesign | undefined;
  const steps = record(live, 160, (index) => {
    const send = (command: WorldCommand) => expect(live.command(command)).toBe(true);
    if (index === 10) {
      expect(live.mode).toBe('upgrade');
      picked = live.offers[0];
      send({ type: 'place-upgrade', design: picked });
    }
    if (index === 20) send({ type: 'finish-upgrade' });
    if (index === 30) send({ type: 'pause' });
    if (index === 35) send({ type: 'open-edit-offers' });
    if (index === 40) send({ type: 'cancel-edit' });
    if (index === 50) {
      send({ type: 'pause' });
      send({ type: 'open-edit-offers' });
      send({ type: 'edit-player', design: armed });
    }
    // The edit menu finishes closing, then the player closes the help.
    if (index === 55) send({ type: 'cancel-edit' });
    if (index === 60) send({ type: 'close-secondary-help' });
    if (index === 80) send({ type: 'cycle-lock' });
    if (index === 90) send({ type: 'pause' });
    if (index === 100) send({ type: 'resume' });
    modes.push(live.mode);
  });
  expect(picked).toBeDefined();
  expect([modes[50], modes[60], modes[110]]).toEqual(['secondary-help', 'playing', 'playing']);
  expect(live.player.design.id).toBe('armed');

  const replay = startBeforeUpgrade();
  for (const step of steps) replay.step(step.input, step.commands);
  expect(snapshot(replay)).toEqual(snapshot(live));
  expect(replay.offers).toEqual(live.offers);
});

test('a refused upgrade pick and a win dialog that is not open change nothing', () => {
  const { world } = start();
  const before = JSON.stringify(snapshot(world));
  expect(world.command({ type: 'place-upgrade', design: armed })).toBe(false);
  world.command({ type: 'continue-after-win' });
  expect(JSON.stringify(snapshot(world))).toBe(before);
});

test('the avatar library arrives as a command and the help latch as a start option', () => {
  const offered = (designs: TankDesign[]) => {
    const world = startBeforeUpgrade();
    world.command({ type: 'set-avatar-library', designs });
    world.step(emptyInput());
    return world.offers;
  };
  const [base] = offered([]);
  // The newest library tank that fits a slot wins over the built-in one.
  const own: TankDesign = { ...base, id: 'own', name: 'Own' };
  expect(offered([]).map((tank) => tank.id)).not.toContain('own');
  expect(offered([own]).map((tank) => tank.id)).toContain('own');

  const seen = new World([], [], 7, undefined, undefined, [], undefined, true);
  seen.command({ type: 'edit-player', design: armed });
  expect(seen.mode).toBe('playing');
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
