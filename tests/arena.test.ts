import { describe, expect, test } from 'bun:test';
import type { WorldCommand } from '../src/game/core/commands';
import { arenaPlace } from '../src/game/core/arena-setup';
import { FIELD_RADIUS } from '../src/game/core/constants';
import { length } from '../src/game/core/math';
import { movementFrom } from '../src/game/core/movement';
import type { InputFrame } from '../src/game/core/types';
import { AVATARS, BOSSES, ENEMIES, STARTER, tankRadius } from '../src/game/data/catalog';
import { RunKeeper, createRunSaves } from '../src/game/services/run-saves';
import type { RunStore } from '../src/game/services/run-store';
import {
  arenaEnemy,
  arenaLibraryEnemies,
  arenaReadout,
  arenaSpawnPoint,
  fitsInField,
} from '../src/game/simulation/arena';
import { captureCheckpoint } from '../src/game/simulation/checkpoint';
import { playStats, playerHandling } from '../src/game/simulation/play-stats';
import { World, emptyInput } from '../src/game/simulation/world';
import { decodeRecording, encodeRecording } from '../tools/recorded-runs/codec';
import type { RunConfig } from '../tools/recorded-runs/recording';
import { recordRun, replayRun, type Driver } from '../tools/recorded-runs/run';

const arena = (history = [STARTER], seed = 5) =>
  new World([], history, seed, undefined, undefined, undefined, undefined, false, true);

function run(world: World, steps: number, input: Partial<InputFrame> = {}) {
  for (let i = 0; i < steps; i++) world.step({ ...emptyInput(), ...input });
}
/** Aims and fires at a point of the field from where the player stands. */
const fireAt = (world: World, x: number, y: number): Partial<InputFrame> => ({
  fire: true,
  aim: { x: 275 + x - world.player.x, y: 225 + y - world.player.y },
});

describe('the arena has one field and no waves, upgrades or game over', () => {
  test('driving far past the edge for a long time brings no field, enemy or win', () => {
    const world = arena();
    run(world, 600, movementFrom({ right: true }));
    expect(Math.hypot(world.player.x, world.player.y)).toBeGreaterThan(FIELD_RADIUS * 3);
    run(world, 600, movementFrom({ down: true }));
    expect(world.mode).toBe('playing');
    expect(world.transit).toBeNull();
    expect(world.fields.size).toBe(1);
    expect(world.mapPosition).toEqual({ col: 0, row: 0 });
    expect(world.field.enemies).toEqual([]);
    expect(world.stats.visited).toBe(0);
  });

  test('a full growth bar offers no upgrade, and no edit is accepted', () => {
    const world = arena();
    world.growth = world.growthLength * 3;
    run(world, 100);
    expect(world.mode).toBe('playing');
    expect(world.progression.level).toBe(0);
    expect(world.offers).toEqual([]);
    expect(world.canEdit).toBe(false);
    world.command({ type: 'pause' });
    expect(world.command({ type: 'open-edit-offers' })).toBe(false);
    expect(world.command({ type: 'edit-player', design: STARTER })).toBe(false);
  });

  test.each([
    ['at level 0', [STARTER]],
    ['above level 0', [STARTER, AVATARS.find((tank) => tank.classId === 2)!]],
  ])('zero health %s respawns the tank in the middle of the field', (_, history) => {
    const world = arena(history);
    const { design } = world.player;
    run(world, 120, movementFrom({ right: true, down: true }));
    const level = world.progression.level;
    expect(Math.hypot(world.player.x, world.player.y)).toBeGreaterThan(FIELD_RADIUS);
    world.damage(world.player, 100000);
    const { player } = world;
    expect([player.life, player.velocity]).toEqual([player.maxLife, { x: 0, y: 0 }]);
    // The display keeps positions to a twentieth of a pixel.
    expect(Math.hypot(player.x, player.y)).toBeLessThan(0.1);
    run(world, 1);
    expect(world.actorParents.point(player, world.currentWrapper)).toEqual({
      x: player.x,
      y: player.y,
    });
    expect(player.design).toBe(design);
    expect(world.progression.level).toBe(level);
    expect([world.mode, world.transit, world.fields.size]).toEqual(['playing', null, 1]);
    run(world, 4, movementFrom({ right: true }));
    expect(player.x).toBeGreaterThan(1);
  });

  test('killing every enemy awards nothing', () => {
    const world = arena();
    const awards: string[] = [];
    world.onAchievement = (name) => awards.push(name);
    world.command({ type: 'arena-spawn-enemy', id: ENEMIES[0].id, at: { x: 150, y: 0 } });
    run(world, 2);
    world.damage(world.field.enemies[0], 100000);
    world.stats.sumo = 50;
    run(world, 5);
    expect(world.field.enemies).toEqual([]);
    expect(world.stats.kills).toBe(1);
    expect(awards).toEqual([]);
  });

  test('an apocalypse shot cannot collapse the field', () => {
    const world = arena();
    world.beginCollapse(0);
    run(world, 5);
    expect([world.mode, world.collapse, world.field.destroyed]).toEqual([
      'playing',
      null,
      undefined,
    ]);
  });

  test('an arena is never captured into a run save', () => {
    expect(captureCheckpoint(arena())).toEqual({ safe: false, reason: 'arena' });
  });

  test('an arena has no save moments and never writes a run save', async () => {
    const calls: string[] = [];
    const store: RunStore = {
      write: async () => calls.push('write') > 0,
      read: async () => ({ status: 'none' }),
      remove: async () => calls.push('remove') > 0,
      expire: async () => false,
    };
    const world = arena();
    const keeper = new RunKeeper(world, 2, 'profile-a', createRunSaves(store));
    expect(world.saveDue).toBe(false);
    for (let i = 0; i < 5; i++) {
      run(world, 1);
      keeper.takeDue();
    }
    world.command({ type: 'pause' });
    expect(world.saveDue).toBe(false);
    // Even a keeper that is wrongly made for it writes nothing, also when the tab is left.
    keeper.takeDue();
    keeper.leave();
    keeper.tabExit();
    world.saveDue = true;
    keeper.takeDue();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toEqual([]);
  });
});

describe('the arena commands', () => {
  test('spawn a chosen built-in enemy, which plays by the usual rules', () => {
    const world = arena();
    const design = ENEMIES[0];
    const at = { x: 150, y: -40 };
    expect(world.command({ type: 'arena-spawn-enemy', id: design.id, at })).toBe(true);
    const [enemy] = world.field.enemies;
    expect([enemy.design.id, enemy.side, enemy.x, enemy.y]).toEqual([design.id, 'enemy', 150, -40]);
    run(world, 30);
    expect([enemy.x, enemy.y]).not.toEqual([150, -40]);
    expect(world.command({ type: 'arena-spawn-enemy', id: 'nobody', at })).toBe(false);
    expect(world.field.enemies).toHaveLength(1);
  });

  test('spawn an enemy-role tank of the library, and never a player tank or a stranger', () => {
    const mine = { ...ENEMIES[0], id: 'L10000001', name: 'Mine' };
    const driven = { ...AVATARS[0], id: 'L10000002', name: 'Driven' };
    const world = new World(
      [mine, driven],
      [STARTER],
      5,
      undefined,
      undefined,
      undefined,
      undefined,
      false,
      true,
    );
    const at = { x: 150, y: -40 };
    expect(arenaLibraryEnemies([mine, driven, ENEMIES[0]]).map((design) => design.id)).toEqual([
      mine.id,
    ]);
    expect(world.command({ type: 'arena-spawn-enemy', id: mine.id, at })).toBe(true);
    const [enemy] = world.field.enemies;
    expect([enemy.design.id, enemy.side, enemy.x, enemy.y]).toEqual([mine.id, 'enemy', 150, -40]);
    run(world, 30);
    expect([enemy.x, enemy.y]).not.toEqual([150, -40]);
    // A player tank of the library is not an opponent, and neither is an unknown id.
    expect(world.command({ type: 'arena-spawn-enemy', id: driven.id, at })).toBe(false);
    expect(world.command({ type: 'arena-spawn-enemy', id: 'L1', at })).toBe(false);
    expect(world.field.enemies).toHaveLength(1);
  });

  test('a library tank with a shared id is listed once, and a large one is placed nearer', () => {
    const first = { ...ENEMIES[0], id: 'L10000001', name: 'First' };
    const second = { ...ENEMIES[1], id: 'L10000001', name: 'Second' };
    expect(arenaLibraryEnemies([first, second]).map((design) => design.name)).toEqual(['First']);
    expect(arenaEnemy(first.id, [first, second])?.name).toBe('First');

    const big = { ...BOSSES[0], id: 'L10000003', avatar: false };
    const player = { x: 0, y: 0 };
    // It does not fit at the usual distance, so the point moves in until it does.
    expect(fitsInField(big, arenaPlace(player, 200), 1)).toBe(false);
    const at = arenaSpawnPoint(big, player, 1, 200)!;
    expect(length(at)).toBeLessThan(200);
    expect(fitsInField(big, at, 1)).toBe(true);
    const world = new World(
      [big],
      [STARTER],
      5,
      undefined,
      undefined,
      undefined,
      undefined,
      false,
      true,
    );
    expect(world.command({ type: 'arena-spawn-enemy', id: big.id, at })).toBe(true);
    // A small one keeps the usual place; one that fits nowhere has none.
    expect(arenaSpawnPoint(ENEMIES[0], player, 1, 200)).toEqual(arenaPlace(player, 200));
    expect(arenaSpawnPoint(big, player, 0.01, 200)).toBeNull();
  });

  test('an enemy is spawned only inside the field, where it does not die at once', () => {
    for (const design of ENEMIES) {
      const limit = FIELD_RADIUS - tankRadius(design) / 2 - playStats(design).speed;
      const world = arena();
      const spawn = (x: number, y: number) =>
        world.command({ type: 'arena-spawn-enemy', id: design.id, at: { x, y } });
      expect(spawn(limit + 0.01, 0), design.id).toBe(false);
      expect(spawn(0, -FIELD_RADIUS * 2), design.id).toBe(false);
      expect(world.field.enemies).toEqual([]);
      // At the very edge, facing out: it is still alive after its first move.
      expect(spawn(limit - 0.01, 0), design.id).toBe(true);
      run(world, 1);
      expect([world.stats.kills, world.stats.sumo], design.id).toEqual([0, 0]);
    }
  });

  test('an arena run records the option and replays as an arena', () => {
    const config: RunConfig = {
      seed: 5,
      localTanks: [],
      history: [],
      secondaryHelpSeen: false,
      arena: true,
    };
    const driver: Driver = (world, frame) => {
      if (frame === 0) {
        world.command({ type: 'arena-spawn-enemy', id: ENEMIES[0].id, at: { x: 150, y: 0 } });
        world.command({ type: 'arena-damage-target', at: { x: -120, y: 0 } });
      }
      return frame < 120 ? { ...emptyInput(), ...movementFrom({ right: true }) } : 'stop';
    };
    const text = encodeRecording(recordRun(config, driver, { maxFrames: 200 }));
    const read = decodeRecording(text);
    expect(read.config.arena).toBe(true);
    expect(replayRun(read)).toEqual({ ok: true, frames: 120 });
    // The same frames in a normal world would be another run, which the option prevents.
    expect(replayRun({ ...read, config: { ...read.config, arena: undefined } }).ok).toBe(false);
    expect(() => decodeRecording(text.replace('"arena":true', '"arena":false'))).toThrow(
      'the config.arena must be true',
    );
  });

  test('the damage target takes hits, counts each and the total, and never moves or dies', () => {
    const world = arena();
    world.command({ type: 'arena-damage-target', at: { x: 120, y: 0 } });
    const target = world.practiceTarget!.tank;
    const { life } = target;
    expect(arenaReadout(world).target).toEqual({ hits: 0, last: 0, total: 0, perSecond: 0 });
    world.damage(target, 3);
    expect(arenaReadout(world).target).toEqual({ hits: 1, last: 3, total: 3, perSecond: 3 });
    world.damage(target, 100000);
    expect(arenaReadout(world).target).toEqual({
      hits: 2,
      last: 100000,
      total: 100003,
      perSecond: 100003,
    });
    world.damage(target, 0);
    expect(arenaReadout(world).target!.hits).toBe(2);
    target.velocity = { x: 40, y: 40 };
    run(world, 200);
    expect([target.x, target.y, target.life, target.dead]).toEqual([120, 0, life, false]);
    expect(world.field.enemies).toEqual([target]);
    expect(world.stats.kills).toBe(0);
  });

  test('damage a second is what the last 50 steps did, and ages out by steps', () => {
    const world = arena();
    world.command({ type: 'arena-damage-target', at: { x: 120, y: 0 } });
    const target = world.practiceTarget!.tank;
    const perSecond = () => arenaReadout(world).target!.perSecond;
    world.damage(target, 3);
    run(world, 10);
    world.damage(target, 4);
    expect(perSecond()).toBe(7);
    // The first hit was 50 steps ago once 50 steps passed since it: it no longer counts.
    run(world, 39);
    expect(perSecond()).toBe(7);
    run(world, 1);
    expect(perSecond()).toBe(4);
    run(world, 9);
    expect(perSecond()).toBe(4);
    run(world, 1);
    expect(perSecond()).toBe(0);
    // The total and the hit count keep everything.
    expect(arenaReadout(world).target).toMatchObject({ hits: 2, total: 7 });
    // Many hits in one second add up, and the list of recent hits stays short.
    for (let i = 0; i < 400; i++) {
      world.damage(target, 1);
      if (i === 399) expect(perSecond()).toBe(50);
      run(world, 1);
    }
    expect(world.practiceTarget!.recent.length).toBeLessThanOrEqual(50);
  });

  test("the player's own shots hit the target", () => {
    const world = arena();
    world.command({ type: 'arena-damage-target', at: { x: 120, y: 0 } });
    for (let i = 0; i < 200; i++) run(world, 1, fireAt(world, 120, 0));
    const { hits, last, total } = arenaReadout(world).target!;
    expect(hits).toBeGreaterThan(5);
    expect(last).toBeGreaterThan(0);
    expect(total).toBeGreaterThanOrEqual(hits);
  });

  test('placing the target again replaces it, and null removes it without a kill', () => {
    const world = arena();
    world.command({ type: 'arena-damage-target', at: { x: 120, y: 0 } });
    const first = world.practiceTarget!.tank;
    world.damage(first, 5);
    world.command({ type: 'arena-damage-target', at: { x: -120, y: 0 } });
    expect(first.dead).toBe(true);
    expect(world.field.enemies).toEqual([world.practiceTarget!.tank]);
    expect(arenaReadout(world).target).toEqual({ hits: 0, last: 0, total: 0, perSecond: 0 });
    run(world, 10);
    world.command({ type: 'arena-damage-target', at: null });
    run(world, 10);
    expect([world.practiceTarget, world.field.enemies.length]).toEqual([null, 0]);
    expect([world.stats.kills, world.runtimeFor(world.field).pickups.length]).toEqual([0, 0]);
  });

  test('enemy fire off makes no enemy shot, and the player still shoots', () => {
    /** Enemy shots made in 300 steps by `id` near the player, with fire on or off. */
    const shots = (id: string, on: boolean) => {
      const world = arena();
      world.command({ type: 'arena-enemy-fire', on });
      world.command({ type: 'arena-spawn-enemy', id, at: { x: 120, y: 0 } });
      world.command({ type: 'arena-invulnerable', on: true });
      run(world, 300, fireAt(world, 120, 0));
      return {
        enemy: world.stats.enemyShots,
        player: world.stats.shots,
        inFlight: world.bullets.some((b) => b.enemy),
      };
    };
    const shooter = ENEMIES.find((design) => shots(design.id, true).enemy > 0)!;
    expect(shooter).toBeDefined();
    const [on, off] = [shots(shooter.id, true), shots(shooter.id, false)];
    expect(on.enemy).toBeGreaterThan(0);
    expect(off.enemy).toBe(0);
    expect(off.inFlight).toBe(false);
    // The player's own shots are not touched.
    expect(off.player).toBeGreaterThan(0);
    expect(arenaReadout(arena()).enemyFire).toBe(true);
    const world = arena();
    world.command({ type: 'arena-enemy-fire', on: false });
    expect(arenaReadout(world).enemyFire).toBe(false);
    world.command({ type: 'arena-enemy-fire', on: true });
    expect(arenaReadout(world).enemyFire).toBe(true);
  });

  test('enemy fire off also stops the sapper and the turret, which are marked as enemy shots late', () => {
    const base = ENEMIES.find((design) => design.parts.some((part) => part.type === 4001))!;
    for (const type of [4012, 4032]) {
      const design = {
        ...base,
        id: 'L10000009',
        name: 'Special shooter',
        parts: base.parts.map((part) => (part.type === 4001 ? { ...part, type } : part)),
      };
      const shots = (on: boolean) => {
        const world = new World(
          [design],
          [STARTER],
          5,
          undefined,
          undefined,
          undefined,
          undefined,
          false,
          true,
        );
        world.command({ type: 'arena-enemy-fire', on });
        world.command({ type: 'arena-spawn-enemy', id: design.id, at: { x: 120, y: 0 } });
        world.command({ type: 'arena-invulnerable', on: true });
        run(world, 300);
        return [world.stats.enemyShots, world.bullets.filter((bullet) => bullet.enemy).length];
      };
      expect(shots(true)[0], String(type)).toBeGreaterThan(0);
      expect(shots(false), String(type)).toEqual([0, 0]);
    }
  });

  test('invulnerable takes no damage until it is switched off', () => {
    const world = arena();
    const { maxLife } = world.player;
    world.command({ type: 'arena-invulnerable', on: true });
    world.damage(world.player, 10);
    world.damage(world.player, 100000);
    expect(world.player.life).toBe(maxLife);
    expect(arenaReadout(world).invulnerable).toBe(true);
    world.command({ type: 'arena-invulnerable', on: false });
    world.damage(world.player, 10);
    expect(world.player.life).toBe(maxLife - 10);
  });

  test('the readout gives the speed now and the handling of the build', () => {
    const world = arena();
    expect(arenaReadout(world).speed).toBe(0);
    run(world, 4, movementFrom({ right: true }));
    expect(arenaReadout(world).speed).toBeCloseTo(2.4, 10);
    expect(arenaReadout(world).handling).toEqual(playerHandling(world.player.design));
  });

  test('the readout gives the turn rate the hull has at top speed, or none if it faces the aim', () => {
    for (const classId of [1, 2, 3])
      expect(
        arenaReadout(arena([AVATARS.find((t) => t.classId === classId)!])).turnRate,
      ).toBeNull();
    for (const classId of [4, 5, 6]) {
      const world = arena([AVATARS.find((tank) => tank.classId === classId)!]);
      const { turnRate } = arenaReadout(world);
      // Up to top speed, then the aim is turned away so the hull is still turning.
      run(world, 15, movementFrom({ right: true }));
      world.player.rotation = 90;
      run(world, 1, movementFrom({ right: true }));
      expect(90 - world.player.rotation).toBeCloseTo(turnRate!, 8);
    }
  });

  test('the same commands and input give the same run, and a recording can hold them', () => {
    const commands: WorldCommand[][] = [
      [
        { type: 'arena-spawn-enemy', id: ENEMIES[0].id, at: { x: 150, y: 0 } },
        { type: 'arena-damage-target', at: { x: -120, y: 0 } },
        { type: 'arena-invulnerable', on: true },
        { type: 'arena-enemy-fire', on: false },
      ],
      [{ type: 'arena-damage-target', at: null }],
    ];
    const live = arena();
    for (const command of commands[0]) live.command(command);
    run(live, 50);
    for (const command of commands[1]) live.command(command);
    run(live, 1);
    const replay = arena();
    replay.step(emptyInput(), commands[0]);
    run(replay, 49);
    replay.step(emptyInput(), commands[1]);
    expect(replay.rng.state).toBe(live.rng.state);
    expect(replay.field.enemies.map((t) => [t.x, t.y, t.life])).toEqual(
      live.field.enemies.map((t) => [t.x, t.y, t.life]),
    );
    const config = { seed: 5, localTanks: [], history: [], secondaryHelpSeen: false };
    const frames = commands.map((list) => ({
      kind: 'step' as const,
      input: emptyInput(),
      commands: list,
    }));
    const text = encodeRecording({ config, frames, fingerprints: [] });
    expect(decodeRecording(text).frames).toEqual(frames);
    expect(() => decodeRecording(text.replace('"on":true', '"on":1'))).toThrow('must be a boolean');
    expect(() => decodeRecording(text.replace('"on":false', '"on":0'))).toThrow(
      'must be a boolean',
    );
  });
});

test('a normal world refuses every arena command and keeps its rules', () => {
  const world = new World([], [STARTER], 5);
  const before = world.rng.state;
  const at = { x: 100, y: 0 };
  expect(world.command({ type: 'arena-spawn-enemy', id: ENEMIES[0].id, at })).toBe(false);
  expect(world.command({ type: 'arena-damage-target', at })).toBe(false);
  expect(world.command({ type: 'arena-invulnerable', on: true })).toBe(false);
  expect(world.command({ type: 'arena-enemy-fire', on: false })).toBe(false);
  expect([world.arena, world.invulnerable, world.practiceTarget]).toEqual([false, false, null]);
  expect(world.enemyFire).toBe(true);
  expect([world.field.enemies.length, world.rng.state]).toEqual([0, before]);
  world.damage(world.player, 10);
  expect(world.player.life).toBe(world.player.maxLife - 10);
  // It still crosses into a new field.
  for (let i = 0; i < 300 && !world.transit; i++) run(world, 1, movementFrom({ right: true }));
  expect(world.transit).not.toBeNull();
  expect(captureCheckpoint(new World([], [STARTER], 5)).safe).toBe(true);
});
