import { describe, expect, test } from 'bun:test';
import { BOSS_TRIGGER_GROWTH } from '../src/game/core/constants';
import { validateDesign } from '../src/game/core/profile-validation';
import type { TankDesign } from '../src/game/core/types';
import allyData from '../src/game/data/allies.json';
import { ENEMIES, STARTER } from '../src/game/data/catalog';
import { CHECKPOINT_VERSION, captureCheckpoint } from '../src/game/simulation/checkpoint';
import { STAT_FORMULA_VERSION } from '../src/game/simulation/tank-stats';
import { World, emptyInput } from '../src/game/simulation/world';

const custom: TankDesign = { ...ENEMIES[0], id: 'custom-enemy', name: 'Custom enemy' };
/** A built-in enemy with a gun. */
const armed = ENEMIES.find((design) =>
  design.parts.some((part) => Math.floor(part.type / 1000) === 4),
)!;

function cross(world: World, col: number) {
  world.jump({ x: col, y: 0 });
  for (let i = 0; i < 300 && world.mode === 'transit'; i++) world.step(emptyInput());
  expect(world.mode).toBe('playing');
}

/** The checkpoint of a run that can be captured now. */
function capture(world: World) {
  const result = captureCheckpoint(world);
  if (!result.safe) throw new Error(`Not safe to capture: ${result.reason}`);
  return result.checkpoint;
}

/** A run two fields from the start, at level 1, firing in a field with enemies. */
function played() {
  const avatar = { ...STARTER, id: 'saved-avatar', avatar: true };
  const world = new World([custom], [], 17, undefined, undefined, [avatar]);
  cross(world, 1);
  cross(world, 1);
  world.growth = world.growthLength;
  world.step(emptyInput());
  expect(world.mode).toBe('upgrade');
  world.selectUpgrade(world.offers[0]);
  if (world.mode === 'secondary-help') world.closeSecondaryHelp();
  for (let i = 0; i < 60; i++) world.step({ ...emptyInput(), fire: true });
  world.growth = 7;
  world.player.life -= 3;
  return world;
}

describe('captureCheckpoint', () => {
  test('is plain JSON', () => {
    const checkpoint = capture(played());
    expect(JSON.parse(JSON.stringify(checkpoint))).toStrictEqual(checkpoint);
  });

  test('copies only a design’s own fields, whatever else it carries', () => {
    const dirty = (design: TankDesign) => ({
      ...design,
      sourceCode: undefined,
      extra: new Map([[1, 2]]),
      parts: design.parts.map((part) => ({ ...part, callback: () => 1 })),
    });
    const saved = { ...STARTER, id: 'saved-avatar', avatar: true };
    const world = new World([dirty(custom)], [dirty(STARTER)], 17, undefined, undefined, [
      dirty(saved),
    ]);
    const checkpoint = capture(world);
    expect(JSON.parse(JSON.stringify(checkpoint))).toStrictEqual(checkpoint);
    for (const design of [
      checkpoint.tank.design,
      checkpoint.history[0],
      checkpoint.avatarLibrary[0],
      checkpoint.enemySources.localTanks[0],
    ]) {
      expect(Object.keys(design)).not.toContain('sourceCode');
      expect(Object.keys(design)).not.toContain('extra');
      expect(Object.keys(design.parts[0])).not.toContain('callback');
    }
  });

  test('keeps the kept mark of a tank (decisions 208, 210), and only its two fields', () => {
    const kept = {
      ...STARTER,
      id: 'saved-avatar',
      avatar: true,
      keptFrom: { maker: 'bubblesmith', build: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', extra: 1 },
    } as unknown as TankDesign;
    const checkpoint = capture(new World([], [], 17, undefined, undefined, [kept]));
    expect(JSON.parse(JSON.stringify(checkpoint))).toStrictEqual(checkpoint);
    expect(checkpoint.avatarLibrary[0].keptFrom).toEqual({
      maker: 'bubblesmith',
      build: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
    });
    // A tank with no mark has no field for it.
    const plain = capture(
      new World([], [], 17, undefined, undefined, [{ ...STARTER, avatar: true }]),
    );
    expect(Object.keys(plain.avatarLibrary[0])).not.toContain('keptFrom');
  });

  test('takes only finite numbers and string links from what profile validation lets in', () => {
    const odd = {
      ...STARTER,
      id: 'saved-avatar',
      avatar: true,
      difficulty: 'Infinity',
      parts: STARTER.parts.map((part) => ({ ...part, twin: { key: part.key } })),
    } as unknown as TankDesign;
    expect(validateDesign(odd)).toBe(true);
    const world = new World([], [], 17, undefined, undefined, [odd]);
    const checkpoint = capture(world);
    expect(JSON.parse(JSON.stringify(checkpoint))).toStrictEqual(checkpoint);
    const [design] = checkpoint.avatarLibrary;
    expect(design.difficulty).toBe(0);
    expect(design.parts.map((part) => part.twin)).toEqual(STARTER.parts.map(() => ''));
  });

  test('holds the player, the run, the map, the random state and the versions', () => {
    const world = played();
    const checkpoint = capture(world);
    expect(checkpoint.version).toBe(CHECKPOINT_VERSION);
    expect(checkpoint.statFormulaVersion).toBe(STAT_FORMULA_VERSION);
    expect(checkpoint.rng).toBe(world.rng.state);
    expect(checkpoint.level).toBe(1);
    expect(checkpoint.history).toEqual(world.progression.history);
    const { x, y, rotation, design, life } = world.player;
    expect(checkpoint.tank).toEqual({ x, y, rotation, design, life });
    expect(Math.abs(checkpoint.tank.x) + Math.abs(checkpoint.tank.y)).toBeGreaterThan(0);
    expect(checkpoint.avatarLibrary).toEqual([...world.avatarLibrary]);
    expect(checkpoint.avatarLibrary.map((tank) => tank.id)).toEqual(['saved-avatar']);
    expect(checkpoint.growth).toBe(7);
    expect(checkpoint.unlockedParts).toEqual([...world.unlockedParts]);
    expect(checkpoint.stats).toEqual(world.stats);
    expect(checkpoint.map.position).toEqual({ col: 2, row: 0 });
    expect(checkpoint.map.cameFrom).toEqual({ col: 1, row: 0 });
    expect(checkpoint.map.fields.map(({ col, row }) => [col, row])).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
    ]);
    expect(checkpoint.map.fields[0]).toEqual({
      col: 0,
      row: 0,
      scale: 1,
      cleared: true,
      boss: false,
      tutorial: 1,
      destroyed: false,
      kept: { scale: 1, destroyed: false, enemies: [] },
    });
    expect(checkpoint.map.connections).toEqual([...world.connections.values()]);
    expect(checkpoint.enemySources.localTanks).toEqual(world.localTanks);
    const { roster } = checkpoint.enemySources;
    expect(new Map(roster.units.map(({ key, tanks }) => [key, tanks]))).toEqual(world.roster.units);
    expect(roster.units.length).toBeGreaterThan(0);
    expect([roster.stage, roster.traversed, roster.tenLoaded]).toEqual([1, 2, false]);
  });

  test('holds the surviving enemies of every field, where each field keeps them', () => {
    const world = played();
    const [, left, current] = capture(world).map.fields;
    const live = world.currentWrapper.enemies.filter((enemy) => !enemy.dead);
    expect(live.length).toBeGreaterThan(0);
    expect(current.kept!.enemies).toHaveLength(live.length);
    for (const [index, tank] of live.entries()) {
      const { x, y, rotation, design, boss, life, maxLife, reward } = tank;
      expect(current.kept!.enemies[index]).toMatchObject({
        ...{ x, y, rotation, design, boss, life, maxLife, reward },
      });
      expect(current.kept!.enemies[index].guns.map(({ key, counter }) => [key, counter])).toEqual(
        tank.guns.map((gun) => [gun.part.key, gun.counter]),
      );
    }
    const stored = world.cache.get(1, 0)!;
    const survivors = stored.enemies.filter(({ tank }) => !tank.dead);
    expect(survivors.length).toBeGreaterThan(0);
    expect(left.kept!.scale).toBe(stored.scale);
    expect(left.kept!.enemies.map(({ x, y, rotation }) => ({ x, y, rotation }))).toEqual(
      survivors.map(({ x, y, rotation }) => ({ x, y, rotation })),
    );
  });

  test('refuses during a crossing, paused or not, and holds the boss on arrival', () => {
    const world = new World([], [], 17);
    world.progression.level = 6;
    world.growth = BOSS_TRIGGER_GROWTH;
    world.jump({ x: 1, y: 0 });
    const refused = { safe: false, reason: 'crossing' } as const;
    expect(captureCheckpoint(world)).toEqual(refused);
    world.command({ type: 'pause' });
    expect(world.mode).toBe('paused');
    expect(captureCheckpoint(world)).toEqual(refused);
    world.command({ type: 'resume' });
    for (let i = 0; i < 300 && world.mode === 'transit'; i++) world.step(emptyInput());
    const { boss, map } = capture(world);
    expect(boss.triggered).toBe(true);
    expect(map.visit).toEqual({ starting: false, completed: false });
    expect(map.fields.at(-1)!.kept!.enemies.map((enemy) => enemy.boss)).toEqual([true]);
  });

  test('refuses while the upgrade screen is open', () => {
    const world = new World([], [], 17);
    cross(world, 1);
    world.growth = world.growthLength;
    world.step(emptyInput());
    expect(world.mode).toBe('upgrade');
    const rng = world.rng.state;
    expect(captureCheckpoint(world)).toEqual({ safe: false, reason: 'upgrade' });
    expect(world.rng.state).toBe(rng);
    world.selectUpgrade(world.offers[0]);
    expect(captureCheckpoint(world).safe).toBe(true);
  });

  test('refuses a death until the tank is downgraded or thrown clear', () => {
    const world = played();
    world.player.life = 0;
    expect(captureCheckpoint(world)).toEqual({ safe: false, reason: 'death' });
    world.step(emptyInput());
    expect(world.progression.level).toBe(0);
    expect(capture(world).level).toBe(0);
    // At level 0 the lethal hit throws the tank into another field: a crossing.
    world.damage(world.player, world.player.life);
    expect(captureCheckpoint(world)).toEqual({ safe: false, reason: 'crossing' });
  });

  test('holds an enemy’s health, status effects and cooldowns', () => {
    const world = played();
    const enemy = world.spawnEnemy(armed, { x: 40, y: 50 });
    enemy.life -= 1;
    enemy.hiddenParts.add(enemy.design.parts[0].key);
    enemy.degradation.debt = 0.5;
    Object.assign(enemy.status, { stun: 4, jam: 3, sticky: 30, weaken: 2, infect: Infinity });
    enemy.infectCounter = 5;
    Object.assign(enemy, { forcefield: -15, forcefieldReady: false, forcefieldCounter: 7 });
    enemy.alpha = 0.5;
    Object.assign(enemy.guns[0], {
      counter: 17,
      burst: 2,
      burstTimer: 4,
      rotatingCycle: { remaining: 8, active: true },
      suppressionCycle: { delay: 90, spacing: 1 },
      phasing: { counter: 12 },
      spikeContacts: [{ target: world.player, remaining: 9 }],
      spawnDesign: custom,
    });
    const checkpoint = capture(world);
    expect(JSON.parse(JSON.stringify(checkpoint))).toStrictEqual(checkpoint);
    const index = world.currentWrapper.enemies.filter((tank) => !tank.dead).indexOf(enemy);
    const saved = checkpoint.map.fields.at(-1)!.kept!.enemies[index];
    expect(saved).toMatchObject({
      life: enemy.life,
      hiddenParts: [...enemy.hiddenParts],
      removedParts: [],
      degradation: enemy.degradation,
      status: { stun: 4, jam: 3, sticky: 30, ink: 0, weaken: 2, infected: true },
      infectCounter: 5,
      forcefield: { strength: -15, ready: false, counter: 7 },
      alpha: 0.5,
    });
    expect(saved.guns[0]).toEqual({
      key: enemy.guns[0].part.key,
      counter: 17,
      burst: 2,
      burstTimer: 4,
      rotatingCycle: { remaining: 8, active: true },
      suppressionCycle: { delay: 90, spacing: 1 },
      phasing: { counter: 12 },
      spikeCooldown: 9,
      spawnDesign: custom,
    });
  });

  test('holds the surviving allies', () => {
    const world = played();
    const [ally, lost] = [
      world.spawnAlly(allyData.swarm, { x: 30, y: -20 }),
      world.spawnAlly(allyData.mine, { x: -30, y: 20 }),
    ];
    ally.life = 9;
    ally.status.sticky = 30;
    ally.guns[0].counter = 6;
    world.kill(lost);
    const checkpoint = capture(world);
    expect(JSON.parse(JSON.stringify(checkpoint))).toStrictEqual(checkpoint);
    expect(checkpoint.allies).toHaveLength(1);
    const { x, y, rotation, design, life, maxLife } = ally;
    expect(checkpoint.allies[0]).toMatchObject({
      ...{ x, y, rotation, design, life, maxLife },
      status: { sticky: 30 },
    });
    expect(checkpoint.allies[0].guns[0].counter).toBe(6);
  });

  test('holds nothing of the player’s effects, cooldowns, forcefield or shields', () => {
    const world = played();
    const before = capture(world);
    const { player } = world;
    Object.assign(player.status, { stun: 4, jam: 3, sticky: 30, ink: 5, infect: Infinity });
    Object.assign(player, { forcefield: -15, forcefieldReady: false, forcefieldCounter: 7 });
    Object.assign(player, { shield: 25, shieldManaged: true, infectCounter: 5, hurtCounter: 4 });
    for (const gun of player.guns) Object.assign(gun, { counter: 17, burst: 2, burstTimer: 4 });
    world.secondaryCounter = 12;
    expect(player.guns.length).toBeGreaterThan(0);
    expect(capture(world)).toStrictEqual(before);
  });

  test('holds no bubbles left lying in a field that is not cleared', () => {
    const world = played();
    expect(world.currentWrapper.cleared).toBe(false);
    world.dropBubbles({ x: 0, y: 0 }, 5);
    expect(world.pickups.length).toBeGreaterThan(0);
    const lying = capture(world);
    world.pickups = [];
    expect(capture(world)).toStrictEqual(lying);
  });

  test('holds the boss and whether it was triggered and defeated', () => {
    const world = new World([], [], 17);
    world.progression.level = 6;
    world.growth = BOSS_TRIGGER_GROWTH;
    cross(world, 1);
    const checkpoint = capture(world);
    expect(checkpoint.boss).toEqual({ triggered: true, defeated: false, beaten: [] });
    const field = checkpoint.map.fields.at(-1)!;
    expect(field.boss).toBe(true);
    expect(field.kept!.enemies.map((enemy) => enemy.boss)).toEqual([true]);
    expect(field.kept!.enemies[0].design.id).toBe(world.currentWrapper.enemies[0].design.id);
    world.bossDefeated = true;
    world.bossesBeaten = ['B10000001'];
    expect(capture(world).boss).toEqual({
      triggered: true,
      defeated: true,
      beaten: ['B10000001'],
    });
  });

  test('holds the visit, and the destroyed enemies the statistics have yet to count', () => {
    const world = new World([], [], 17);
    cross(world, 1);
    expect(capture(world).map.visit).toEqual({ starting: false, completed: false });
    const enemies = [...world.currentWrapper.enemies];
    for (const enemy of enemies) world.kill(enemy);
    const dying = capture(world);
    expect(dying.map.fields.at(-1)!.kept!.enemies).toEqual([]);
    expect(dying.map.uncounted).toEqual(enemies.map((enemy) => enemy.rosterIdentity));
    world.step(emptyInput());
    const cleared = capture(world);
    expect(cleared.map.visit).toEqual({ starting: false, completed: true });
    expect(cleared.map.uncounted).toEqual([]);
  });

  test('holds no shots, pickups or effects, and no links to them', () => {
    const world = played();
    world.dropBubbles({ x: 0, y: 0 }, 5);
    world.addEffect({ x: 0, y: 0 }, 'burst', 10, 0xffffff, 10);
    expect(world.bullets.length).toBeGreaterThan(0);
    expect(world.pickups.length).toBeGreaterThan(0);
    const [gun] = world.spawnEnemy(armed, { x: 40, y: 50 }).guns;
    gun.beamRef = gun.sapperRef = world.bullets[0];
    gun.turretRefs = [world.bullets[0]];
    const busy = capture(world);
    delete gun.beamRef;
    delete gun.sapperRef;
    delete gun.turretRefs;
    world.bullets = [];
    world.pickups = [];
    world.effectEngine.clear();
    expect(capture(world)).toStrictEqual(busy);
  });

  test('changes nothing and shares nothing with the run', () => {
    const world = played();
    const rng = world.rng.state;
    const checkpoint = capture(world);
    expect(world.rng.state).toBe(rng);
    const copy = structuredClone(checkpoint);
    world.stats.kills += 5;
    // Parts can be the built-in tanks' own objects, so they are compared and never written.
    expect(checkpoint.history[1].parts[0]).not.toBe(world.progression.history[1].parts[0]);
    world.progression.history[1].name = 'changed';
    world.localTanks[0].name = 'changed';
    world.roster.units.values().next().value!.push(custom);
    world.mapPosition.col = 9;
    expect(checkpoint).toStrictEqual(copy);
  });

  test('leaves out the draws of an open edit menu', () => {
    // A run continued at level 1 has not unlocked that level's parts: Edit is the first to.
    const world = new World([], [STARTER, STARTER], 17);
    world.command({ type: 'pause' });
    const before = capture(world);
    world.command({ type: 'open-edit-offers' });
    expect(world.rng.state).not.toBe(before.rng);
    expect(world.unlockedParts.length).toBeGreaterThan(before.unlockedParts.length);
    expect(capture(world)).toStrictEqual(before);
  });
});
