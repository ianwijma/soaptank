import { describe, expect, test } from 'bun:test';
import type { WorldCommand } from '../src/game/core/commands';
import type { InputFrame, TankDesign } from '../src/game/core/types';
import { AVATARS, STARTER } from '../src/game/data/catalog';
import { classLimitForLevel } from '../src/game/core/tiers';
import { upgradeClasses } from '../src/game/core/upgrade-offers';
import { normalizeDesign } from '../src/game/simulation/design-stats';
import { FieldVisit } from '../src/game/core/field-visit';
import { fingerprint } from '../tools/recorded-runs/fingerprint';
import { spawnPickups } from '../src/game/simulation/pickups';
import { World, emptyInput } from '../src/game/simulation/world';
import { movementFrom } from '../src/game/core/movement';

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
  ...movementFrom({ right: index % 40 < 20, down: index % 60 < 30 }),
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
  world.growth = world.growthLength;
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

test('the avatar library is snapshotted with its parts and replays through JSON', () => {
  const offeredBy = (world: World) => {
    world.step(emptyInput());
    return world;
  };
  const live = startBeforeUpgrade();
  const [base] = offeredBy(startBeforeUpgrade()).offers;
  const own: TankDesign = { ...structuredClone(base), id: 'own', name: 'Own' };
  const library = [own];
  live.command({ type: 'set-avatar-library', designs: library });
  // The caller's list, designs and parts change afterwards; the record and the World do not follow.
  own.name = 'Changed';
  own.parts[0].x = 999;
  library.push({ ...own, id: 'late' });
  offeredBy(live);
  const recorded = JSON.parse(JSON.stringify(live.lastStepCommands)) as WorldCommand[];
  expect(recorded).toEqual([
    { type: 'set-avatar-library', designs: [{ ...base, id: 'own', name: 'Own' }] },
  ]);
  expect(live.avatarLibrary).toEqual([{ ...base, id: 'own', name: 'Own' }]);

  const replay = startBeforeUpgrade();
  replay.step(emptyInput(), recorded);
  expect(replay.offers).toEqual(live.offers);
  expect(replay.offers.map((tank) => tank.id)).toContain('own');
  expect(snapshot(replay)).toEqual(snapshot(live));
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

const firing = (index: number): InputFrame => ({
  ...emptyInput(),
  ...movementFrom({ right: index < 30 }),
  fire: true,
});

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
  world.growth = world.growthLength;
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
    world.growth = world.growthLength;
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

test('a command keeps a snapshot of its design, nested parts included', () => {
  const { world } = start();
  const design = structuredClone(armed);
  world.command({ type: 'edit-player', design });
  design.name = 'Changed';
  design.parts[0].x = 999;
  design.parts.push({ ...design.parts[1], key: 'late' });
  world.step(emptyInput());
  const [recorded] = world.lastStepCommands;
  expect(recorded).toEqual({ type: 'edit-player', design: armed });
  if (recorded.type !== 'edit-player') throw new Error('wrong command');
  expect(recorded.design).not.toBe(design);
  expect(recorded.design.parts).not.toBe(design.parts);
  // The World holds its own copy as well, so a later change to the caller's design is not
  // a change to the run.
  expect(world.player.design).toEqual(armed);
  expect(world.progression.history[world.progression.level]).toEqual(armed);
  design.parts[0].x = 1;
  expect(world.player.design).toEqual(armed);
});

test('a refused upgrade pick is recorded and refused again on replay', () => {
  const live = start().world;
  const steps = record(live, 20, (index) => {
    if (index === 5) expect(live.command({ type: 'place-upgrade', design: armed })).toBe(false);
  });
  expect(steps[5].commands).toEqual([{ type: 'place-upgrade', design: armed }]);
  expect(live.player.design.id).not.toBe('armed');

  const replay = start().world;
  steps.slice(0, 5).forEach((step) => replay.step(step.input, step.commands));
  // From the matching state the recorded pick is refused again, and changes nothing.
  const before = JSON.stringify(snapshot(replay));
  expect(replay.command(steps[5].commands[0])).toBe(false);
  expect(JSON.stringify(snapshot(replay))).toBe(before);
  replay.step(steps[5].input);
  expect(replay.lastStepCommands).toEqual(steps[5].commands);
  steps.slice(6).forEach((step) => replay.step(step.input, step.commands));
  expect(snapshot(replay)).toEqual(snapshot(live));
});

/** Level 1, the upgrade placed and finished, in a field with enemies. */
function atLevelOne() {
  const world = startBeforeUpgrade();
  world.step(emptyInput());
  world.selectUpgrade(world.offers[0]);
  expect(world.progression.level).toBe(1);
  expect(world.mode).toBe('playing');
  return world;
}

// The editor opens while the world is playing and then paused, the way the browser opens it
// (`canEdit`, then a `pause`). An edit command anywhere else is refused: the browser would not
// have opened the editor there (an unconfirmed reading, plan section K).
describe('an edit command is ignored where the browser does not open the editor', () => {
  const refusedIn: [string, (world: World) => void][] = [
    ['during a crossing', (world) => world.jump({ x: 1, y: 0 })],
    [
      'while the upgrade menu is open',
      (world) => {
        world.growth = world.growthLength;
        world.step(emptyInput());
      },
    ],
    [
      'while the secondary help is open',
      (world) => {
        world.mode = 'secondary-help';
      },
    ],
    [
      'on the win screen',
      (world) => {
        world.mode = 'won';
      },
    ],
    [
      'while a field collapses',
      (world) => {
        world.mode = 'collapse';
      },
    ],
    [
      'while the tank is dying, before the downgrade',
      (world) => {
        world.damage(world.player, 1000);
        expect(world.player.life).toBeLessThanOrEqual(0);
      },
    ],
  ];
  for (const [name, prepare] of refusedIn)
    test(name, () => {
      const world = atLevelOne();
      // The Edit control is on, so what turns it off is the state under test.
      world.editSlider.trigger(1, world.mapMode);
      prepare(world);
      // One rule: where an edit is refused, the control is off and Edit does not open the menu.
      expect(world.acceptsEdit()).toBe(false);
      expect(world.canEdit).toBe(false);
      const offersBefore = structuredClone(world.offers);
      const rngBefore = world.rng.state;
      expect(world.command({ type: 'open-edit-offers' })).toBe(false);
      expect(world.offers).toEqual(offersBefore);
      expect(world.rng.state).toBe(rngBefore);
      const before = {
        mode: world.mode,
        level: world.progression.level,
        life: world.player.life,
        growth: world.growth,
        design: world.player.design,
        saved: world.progression.history[world.progression.level],
        history: world.progression.history.map((design) => design?.id),
      };
      expect(world.command({ type: 'edit-player', design: armed })).toBe(false);
      expect({
        mode: world.mode,
        level: world.progression.level,
        life: world.player.life,
        growth: world.growth,
        design: world.player.design,
        saved: world.progression.history[world.progression.level],
        history: world.progression.history.map((design) => design?.id),
      }).toEqual(before);
      expect(world.player.design.id).not.toBe('armed');
    });
  test('a dying tank is downgraded, and the refused edit saved nothing nor opened the help', () => {
    const world = atLevelOne();
    world.damage(world.player, 1000);
    world.command({ type: 'edit-player', design: armed });
    world.step(emptyInput());
    expect(world.progression.level).toBe(0);
    expect(world.mode).toBe('playing');
    expect(world.progression.history.map((design) => design?.id)).not.toContain('armed');
  });
  test('a refused edit is recorded and refused again on replay', () => {
    const make = () => {
      const world = atLevelOne();
      world.damage(world.player, 1000);
      return world;
    };
    const live = make();
    const steps = record(live, 5, (index) => {
      if (index === 0) expect(live.command({ type: 'edit-player', design: armed })).toBe(false);
    });
    expect(steps[0].commands).toEqual([{ type: 'edit-player', design: armed }]);
    const replay = make();
    for (const step of steps) replay.step(step.input, step.commands);
    expect(snapshot(replay)).toEqual(snapshot(live));
  });
  test('it is accepted while playing and in the paused edit flow', () => {
    for (const paused of [false, true]) {
      const world = atLevelOne();
      if (paused) {
        world.command({ type: 'pause' });
        world.command({ type: 'open-edit-offers' });
        expect(world.mode).toBe('paused');
      }
      expect(world.command({ type: 'edit-player', design: armed })).toBe(true);
      expect(world.player.design.id).toBe('armed');
      expect(world.progression.history[1]?.id).toBe('armed');
    }
  });
  test('the Edit control is on where an edit is accepted and off at health 0 (a lethal tick)', () => {
    const world = atLevelOne();
    world.editSlider.trigger(1, world.mapMode);
    expect(world.acceptsEdit()).toBe(true);
    expect(world.canEdit).toBe(true);
    // A lethal infection tick lowers health below 0 and leaves the downgrade for the next step.
    world.player.life = 0;
    expect(world.canEdit).toBe(false);
    expect(world.acceptsEdit()).toBe(false);
    // The same one rule with a design: the state refuses it as well.
    expect(world.acceptsEdit(armed)).toBe(false);
    // Pressed just before the tick, the menu is open and paused: the tick must not let it choose.
    const open = atLevelOne();
    open.command({ type: 'pause' });
    open.command({ type: 'open-edit-offers' });
    expect(open.offers.length).toBeGreaterThan(0);
    open.player.life = -3;
    expect(open.command({ type: 'edit-player', design: armed })).toBe(false);
  });
  test('a second save is accepted while the help of the first save is pending in the edit flow', () => {
    const world = atLevelOne();
    world.command({ type: 'pause' });
    world.command({ type: 'open-edit-offers' });
    expect(world.command({ type: 'edit-player', design: armed })).toBe(true);
    // The creator's save dialog says "Return to editing": the help stays pending behind it.
    expect(world.mode).toBe('secondary-help');
    const again: TankDesign = { ...armed, id: 'armed-again', name: 'Armed again' };
    expect(world.acceptsEdit()).toBe(true);
    expect(world.acceptsEdit(again)).toBe(true);
    expect(world.command({ type: 'edit-player', design: again })).toBe(true);
    expect(world.player.design.id).toBe('armed-again');
    expect(world.progression.history[1]?.id).toBe('armed-again');
    expect(world.mode).toBe('secondary-help');
    // Closing the menu and the help ends the flow; the help is not an edit state any more.
    world.command({ type: 'cancel-edit' });
    world.command({ type: 'close-secondary-help' });
    expect(world.mode).toBe('playing');
    expect(world.acceptsEdit()).toBe(true);
  });
  test('the help of an upgrade or a downgrade is not an edit state', () => {
    const upgraded = startBeforeUpgrade();
    upgraded.step(emptyInput());
    upgraded.selectUpgrade(armed);
    expect(upgraded.mode).toBe('secondary-help');
    expect(upgraded.acceptsEdit()).toBe(false);
    expect(upgraded.acceptsEdit(armed)).toBe(false);
    expect(upgraded.command({ type: 'edit-player', design: armed })).toBe(false);
    // The pause that follows a refused or accepted save does not turn it into one either.
    upgraded.command({ type: 'pause' });
    expect(upgraded.acceptsEdit()).toBe(false);
    const downgraded = atLevelOne();
    downgraded.progression.history[0] = armed;
    downgraded.damage(downgraded.player, 1000);
    downgraded.step(emptyInput());
    expect(downgraded.progression.level).toBe(0);
    expect(downgraded.mode).toBe('secondary-help');
    expect(downgraded.acceptsEdit()).toBe(false);
    expect(downgraded.acceptsEdit(armed)).toBe(false);
    expect(downgraded.command({ type: 'edit-player', design: armed })).toBe(false);
  });
});

test('continuing after a win replays to the same run', () => {
  const make = () => {
    const world = new World([], [STARTER, STARTER], 8);
    world.fieldVisit = new FieldVisit();
    world.field.boss = true;
    world.field.cleared = false;
    return world;
  };
  const live = make();
  const modes: string[] = [];
  const steps = record(live, 30, (index) => {
    if (index === 10) {
      expect(live.mode).toBe('won');
      expect(live.command({ type: 'continue-after-win' })).toBe(true);
      expect(live.mode).not.toBe('won');
    }
    modes.push(live.mode);
  });
  expect(modes[9]).toBe('won');
  expect(steps[10].commands).toEqual([{ type: 'continue-after-win' }]);

  const replay = make();
  const replayModes: string[] = [];
  for (const step of steps) {
    replay.step(step.input, step.commands);
    replayModes.push(replay.mode);
  }
  expect(replay.bossDefeated).toBe(true);
  expect(snapshot(replay)).toEqual(snapshot(live));
  expect([replayModes[9], replayModes[10] === 'won']).toEqual(['won', false]);
});

test('edit offers match between live and replay before cancelling clears them', () => {
  const live = startBeforeUpgrade();
  const liveOffers: Record<number, TankDesign[]> = {};
  const liveRng: (typeof live.rng.state)[] = [];
  const recorded: Step[] = [];
  for (let index = 0; index < 40; index++) {
    if (index === 3) live.command({ type: 'place-upgrade', design: live.offers[0] });
    if (index === 8) live.command({ type: 'finish-upgrade' });
    if (index === 15) {
      live.command({ type: 'pause' });
      live.command({ type: 'open-edit-offers' });
    }
    if (index === 25) live.command({ type: 'cancel-edit' });
    live.step(input(index));
    liveOffers[index] = structuredClone(live.offers);
    liveRng.push(live.rng.state);
    recorded.push({ input: input(index), commands: live.lastStepCommands });
  }
  const steps = JSON.parse(JSON.stringify(recorded)) as Step[];
  expect(liveOffers[15].length).toBeGreaterThan(0);
  expect(liveOffers[24]).toEqual(liveOffers[15]);
  expect(liveOffers[25]).toEqual([]);

  const replay = startBeforeUpgrade();
  steps.forEach((step, index) => {
    replay.step(step.input, step.commands);
    expect(replay.offers).toEqual(liveOffers[index]);
    expect(replay.rng.state).toEqual(liveRng[index]);
  });
  expect(snapshot(replay)).toEqual(snapshot(live));
});

test('Back from the edit menu changes nothing and the game resumes in the state it was in', () => {
  // Back is `cancel-edit`: the edit menu opened with `pause` and `open-edit-offers`, nothing chosen.
  const world = startBeforeUpgrade();
  for (let index = 0; index < 10; index++) world.step(input(index));
  expect(world.mode).toBe('upgrade');
  world.command({ type: 'place-upgrade', design: world.offers[0] });
  world.command({ type: 'finish-upgrade' });
  for (let index = 10; index < 20; index++) world.step(input(index));
  world.player.life = 31;
  world.growth = 137;
  // Back puts back every rule value, the random generator and the unlocked parts included.
  const keep = () => ({
    ...snapshot(world),
    unlocked: [...world.unlockedParts],
    fingerprint: fingerprint(world),
    growth: world.growth,
    maxLife: world.player.maxLife,
    growthLength: world.growthLength,
    progression: structuredClone(world.progression),
  });
  const before = keep();
  world.command({ type: 'pause' });
  expect(world.mode).toBe('paused');
  world.command({ type: 'open-edit-offers' });
  expect(world.offers.length).toBeGreaterThan(0);
  world.command({ type: 'cancel-edit' });
  expect(world.offers).toEqual([]);
  expect(world.mode).toBe('playing');
  expect(keep()).toEqual(before);
  expect(world.player.design.id).toBe(before.design.id);
});

test('Back after the run went on does not rewind the random generator', () => {
  // The edit menu is left with a plain `resume` instead of Back or a choice, and play continues.
  const world = atLevelOne();
  for (let index = 0; index < 30; index++) world.step(input(index));
  world.command({ type: 'pause' });
  world.command({ type: 'open-edit-offers' });
  world.command({ type: 'resume' });
  for (let index = 30; index < 230; index++) world.step(input(index));
  const before = world.rng.state;
  const unlocked = [...world.unlockedParts];
  world.command({ type: 'cancel-edit' });
  expect(world.rng.state).toBe(before);
  expect([...world.unlockedParts]).toEqual(unlocked);
  // A new Edit then Back restores the state of that moment, not of the first Edit.
  world.command({ type: 'pause' });
  world.command({ type: 'open-edit-offers' });
  world.command({ type: 'cancel-edit' });
  expect(world.rng.state).toBe(before);
});

/** A fresh run at level 1, and a run continued at level 3 (the profile's saved tanks). */
const RUNS: [string, () => World][] = [
  ['a fresh run at level 1', atLevelOne],
  ['a run continued at level 3', () => new World([], Array(4).fill(STARTER), 9)],
];

describe('Edit then Back leaves the world exactly as it was', () => {
  for (const [name, make] of RUNS)
    test(name, () => {
      const world = make();
      const control = make();
      for (let index = 0; index < 30; index++) {
        world.step(input(index));
        control.step(input(index));
      }
      const before = {
        fingerprint: fingerprint(world),
        unlocked: [...world.unlockedParts],
        rng: world.rng.state,
        progression: structuredClone(world.progression),
      };
      world.command({ type: 'pause' });
      world.command({ type: 'open-edit-offers' });
      expect(world.offers.length).toBeGreaterThan(0);
      // The menu a player goes on to use shows the offers and the parts its level has unlocked.
      const shown = make();
      shown.getOffers();
      expect(world.rng.state).not.toBe(before.rng);
      expect([...world.unlockedParts]).toEqual([...shown.unlockedParts]);
      if (name.includes('continued'))
        expect(world.unlockedParts.length).toBeGreaterThan(before.unlocked.length);
      world.command({ type: 'cancel-edit' });
      expect(world.mode).toBe('playing');
      expect({
        fingerprint: fingerprint(world),
        unlocked: [...world.unlockedParts],
        rng: world.rng.state,
        progression: structuredClone(world.progression),
      }).toEqual(before);
      // The next waves equal the waves of a run that never opened the menu.
      for (let index = 30; index < 700; index++) {
        world.step(input(index));
        control.step(input(index));
      }
      expect(fingerprint(world)).toBe(fingerprint(control));
      expect(world.rng.state).toBe(control.rng.state);
      expect([...world.unlockedParts]).toEqual([...control.unlockedParts]);
    });
  test('Back is the same live and in a replay', () => {
    const make = RUNS[1][1];
    const live = make();
    const steps = record(live, 60, (index) => {
      if (index === 10) live.command({ type: 'pause' });
      if (index === 10) live.command({ type: 'open-edit-offers' });
      if (index === 20) live.command({ type: 'cancel-edit' });
    });
    const replay = make();
    for (const step of steps) replay.step(step.input, step.commands);
    expect(fingerprint(replay)).toBe(fingerprint(live));
    expect([...replay.unlockedParts]).toEqual([...live.unlockedParts]);
    expect(replay.rng.state).toBe(live.rng.state);
  });
  for (const [name, make] of RUNS)
    test(`committing an edit keeps what the old YES did, ${name}`, () => {
      const world = make();
      const old = make();
      // What the old YES did when it was pressed: unlock through the level and draw the offers.
      old.getOffers();
      world.command({ type: 'pause' });
      world.command({ type: 'open-edit-offers' });
      expect(world.command({ type: 'edit-player', design: armed })).toBe(true);
      // The menu closes after the save, as the browser does; that is not a Back.
      world.command({ type: 'cancel-edit' });
      expect([...world.unlockedParts]).toEqual([...old.unlockedParts]);
      expect(world.rng.state).toBe(old.rng.state);
    });
});

// The edit menu's offers follow the level's class limit like an upgrade's (#70), and Back still
// puts everything back when the offers came from the default-tank fallback.
test('Edit then Back when every continued tank is above the level limit: default offer, no extra draws, nothing changed', () => {
  const tier4 = AVATARS.find((avatar) => normalizeDesign(avatar).classId === 4)!;
  const make = () => new World([], [tier4, tier4], 9);
  const world = make(),
    control = make();
  expect(world.progression.level).toBe(1);
  expect(classLimitForLevel(1, false)).toBe(2);
  for (let index = 0; index < 30; index++) {
    world.step(input(index));
    control.step(input(index));
  }
  const before = {
    fingerprint: fingerprint(world),
    unlocked: [...world.unlockedParts],
    rng: world.rng.state,
    progression: structuredClone(world.progression),
  };
  world.command({ type: 'pause' });
  world.command({ type: 'open-edit-offers' });
  // Only the level's default tank is left, and it is within the limit.
  expect(world.offers.map((offer) => offer.classId)).toEqual([2]);
  expect(world.offers.every((offer) => offer.classId <= classLimitForLevel(1, false))).toBe(true);
  // The fallback draws nothing: only the preference draw of each class `getOffers` walks.
  for (const _ of upgradeClasses(4)) control.rng.int(1, 2);
  expect(world.rng.state).toBe(control.rng.state);
  world.command({ type: 'cancel-edit' });
  expect(world.mode).toBe('playing');
  expect({
    fingerprint: fingerprint(world),
    unlocked: [...world.unlockedParts],
    rng: world.rng.state,
    progression: structuredClone(world.progression),
  }).toEqual(before);
});

interface Frame extends Step {
  kind: 'step' | 'artwork';
}

/** What an artwork frame moves and a hit test reads, besides the rules' own state. */
function poses(world: World) {
  return {
    ...snapshot(world),
    stats: { ...world.stats },
    frames: world.stats.frames,
    age: world.player.age,
    artAge: world.player.artAge,
    enemyArt: world.field.enemies.map((enemy) => enemy.artAge),
    hitSoundTimer: world.hitSoundTimer,
  };
}

test('frames while the upgrade menu is open are in the record and replay to the same poses and hits', () => {
  const MENU_FRAMES = 40;
  const live = startBeforeUpgrade();
  // The viewport's rule: the menu predicate is read once, at frame entry.
  let menuOpen = false;
  live.onUpgradeMenuOpen = () => (menuOpen = true);
  const record: Frame[] = [];
  const livePoses: ReturnType<typeof poses>[] = [];
  let menuFrames = 0;
  for (let index = 0; index < 160; index++) {
    const artwork = menuOpen;
    if (artwork && menuFrames === 6)
      live.command({ type: 'place-upgrade', design: live.offers[0] });
    if (artwork && menuFrames === MENU_FRAMES - 1) live.command({ type: 'finish-upgrade' });
    const before = poses(live);
    if (artwork) live.artworkFrame();
    else live.step(input(index));
    record.push({ kind: live.lastFrameKind, input: input(index), commands: live.lastStepCommands });
    livePoses.push(poses(live));
    if (artwork) {
      menuFrames++;
      // No rule moved: only poses did.
      const after = poses(live);
      expect([after.rng, after.frames, after.age, after.hitSoundTimer]).toEqual([
        before.rng,
        before.frames,
        before.age,
        before.hitSoundTimer,
      ]);
      expect(after.artAge).toBe(before.artAge + 1);
      // The menu finishes after this frame; the next frame is a step again.
      if (menuFrames === MENU_FRAMES) menuOpen = false;
    }
  }
  expect(menuFrames).toBe(MENU_FRAMES);
  const kinds = record.map((frame) => frame.kind);
  expect(kinds.filter((kind) => kind === 'artwork')).toHaveLength(MENU_FRAMES);
  expect(kinds.indexOf('artwork')).toBe(1);
  expect(record.filter((frame) => frame.commands.length).map((frame) => frame.commands)).toEqual([
    [{ type: 'place-upgrade', design: live.progression.history[1] }],
    [{ type: 'finish-upgrade' }],
  ]);
  expect(record[1 + 6].kind).toBe('artwork');
  expect(record[1 + 6].commands[0].type).toBe('place-upgrade');
  expect(record[1 + MENU_FRAMES - 1].commands).toEqual([{ type: 'finish-upgrade' }]);
  expect(record[1 + MENU_FRAMES].kind).toBe('step');

  // The record is data: it goes through JSON, and replay needs no menu at all.
  const frames = JSON.parse(JSON.stringify(record)) as Frame[];
  const replay = startBeforeUpgrade();
  frames.forEach((frame, index) => {
    if (frame.kind === 'artwork') replay.artworkFrame(frame.commands);
    else replay.step(frame.input, frame.commands);
    expect(replay.lastFrameKind).toBe(frame.kind);
    expect(replay.lastStepCommands).toEqual(frame.commands);
    expect(poses(replay)).toEqual(livePoses[index]);
  });
  expect(replay.player.artAge).toBe(live.player.artAge);
  // Hits after the menu closed are the same live and replayed.
  expect(replay.player.life).toBe(live.player.life);
  expect(replay.field.enemies.map((enemy) => enemy.life)).toEqual(
    live.field.enemies.map((enemy) => enemy.life),
  );
  expect(replay.stats).toEqual(live.stats);
});

// A collision whose result depends on the artwork phase: a life bubble at the edge of the
// upgraded avatar is touched only when the avatar's animated parts have moved there. The pose is
// part of the recorded state, so the frames the menu ran decide on which step it is touched.
const MENU_FRAMES = 40;
const BUBBLE = { x: -6, y: -21 };

/** Where the avatar's animated parts stand, as a hit test sees them. */
function avatarPose(world: World) {
  return world.player.design.parts
    .filter((part) => world.poses.art.hasPartTimeline(part.type))
    .map((part) => world.poses.partClip(world.player, part).frame);
}

function menuScenario() {
  const world = startBeforeUpgrade();
  world.field.enemies = [];
  return world;
}

/** The bubble waits, still, at the avatar's edge, from the first step after the menu closes. */
function placeBubble(world: World) {
  spawnPickups(
    world,
    { x: world.player.x + BUBBLE.x, y: world.player.y + BUBBLE.y },
    1,
    world.pickups,
  );
  const bubble = world.pickups.at(-1)!;
  bubble.scattering = false;
  bubble.vx = bubble.vy = 0;
}

function frameState(world: World) {
  return {
    ...poses(world),
    collected: world.stats.collected,
    life: world.player.life,
    avatar: avatarPose(world),
  };
}

test('a hit after the upgrade menu depends on the artwork frames the menu ran, in live and in replay', () => {
  const live = menuScenario();
  let menuOpen = false;
  live.onUpgradeMenuOpen = () => (menuOpen = true);
  const record: Frame[] = [];
  const liveStates: ReturnType<typeof frameState>[] = [];
  let menuFrames = 0,
    bubbleAt = -1;
  for (let index = 0; index < 1 + MENU_FRAMES + 8; index++) {
    const artwork = menuOpen;
    if (artwork && menuFrames === 6)
      live.command({ type: 'place-upgrade', design: live.offers[0] });
    if (artwork && menuFrames === MENU_FRAMES - 1) live.command({ type: 'finish-upgrade' });
    if (index === 1 + MENU_FRAMES) placeBubble(live);
    if (artwork) live.artworkFrame();
    else live.step(emptyInput()); // The avatar stands still, so only its parts move.
    record.push({ kind: live.lastFrameKind, input: emptyInput(), commands: live.lastStepCommands });
    liveStates.push(frameState(live));
    if (live.stats.collected && bubbleAt < 0) bubbleAt = index;
    if (artwork && ++menuFrames === MENU_FRAMES) menuOpen = false;
  }
  expect(menuFrames).toBe(MENU_FRAMES);
  expect(record.filter((frame) => frame.kind === 'artwork')).toHaveLength(MENU_FRAMES);
  // The post-menu hit: the first step after the menu touches the bubble.
  expect(bubbleAt).toBe(1 + MENU_FRAMES);
  expect(live.stats.collected).toBe(1);

  const frames = JSON.parse(JSON.stringify(record)) as Frame[];
  const play = (omit = -1) => {
    const replay = menuScenario();
    const states: ReturnType<typeof frameState>[] = [];
    let hitAt = -1;
    frames.forEach((frame, index) => {
      if (index === 1 + MENU_FRAMES) placeBubble(replay);
      if (index === omit) return;
      if (frame.kind === 'artwork') replay.artworkFrame(frame.commands);
      else replay.step(frame.input, frame.commands);
      states.push(frameState(replay));
      if (replay.stats.collected && hitAt < 0) hitAt = index;
    });
    return { replay, states, hitAt };
  };
  // Through step and artworkFrame, every frame matches: rules, poses and the hit.
  const same = play();
  expect(same.states).toEqual(liveStates);
  expect(same.hitAt).toBe(bubbleAt);

  // One artwork frame fewer (the omitted frame carries no command): the avatar's parts stand
  // elsewhere when the first step runs, so the bubble is touched a step later.
  const omit = 1 + 20;
  expect(frames[omit].kind).toBe('artwork');
  expect(frames[omit].commands).toEqual([]);
  const fewer = play(omit);
  expect(fewer.hitAt).toBe(bubbleAt + 1);
  expect(fewer.replay.stats.collected).toBe(1);
  expect(fewer.replay.player.artAge).toBe(live.player.artAge - 1);
  expect(fewer.states.at(-1)!.avatar).not.toEqual(liveStates.at(-1)!.avatar);
});

test('an artwork frame takes the pending commands and defers any issued inside it', () => {
  const { world } = start();
  world.command({ type: 'cycle-lock' });
  world.artworkFrame();
  expect([world.lastFrameKind, world.lastStepCommands]).toEqual([
    'artwork',
    [{ type: 'cycle-lock' }],
  ]);
  world.artworkFrame([{ type: 'cycle-lock' }]);
  expect(world.lastStepCommands).toEqual([{ type: 'cycle-lock' }]);
  world.step(emptyInput());
  expect([world.lastFrameKind, world.lastStepCommands]).toEqual(['step', []]);
});

test('a command issued during the artwork pass takes effect after it and is filed under the next frame once', () => {
  const { world } = start();
  let issued = 0;
  const modes: string[] = [];
  // Stand in for a callback that runs inside the pass of an artwork frame (only the first time).
  const advance = world.pickupDisplays.advanceArtwork.bind(world.pickupDisplays);
  world.pickupDisplays.advanceArtwork = () => {
    advance();
    if (issued++) return;
    world.command({ type: 'pause' });
    modes.push(world.mode);
  };
  const before = world.mode;
  world.artworkFrame();
  expect(issued).toBe(1);
  // Not applied while the pass ran, and not filed under this frame.
  expect(modes).toEqual([before]);
  expect(world.lastStepCommands).toEqual([]);
  // Applied once the frame ended.
  expect(world.mode).toBe('paused');
  world.artworkFrame();
  expect(world.lastStepCommands).toEqual([{ type: 'pause' }]);
  world.artworkFrame();
  expect(world.lastStepCommands).toEqual([]);
});

test('a command a step carries is not repeated by the artwork frame after it', () => {
  const { world } = start();
  world.command({ type: 'pause' });
  world.step(emptyInput());
  world.artworkFrame();
  expect(world.lastStepCommands).toEqual([]);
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
