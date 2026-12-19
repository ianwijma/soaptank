import { describe, expect, test } from 'bun:test';
import type { WorldCommand } from '../src/game/core/commands';
import { PLAYER_MAX_LEVEL } from '../src/game/core/tiers';
import type { InputFrame } from '../src/game/core/types';
import { ENEMIES, STARTER } from '../src/game/data/catalog';
import { unlockLevel } from '../src/game/simulation/dev-cheats';
import { World, emptyInput } from '../src/game/simulation/world';

/** A world one field out, so that it holds enemies. */
function start(devTools = true) {
  const world = new World([], [], 7);
  world.devTools = devTools;
  world.jump({ x: 1, y: 0 });
  for (let i = 0; i < 300 && world.mode === 'transit'; i++) world.step(emptyInput());
  return world;
}
const run = (world: World, steps: number, input: Partial<InputFrame> = {}) => {
  for (let i = 0; i < steps; i++) world.step({ ...emptyInput(), ...input });
};

const everyCommand: readonly WorldCommand[] = [
  { type: 'dev-invisible', on: true },
  { type: 'dev-invulnerable', on: true },
  { type: 'dev-enemy-fire', on: false },
  { type: 'dev-heal' },
  { type: 'dev-growth', amount: 5 },
  { type: 'dev-rank-up' },
  { type: 'dev-unlock-all', on: true },
  { type: 'dev-kill-self' },
  { type: 'dev-teleport', depth: 3 },
  { type: 'dev-pull-bubbles' },
  { type: 'dev-clear-field' },
  { type: 'dev-spawn-enemy', count: 2 },
];

describe('without devTools every cheat is refused', () => {
  for (const command of everyCommand)
    test(command.type, () => {
      const world = start(false);
      const before = JSON.stringify([
        world.growth,
        world.player.life,
        world.invulnerable,
        world.enemyFire,
        world.devInvisible,
        world.devUnlockAll,
        world.mapPosition,
        world.field.enemies.length,
      ]);
      expect(world.command(command)).toBe(false);
      expect(world.cheatsUsed.size).toBe(0);
      expect(
        JSON.stringify([
          world.growth,
          world.player.life,
          world.invulnerable,
          world.enemyFire,
          world.devInvisible,
          world.devUnlockAll,
          world.mapPosition,
          world.field.enemies.length,
        ]),
      ).toBe(before);
      expect(world.transit).toBeNull();
    });
});

describe('with devTools', () => {
  test('accepted commands are noted in cheatsUsed', () => {
    const world = start();
    expect(world.command({ type: 'dev-heal' })).toBe(true);
    expect(world.command({ type: 'dev-invulnerable', on: true })).toBe(true);
    expect([...world.cheatsUsed].sort()).toEqual(['dev-heal', 'dev-invulnerable']);
  });

  test('invulnerable and enemy fire apply outside the arena; the arena commands still refuse', () => {
    const world = start();
    world.command({ type: 'dev-invulnerable', on: true });
    world.command({ type: 'dev-enemy-fire', on: false });
    expect(world.invulnerable).toBe(true);
    expect(world.enemyFire).toBe(false);
    world.damage(world.player, 5);
    expect(world.player.life).toBe(world.player.maxLife);
    expect(world.command({ type: 'arena-invulnerable', on: false })).toBe(false);
  });

  test('heal fills the player', () => {
    const world = start();
    world.player.life = 1;
    world.command({ type: 'dev-heal' });
    expect(world.player.life).toBe(world.player.maxLife);
  });

  test('growth adds, removes and clamps to the bar', () => {
    const world = start();
    world.command({ type: 'dev-growth', amount: 10 });
    expect(world.growth).toBe(10);
    world.command({ type: 'dev-growth', amount: -4 });
    expect(world.growth).toBe(6);
    world.command({ type: 'dev-growth', amount: -100 });
    expect(world.growth).toBe(0);
    world.command({ type: 'dev-growth', amount: 1e9 });
    expect(world.growth).toBe(world.growthLength);
    expect(world.command({ type: 'dev-growth', amount: Number.NaN })).toBe(false);
  });

  test('rank-up fills the bar and the next step levels up; refused at the top level', () => {
    const world = start();
    const level = world.progression.level;
    expect(world.command({ type: 'dev-rank-up' })).toBe(true);
    expect(world.growth).toBe(world.growthLength);
    run(world, 1);
    expect(world.progression.level).toBe(level + 1);
    world.progression.level = PLAYER_MAX_LEVEL;
    expect(world.command({ type: 'dev-rank-up' })).toBe(false);
  });

  test('unlock-all lifts the class limit and the level the unlock checks judge by', () => {
    const world = start();
    expect(unlockLevel(world)).toBe(world.progression.level);
    const offersBefore = world.usableOffers().length;
    world.command({ type: 'dev-unlock-all', on: true });
    expect(unlockLevel(world)).toBe(PLAYER_MAX_LEVEL);
    expect(world.usableOffers().length).toBeGreaterThan(offersBefore);
    const tier8 = world.usableOffers().find((found) => found.tank.classId === 8)?.tank;
    expect(tier8).toBeDefined();
    expect(world.acceptsEdit(tier8)).toBe(true);
    world.command({ type: 'dev-unlock-all', on: false });
    expect(world.acceptsEdit(tier8)).toBe(false);
  });

  test('kill-self takes the normal death path', () => {
    const world = start();
    // At level 0 the tank is thrown back with full health and a half-full bar.
    expect(world.progression.level).toBe(0);
    expect(world.command({ type: 'dev-kill-self' })).toBe(true);
    expect(world.player.life).toBe(world.player.maxLife);
    expect(world.growth).toBe(Math.floor(world.growthLength / 2));
    // A tank above level 0 goes down a level at the next step.
    const higher = new World([], [STARTER, STARTER], 7);
    higher.devTools = true;
    expect(higher.progression.level).toBe(1);
    higher.command({ type: 'dev-kill-self' });
    expect(higher.player.life).toBe(0);
    run(higher, 1);
    expect(higher.progression.level).toBe(0);
    expect(higher.player.life).toBeGreaterThan(0);
  });

  test('pull-bubbles makes every bubble of the field come to the player', () => {
    const world = start();
    world.command({ type: 'dev-clear-field' });
    run(world, 1);
    const pickups = world.runtimeFor(world.currentWrapper).pickups;
    expect(pickups.length).toBeGreaterThan(0);
    world.command({ type: 'dev-pull-bubbles' });
    expect(pickups.every((pickup) => pickup.forced && !pickup.scattering)).toBe(true);
  });

  test('clear-field kills every enemy of the field', () => {
    const world = start();
    const enemies = [...world.field.enemies];
    expect(enemies.length).toBeGreaterThan(0);
    world.command({ type: 'dev-clear-field' });
    expect(enemies.every((enemy) => enemy.dead)).toBe(true);
  });

  test('spawn-enemy adds enemies of the field kinds inside it, and refuses a bad count', () => {
    const world = start();
    const kinds = new Set(world.field.enemies.map((enemy) => enemy.design.id));
    const before = world.field.enemies.length;
    expect(world.command({ type: 'dev-spawn-enemy', count: 0 })).toBe(false);
    expect(world.command({ type: 'dev-spawn-enemy', count: 21 })).toBe(false);
    expect(world.command({ type: 'dev-spawn-enemy', count: 5 })).toBe(true);
    const added = world.field.enemies.slice(before);
    expect(added).toHaveLength(5);
    for (const enemy of added) {
      expect(kinds.has(enemy.design.id)).toBe(true);
      expect(Math.hypot(enemy.x, enemy.y)).toBeLessThan(500);
    }
  });

  test('teleport crosses into field (depth, 0) by the normal crossing, leaving no stray link', () => {
    const world = start();
    const links = world.connections.size;
    expect(world.command({ type: 'dev-teleport', depth: 4 })).toBe(true);
    expect(world.transit).not.toBeNull();
    for (let i = 0; i < 400 && world.transit; i++) world.step(emptyInput());
    expect(world.transit).toBeNull();
    expect(world.mapPosition).toEqual({ col: 4, row: 0 });
    expect(world.connections.size).toBe(links + 0);
    expect(world.command({ type: 'dev-teleport', depth: -1 })).toBe(false);
    expect(world.command({ type: 'dev-teleport', depth: 1.5 })).toBe(false);
  });

  test('invisible: no enemy weapon or behavior targets the player', () => {
    const world = start();
    // The field's own enemies may carry no weapon: add one that aims and one that follows.
    for (const type of [4001, 6001])
      world.spawnEnemy(
        ENEMIES.find((enemy) => enemy.parts.some((part) => part.type === type))!,
        { x: 100, y: 100 },
        world.currentWrapper,
      );
    run(world, 5);
    const targeted = () =>
      world.field.enemies
        .flatMap((enemy) => enemy.guns)
        .filter(
          (g) => g.targeting?.target === world.player || g.behaviorTarget?.target === world.player,
        );
    expect(targeted().length).toBeGreaterThan(0);
    world.command({ type: 'dev-invisible', on: true });
    expect(targeted()).toHaveLength(0);
    run(world, 120);
    expect(targeted()).toHaveLength(0);
    world.command({ type: 'dev-invisible', on: false });
    run(world, 5);
    expect(targeted().length).toBeGreaterThan(0);
  });
});

describe('a recorded cheat replays', () => {
  test('the same commands give the same run', () => {
    const script: Record<number, WorldCommand[]> = {
      3: [{ type: 'dev-invisible', on: true }],
      10: [{ type: 'dev-spawn-enemy', count: 4 }],
      20: [{ type: 'dev-growth', amount: 7 }, { type: 'dev-heal' }],
      40: [{ type: 'dev-clear-field' }],
      60: [{ type: 'dev-teleport', depth: 2 }],
    };
    const live = start();
    const record: { commands: readonly WorldCommand[] }[] = [];
    for (let i = 0; i < 400; i++) {
      for (const command of script[i] ?? []) live.command(command);
      live.step(emptyInput());
      record.push({ commands: JSON.parse(JSON.stringify(live.lastStepCommands)) });
    }
    const replay = start();
    for (const frame of record) replay.step(emptyInput(), frame.commands);
    expect(replay.rng.state).toBe(live.rng.state);
    expect(replay.mapPosition).toEqual(live.mapPosition);
    expect(replay.growth).toBe(live.growth);
    expect([...replay.cheatsUsed]).toEqual([...live.cheatsUsed]);
    expect(replay.field.enemies.map(({ x, y }) => ({ x, y }))).toEqual(
      live.field.enemies.map(({ x, y }) => ({ x, y })),
    );
  });
});
