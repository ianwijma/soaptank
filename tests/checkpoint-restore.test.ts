import { describe, expect, test } from 'bun:test';
import { BOSS_TRIGGER_GROWTH } from '../src/game/core/constants';
import allyData from '../src/game/data/allies.json';
import { AVATARS, BOSSES, ENEMIES, STARTER } from '../src/game/data/catalog';
import { captureCheckpoint, type Checkpoint } from '../src/game/simulation/checkpoint';
import { restoreCheckpoint } from '../src/game/simulation/checkpoint-restore';
import { STAT_FORMULA_VERSION } from '../src/game/simulation/tank-stats';
import { World, emptyInput } from '../src/game/simulation/world';
import { botDriver } from '../tools/recorded-runs/bot';
import { createWorld, type RunConfig } from '../tools/recorded-runs/recording';

const botConfig: RunConfig = { seed: 17, localTanks: [], history: [], secondaryHelpSeen: false };

function capture(world: World) {
  const result = captureCheckpoint(world);
  if (!result.safe) throw new Error(`Not safe to capture: ${result.reason}`);
  return result.checkpoint;
}

/** Restores what storage would give back: the checkpoint after a trip through JSON. */
function restore(checkpoint: Checkpoint) {
  const result = restoreCheckpoint(JSON.parse(JSON.stringify(checkpoint)));
  if (!result.ok) throw new Error(`Not restored: ${result.reason}`);
  return result.world;
}

function cross(world: World, col: number) {
  world.jump({ x: col, y: 0 });
  for (let i = 0; i < 300 && world.mode === 'transit'; i++) world.step(emptyInput());
  expect(world.mode).toBe('playing');
}

function steps(world: World, count: number) {
  for (let i = 0; i < count; i++)
    world.step({
      ...emptyInput(),
      fire: i % 50 < 35,
      move: { x: i % 40 < 20 ? 1 : -1, y: 0 },
    });
}

/** Two fields from the start, at level 1, with hurt enemies, an ally and a status effect. */
function played() {
  const custom = { ...ENEMIES[0], id: 'custom-enemy', name: 'Custom enemy' };
  const avatar = { ...STARTER, id: 'saved-avatar', avatar: true };
  const world = new World([custom], [], 17, undefined, undefined, [avatar]);
  cross(world, 1);
  cross(world, 1);
  world.growth = world.growthLength;
  world.step(emptyInput());
  world.selectUpgrade(world.offers[0]);
  if (world.mode === 'secondary-help') world.closeSecondaryHelp();
  steps(world, 60);
  const [enemy] = world.currentWrapper.enemies;
  Object.assign(enemy.status, { stun: 4, sticky: 30, infect: Infinity });
  enemy.infectCounter = 5;
  enemy.hiddenParts.add(enemy.design.parts[0].key);
  const ally = world.spawnAlly(allyData.swarm, { x: 30, y: -20 });
  ally.life = 9;
  world.player.life -= 3;
  return world;
}

describe('restoreCheckpoint', () => {
  test('gives a world whose checkpoint is the one it was given', () => {
    for (const world of [new World([], [], 5), played()]) {
      const checkpoint = capture(world);
      const restored = restore(checkpoint);
      expect(capture(restored)).toStrictEqual(checkpoint);
      expect(restored.mode).toBe('playing');
      expect(restored.rng.state).toBe(checkpoint.rng);
    }
  });

  test('puts the tank where it was and starts it fresh', () => {
    const world = played();
    const { player } = world;
    Object.assign(player.status, { stun: 4, sticky: 30 });
    Object.assign(player, { forcefield: -15, forcefieldReady: false, shield: 25 });
    for (const gun of player.guns) gun.counter = 17;
    const restored = restore(capture(world)).player;
    expect([restored.x, restored.y, restored.rotation]).toEqual([
      player.x,
      player.y,
      player.rotation,
    ]);
    expect(restored.life).toBe(player.life);
    expect(restored.status).toEqual({
      stun: 0,
      jam: 0,
      sticky: 0,
      ink: 0,
      weaken: 0,
      infect: 0,
    });
    expect([restored.forcefield, restored.forcefieldReady, restored.shield]).toEqual([40, true, 0]);
    expect(restored.guns.every((gun) => gun.counter === -1)).toBe(true);
  });

  test('makes the enemies and allies again, as part of the running world', () => {
    const world = played();
    const checkpoint = capture(world);
    const restored = restore(checkpoint);
    const [enemy] = restored.currentWrapper.enemies;
    expect(enemy.status.infect).toBe(Infinity);
    expect(restored.actorParents.inField(enemy, restored.currentWrapper)).toBe(true);
    expect(restored.allies).toHaveLength(1);
    expect(restored.allies[0].life).toBe(9);
    expect(restored.bullets).toEqual([]);
    expect(restored.pickups).toEqual([]);
    expect(restored.avatarLibrary.map((tank) => tank.id)).toEqual(['saved-avatar']);
    expect(restored.localTanks.map((tank) => tank.id)).toEqual(['custom-enemy']);
  });

  test('runs on for 1000 frames, back into a field it had left', () => {
    const restored = restore(capture(played()));
    const frames = restored.stats.frames;
    steps(restored, 1000);
    expect(restored.stats.frames).toBeGreaterThan(frames);
    const again = restore(capture(played()));
    const left = again.cache.get(1, 0)!.enemies.length;
    expect(left).toBeGreaterThan(0);
    cross(again, -1);
    expect(again.mapPosition).toEqual({ col: 1, row: 0 });
    expect(again.currentWrapper.enemies).toHaveLength(left);
    steps(again, 100);
  });

  test('keeps a cleared field cleared, and does not count it twice', () => {
    const world = new World([], [], 17);
    cross(world, 1);
    for (const enemy of [...world.currentWrapper.enemies]) world.kill(enemy);
    // Destroyed but not yet removed: the field is not completed and the removals are owed.
    const owed = capture(world);
    expect(owed.map.uncounted.length).toBeGreaterThan(0);
    const early = restore(owed);
    expect(capture(early)).toStrictEqual(owed);
    early.step(emptyInput());
    world.step(emptyInput());
    expect(early.stats.completed).toBe(1);
    expect(early.stats.deadheads).toBe(world.stats.deadheads);
    expect(early.stats.fighters).toBe(world.stats.fighters);

    const done = capture(world);
    expect(done.map.visit.completed).toBe(true);
    const late = restore(done);
    steps(late, 50);
    expect(late.stats.completed).toBe(1);
    expect(late.currentWrapper.cleared).toBe(true);
  });

  test('keeps the boss of a boss field', () => {
    const world = new World([], [], 17);
    world.progression.level = 6;
    world.progression.history = Array(7).fill(STARTER);
    world.growth = BOSS_TRIGGER_GROWTH;
    cross(world, 1);
    const checkpoint = capture(world);
    const restored = restore(checkpoint);
    expect(restored.bossTriggered).toBe(true);
    expect(restored.currentWrapper.boss).toBe(true);
    expect(restored.currentWrapper.enemies.map((enemy) => enemy.boss)).toEqual([true]);
    expect(capture(restored)).toStrictEqual(checkpoint);
    steps(restored, 100);
  });

  test('goes on from a safe moment in the middle of a recorded run', () => {
    // The stored recording is not frame-exact with the rules any more (its replays are disabled,
    // see #145), so the same bot plays the run live: the same seed and the same choices.
    const world = createWorld(botConfig);
    const bot = botDriver();
    let checkpoint: Checkpoint | undefined;
    for (let frame = 0; !checkpoint; frame++) {
      const choice = bot(world, frame);
      if (choice === 'stop') throw new Error('The bot won before a safe moment');
      if (choice === 'artwork') world.artworkFrame();
      else world.step(choice);
      if (frame < 15_000) continue;
      const result = captureCheckpoint(world);
      if (result.safe && world.mode === 'playing' && world.currentWrapper.enemies.length)
        checkpoint = result.checkpoint;
    }
    const restored = restore(checkpoint);
    expect(capture(restored)).toStrictEqual(checkpoint);
    const goOn = botDriver();
    for (let frame = 0; frame < 1000; frame++) {
      const choice = goOn(restored, frame);
      if (choice === 'stop') break;
      if (choice === 'artwork') restored.artworkFrame();
      else restored.step(choice);
    }
    expect(restored.stats.frames).toBeGreaterThan(checkpoint.stats.frames);
  }, 60_000);

  test('says that another save-format version does not match', () => {
    const checkpoint = capture(played());
    expect(restoreCheckpoint({ ...checkpoint, version: checkpoint.version + 1 })).toEqual({
      ok: false,
      reason: 'does-not-match',
    });
    // Only a whole version number is a version; anything else is damage.
    expect(restoreCheckpoint({ ...checkpoint, version: 0 })).toEqual({
      ok: false,
      reason: 'does-not-match',
    });
    for (const version of [-1, 1.5, Number.NaN, '2', undefined])
      expect(restoreCheckpoint({ ...checkpoint, version })).toEqual({
        ok: false,
        reason: 'malformed',
      });
    // Another stat-formula version is not a mismatch.
    expect(restoreCheckpoint({ ...checkpoint, statFormulaVersion: 99 }).ok).toBe(true);
    // Only one set of formulas exists. A second one must be chosen by the stored version here.
    expect(STAT_FORMULA_VERSION).toBe(2);
  });

  test('gives a typed failure for a malformed checkpoint, and never throws', () => {
    const checkpoint = capture(played());
    const broken = (change: (copy: any) => void) => {
      const copy = structuredClone(checkpoint);
      change(copy);
      return copy;
    };
    const cases = [
      undefined,
      null,
      7,
      'save',
      {},
      broken((copy) => delete copy.map),
      broken((copy) => (copy.rng = 0)),
      broken((copy) => (copy.level = 3)),
      broken((copy) => (copy.growth = null)),
      broken((copy) => (copy.tank.x = 'left')),
      broken((copy) => (copy.tank.design.parts[0].type = -1)),
      broken((copy) => (copy.tank.life = 0)),
      broken((copy) => (copy.map.position = { col: 40, row: 0 })),
      broken((copy) => (copy.map.fields.at(-1).kept = null)),
      broken((copy) => (copy.map.fields.at(-1).kept.enemies[0].guns = [{}])),
      broken((copy) =>
        copy.allies[0].guns.push({ key: 'none', counter: 0, burst: 0, burstTimer: 0 }),
      ),
      {
        get version(): number {
          throw new Error('unreadable');
        },
      },
    ];
    for (const data of cases)
      expect(restoreCheckpoint(data)).toEqual({ ok: false, reason: 'malformed' });
  });

  test('takes only the run’s own statistics from the data', () => {
    const checkpoint = capture(played());
    const result = restoreCheckpoint({ ...checkpoint, stats: { ...checkpoint.stats, junk: 1 } });
    if (!result.ok) throw new Error(result.reason);
    expect(result.world.stats).toStrictEqual(checkpoint.stats);
  });

  test('refuses lists longer than play can make them', () => {
    const checkpoint = capture(played());
    const [ally] = checkpoint.allies;
    const [home] = checkpoint.map.fields;
    const tank = checkpoint.enemySources.localTanks[0];
    const longer = (change: (copy: Checkpoint) => void) => {
      const copy = structuredClone(checkpoint);
      change(copy);
      return restoreCheckpoint(copy);
    };
    // The most allies the two ally parts can keep.
    expect(longer((copy) => (copy.allies = Array(800).fill(ally))).ok).toBe(true);
    for (const change of [
      (copy: Checkpoint) => (copy.allies = Array(801).fill(ally)),
      (copy: Checkpoint) => (copy.map.fields.at(-1)!.kept!.enemies = Array(5001).fill(ally)),
      (copy: Checkpoint) =>
        copy.map.fields.push(
          ...Array.from({ length: 10_000 }, (_, i) => ({ ...home, row: i + 1, kept: null })),
        ),
      (copy: Checkpoint) => (copy.tank.design.parts = Array(401).fill(copy.tank.design.parts[0])),
      (copy: Checkpoint) => (copy.enemySources.localTanks = Array(2001).fill(tank)),
    ])
      expect(longer(change)).toEqual({ ok: false, reason: 'malformed' });
  });

  test('takes only the named clocks of a part from the data', () => {
    const checkpoint = capture(played());
    const clocks = checkpoint.allies[0].guns[0];
    Object.assign(clocks, { counter: 6, part: null });
    const result = restoreCheckpoint(checkpoint);
    if (!result.ok) throw new Error(result.reason);
    const [gun] = result.world.allies[0].guns;
    expect(gun.counter).toBe(6);
    expect(gun.part.key).toBe(clocks.key);
  });

  test('refuses no built-in tank', () => {
    const checkpoint = capture(new World([], [], 5));
    checkpoint.enemySources.localTanks = [
      ...ENEMIES,
      ...BOSSES,
      ...AVATARS,
      allyData.swarm,
      allyData.mine,
    ];
    expect(restoreCheckpoint(checkpoint).ok).toBe(true);
  });

  test('keeps a saved tank that now counts as tier 7 or 8 for a player who has not beaten the boss (decision 54)', () => {
    const high = ENEMIES.filter((tank) => tank.classId >= 7);
    expect(high.some((tank) => tank.classId === 7)).toBe(true);
    expect(high.some((tank) => tank.classId === 8)).toBe(true);
    for (const base of [high.find((t) => t.classId === 7)!, high.find((t) => t.classId === 8)!]) {
      const checkpoint = capture(new World([], [], 5));
      const design = { ...base, id: 'saved-high', avatar: true };
      checkpoint.tank.design = design;
      checkpoint.history = [design];
      const world = restore(checkpoint);
      expect(world.firstBossBeaten).toBe(false);
      expect(world.player.design.id).toBe('saved-high');
      expect(world.player.design.classId).toBe(base.classId);
      expect(world.progression.history.at(-1)!.classId).toBe(base.classId);
      // The run goes on with it; only building a new tier 7 or 8 tank still needs the boss.
      steps(world, 30);
      expect(world.player.design.classId).toBe(base.classId);
      expect(world['withinClassLimit']({ ...STARTER, classId: base.classId })).toBe(false);
    }
  });

  test('shares nothing with the data it was given', () => {
    const checkpoint = capture(played());
    const given = structuredClone(checkpoint);
    const result = restoreCheckpoint(given);
    if (!result.ok) throw new Error(result.reason);
    steps(result.world, 100);
    expect(given).toStrictEqual(checkpoint);
  });
});
