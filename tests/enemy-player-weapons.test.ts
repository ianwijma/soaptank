import { describe, expect, test } from 'bun:test';
import { STARTER, AVATARS, ENEMIES } from '../src/game/data/catalog';
import { WEAPONS } from '../src/game/data/weapons';
import type { Projectile, Tank, TankDesign, TankPart } from '../src/game/core/types';
import { decodeBuildCode } from '../src/game/core/tank-code-v2';
import { designFromBuild } from '../src/game/services/tank-code-build';
import { normalizeDesign } from '../src/game/simulation/design-stats';
import { createTank } from '../src/game/simulation/tank';
import { validateBuild } from '../src/game/simulation/designer';
import { fieldRadius } from '../src/game/core/field-radius';
import { createProjectile } from '../src/game/simulation/create-projectile';
import { deflectFirstEnemy } from '../src/game/simulation/bubble-buster';
import { tickRepulsor } from '../src/game/simulation/repulsor';
import { starSplit } from '../src/game/simulation/starburst';
import { projectileCallback } from '../src/game/simulation/projectile-contact';
import { emptyInput, World } from '../src/game/simulation/world';
import allyData from '../src/game/data/allies.json';
import { bayDesign } from '../src/game/simulation/ally-bays';
import { captureCheckpoint } from '../src/game/simulation/checkpoint';
import { restoreCheckpoint } from '../src/game/simulation/checkpoint-restore';

// Decision 180: a tank that fights as an enemy keeps its primary, secondary and passive parts and
// uses them the way the built-in enemy tanks use theirs. Where a player weapon acts on "the other
// side", an enemy's copy acts on the player and the allies, never on another enemy.

const base = AVATARS[0];
const bubble = base.parts.find((p) => Math.floor(p.type / 1000) === 1)!;
const part = (type: number, key: string): TankPart => ({ ...bubble, key, type, twin: '' });
/** An enemy tank: the starter's body and the given parts. */
function design(types: number[], id = 'e180'): TankDesign {
  return {
    ...base,
    id,
    avatar: false,
    sourceCode: undefined,
    parts: [bubble, ...types.map((type, i) => part(type, `w${i}`))],
  };
}
const HUGE = 1e6;
/** Decision 186: the parts that were left out in decision 180 and now work for enemies too. */
const LAST_SEVEN = [3006, 3007, 3011, 3012, 3016, 3017, 3019];
/** A world (the arena: no waves) with an unbreakable player at the origin. */
function arena() {
  const world = new World([], [STARTER], 2, undefined, undefined, undefined, undefined, true);
  world.player.life = world.player.maxLife = HUGE;
  return world;
}
/** An enemy that stays where it is, with plenty of life. */
function spawn(world: World, types: number[], at = { x: 220, y: 0 }, id = 'e180') {
  const enemy = world.spawnEnemy(design(types, id), at);
  enemy.movement.stationary = true;
  enemy.life = enemy.maxLife = HUGE;
  return enemy;
}
/** A bystander of the same side with no weapons: nothing an enemy does may hurt it. */
function bystander(world: World, at = { x: 220, y: 90 }) {
  return spawn(world, [], at, 'bystander');
}
function run(world: World, frames: number) {
  let calls = 0;
  const original = world.fireGun.bind(world);
  world.fireGun = (t, g, i) => {
    if (t.side === 'enemy' && t.bayOwner === undefined) calls++;
    return original(t, g, i);
  };
  for (let f = 0; f < frames; f++) world.step(emptyInput());
  return calls;
}
const shotsBy = (world: World, tank: Tank, seen = new Set<number>()) => {
  for (const b of world.bullets) if (b.owner === tank.uid) seen.add(b.uid);
  return seen;
};

describe('an enemy keeps its player parts (decision 180)', () => {
  test("the reporter's First Tank fires at the player when it fights as an enemy", () => {
    const code =
      'ST2.AwftBwAAAJBOANEPwCW5DgCQTgPRD8Alug4AkE4C0Q-_DKEvAJBOBdEPvwyiLwCQTgTRD6gU8SUAkE4H0Q-oFPIlAJBOBg';
    const tank = normalizeDesign({
      ...designFromBuild(decodeBuildCode(code), code),
      avatar: false,
    });
    const world = arena();
    const enemy = world.spawnEnemy(tank, { x: 220, y: 0 });
    enemy.movement.stationary = true;
    const other = bystander(world);
    const seen = new Set<number>();
    for (let f = 0; f < 600; f++) {
      world.step(emptyInput());
      shotsBy(world, enemy, seen);
    }
    expect(enemy.guns.length).toBeGreaterThan(0);
    expect(seen.size).toBeGreaterThan(0);
    expect(world.player.life).toBeLessThan(HUGE);
    expect(other.life).toBe(HUGE);
  });

  test('a built-in enemy has the guns it had before', () => {
    const world = arena();
    for (const entry of ENEMIES) {
      const enemy = createTank(900, entry, 'enemy', 0, 0, undefined, undefined, world);
      // Every 4xxx part, and each 6xxx behavior once.
      const expected = entry.parts
        .map((p) => p.type)
        .filter((type) => [4, 6].includes(Math.floor(type / 1000)))
        .filter((type, i, all) => Math.floor(type / 1000) !== 6 || all.indexOf(type) === i);
      expect(enemy.guns.map((g) => g.part.type).sort()).toEqual([...expected].sort());
    }
  });

  test('a boss keeps its own rule: no player part but its two weapons', () => {
    const world = arena();
    const boss = createTank(
      901,
      design([2001, 3004, 5005]),
      'enemy',
      0,
      0,
      undefined,
      undefined,
      world,
      true,
    );
    expect(boss.guns.map((g) => g.part.type)).not.toContain(5005);
  });

  test('the last seven player parts make a gun on an enemy (decision 186)', () => {
    const world = arena();
    const enemy = spawn(world, [...LAST_SEVEN, 2001]);
    expect(enemy.guns.map((g) => g.part.type).sort()).toEqual([...LAST_SEVEN, 2001].sort());
  });

  test("an enemy's Infector aims at the player and infects them, never its own side (decision 189)", () => {
    const world = arena();
    const enemy = spawn(world, [3013]);
    const other = bystander(world);
    const shots: Projectile[] = [];
    for (let f = 0; f < 600 && world.player.status.infect === 0; f++) {
      world.step(emptyInput());
      for (const b of world.bullets)
        if (b.owner === enemy.uid && b.kind === 'infect' && !shots.includes(b)) shots.push(b);
    }
    expect(shots.length).toBeGreaterThan(0);
    expect(shots.every((b) => b.targetId === world.player.uid)).toBe(true);
    expect(world.player.status.infect).toBeGreaterThan(0);
    expect(other.status.infect).toBe(0);
  });
});

describe('an Infector shot at a tank with a hollow centre ends (decision 189)', () => {
  const ARENA = [undefined, undefined, undefined, undefined, undefined, true] as const;
  // Legal tanks need no part at their origin: one bubble 35 out, or a ring of six round a hole.
  const shapes = {
    'one offset bubble': [{ x: 35, y: 0 }],
    'a ring of bubbles': [0, 60, 120, 180, 240, 300].map((a) => ({
      x: Math.round(35 * Math.cos((a * Math.PI) / 180)),
      y: Math.round(35 * Math.sin((a * Math.PI) / 180)),
    })),
  };
  function hollow(points: { x: number; y: number }[], types: number[], id: string): TankDesign {
    return {
      ...design([], id),
      parts: [
        ...points.map((p, i) => ({ ...bubble, key: `b${i}`, ...p })),
        ...types.map((type, i) => ({ ...part(type, `w${i}`), ...points[0] })),
      ],
    };
  }
  /** Steps until the shot is gone; how many frames that took, or -1 if it is still out. */
  function framesUntilGone(world: World, shot: Projectile, limit = 300) {
    for (let f = 1; f <= limit; f++) {
      world.step(emptyInput());
      if (shot.dead || !world.bullets.includes(shot)) return f;
    }
    return -1;
  }

  for (const [name, points] of Object.entries(shapes)) {
    test(`the player's shot infects an enemy made of ${name}`, () => {
      const world = new World([], [hollow(points, [3013], 'p')], 2, ...ARENA);
      expect(validateBuild(hollow(points, [3013], 'p'), 99, 7)).toEqual([]);
      const enemy = world.spawnEnemy(hollow(points, [], 'target'), { x: 220, y: 0 });
      enemy.movement.stationary = true;
      enemy.life = enemy.maxLife = HUGE;
      const gun = world.player.guns.find((g) => g.part.type === 3013)!;
      world.fireGun(world.player, gun, emptyInput());
      const shot = world.bullets.find((b) => b.kind === 'infect')!;
      expect(shot.targetId).toBe(enemy.uid);
      const frames = framesUntilGone(world, shot);
      expect(frames).toBeGreaterThan(0);
      expect(frames).toBeLessThan(120);
      expect(enemy.status.infect).toBeGreaterThan(0);
    });

    test(`an enemy's shot infects a player made of ${name}`, () => {
      const world = new World([], [hollow(points, [], 'p')], 2, ...ARENA);
      world.player.life = world.player.maxLife = HUGE;
      const enemy = world.spawnEnemy(hollow(points, [3013], 'shooter'), { x: 220, y: 0 });
      enemy.movement.stationary = true;
      enemy.life = enemy.maxLife = HUGE;
      let shot: Projectile | undefined;
      for (let f = 0; f < 600 && !shot; f++) {
        world.step(emptyInput());
        shot = world.bullets.find((b) => b.owner === enemy.uid && b.kind === 'infect');
      }
      expect(shot?.targetId).toBe(world.player.uid);
      const frames = framesUntilGone(world, shot!);
      expect(frames).toBeGreaterThan(0);
      expect(frames).toBeLessThan(120);
      expect(world.player.status.infect).toBeGreaterThan(0);
    });
  }
});

describe('every included player part on an enemy', () => {
  const included = Object.keys(WEAPONS)
    .map(Number)
    .filter((type) => [2, 3, 5].includes(Math.floor(type / 1000)));
  test('the list is not empty', () => expect(included.length).toBeGreaterThan(30));
  for (const type of included)
    test(`${type} runs 600 frames, bounded by its rate, and hurts no other enemy`, () => {
      const world = arena();
      const enemy = spawn(world, [type]);
      const other = bystander(world);
      const calls = run(world, 600);
      expect(enemy.guns.length).toBe(1);
      expect(calls).toBeLessThanOrEqual(Math.floor(600 / WEAPONS[type].rate) + 2);
      expect(other.life).toBe(HUGE);
      for (const b of world.bullets) if (b.owner === enemy.uid) expect(b.enemy).toBe(true);
    });
});

describe('the weapons that act on the other side, owned by an enemy', () => {
  const projectile = (over: Partial<Projectile>) =>
    createProjectile(1000 + Math.floor(Math.random() * 1e6), {
      owner: -1,
      enemy: true,
      kind: 'shell',
      symbol: 1721,
      x: 0,
      y: 0,
      angle: 0,
      speed: 0,
      damage: 0,
      ...over,
    });

  test('2012 Bullet Buster deflects the player shots, not the enemy ones', () => {
    const world = arena();
    const mine = projectile({ enemy: false, x: 5, y: 0 });
    const theirs = projectile({ enemy: true, x: 6, y: 0 });
    world.bullets.push(mine, theirs);
    deflectFirstEnemy(world, projectile({ enemy: true, kind: 'buster', speed: 10 }));
    expect(mine.deflected).toBeDefined();
    expect(theirs.deflected).toBeUndefined();
    // The player's own buster still deflects an enemy shot.
    const buster = projectile({ enemy: false, kind: 'buster', speed: 10 });
    deflectFirstEnemy(world, buster);
    expect(theirs.deflected).toBeDefined();
  });

  test('2018 Repulsor pushes the player and not another enemy', () => {
    const world = arena();
    const enemy = spawn(world, [], { x: 100, y: 0 });
    const other = bystander(world, { x: 100, y: 30 });
    const shot = projectile({ enemy: true, kind: 'push', angle: 180, speed: 8, x: 40, y: 0 });
    shot.artAlpha = 1;
    tickRepulsor(world, shot);
    expect(Math.abs(world.player.velocity.x) + Math.abs(world.player.velocity.y)).toBeGreaterThan(
      0,
    );
    expect(other.velocity).toEqual({ x: 0, y: 0 });
    expect(enemy.velocity).toEqual({ x: 0, y: 0 });
  });

  test('3002 Stun Burst stuns the player and not another enemy', () => {
    const world = arena();
    const enemy = spawn(world, [3002], { x: 60, y: 0 });
    const other = bystander(world, { x: 60, y: 40 });
    world.fireGun(enemy, enemy.guns[0], emptyInput());
    expect(world.player.status.stun).toBeGreaterThan(0);
    expect(other.status.stun).toBe(0);
  });

  test('3003 Area Burst hurts the player, clears the player shots, spares another enemy', () => {
    const world = arena();
    const enemy = spawn(world, [3003], { x: 60, y: 0 });
    const other = bystander(world, { x: 60, y: 40 });
    const player = projectile({ enemy: false, symbol: 1807, x: 70, y: 10, kind: 'seeker' });
    const own = projectile({ enemy: true, symbol: 1807, x: 70, y: -10, kind: 'seeker' });
    world.bullets.push(player, own);
    world.fireGun(enemy, enemy.guns[0], emptyInput());
    expect(world.player.life).toBe(HUGE - 25);
    expect(other.life).toBe(HUGE);
    expect(world.bullets).not.toContain(player);
    expect(world.bullets).toContain(own);
  });

  test('3005 Star Burst pieces stay on the side of the shot', () => {
    const world = arena();
    const before = world.bullets.length;
    starSplit(world, projectile({ enemy: true, kind: 'star', angle: 0 }));
    const pieces = world.bullets.slice(before);
    expect(pieces.length).toBe(36);
    expect(pieces.every((b) => b.enemy)).toBe(true);
    const mine = world.bullets.length;
    starSplit(world, projectile({ enemy: false, kind: 'star', angle: 0 }));
    expect(world.bullets.slice(mine).every((b) => !b.enemy)).toBe(true);
  });

  test('3014 Bubble Whip lashes the player and not another enemy', () => {
    const world = arena();
    const enemy = spawn(world, [3014], { x: 40, y: 0 });
    const other = bystander(world, { x: 40, y: 50 });
    run(world, 600);
    expect(enemy.guns.length).toBe(1);
    expect(world.player.life).toBeLessThan(HUGE);
    expect(other.life).toBe(HUGE);
  });

  test('2011 Leech is a plain hit: it hands the player no pickups', () => {
    const world = arena();
    const leech = projectile({ enemy: true, kind: 'leech', x: 0, y: 0 });
    const before = world.pickups.length;
    projectileCallback(world, leech, world.player);
    expect(world.pickups.length).toBe(before);
    projectileCallback(world, projectile({ enemy: false, kind: 'leech' }), undefined, false);
    expect(world.pickups.length).toBeGreaterThan(before);
  });

  test('5004 Seeker Flak shoots down a player seeker and idles otherwise', () => {
    const world = arena();
    const enemy = spawn(world, [5004], { x: 220, y: 0 });
    expect(run(world, 60)).toBe(0);
    // A player seeker within 100 px.
    const seeker = projectile({ enemy: false, kind: 'seeker', symbol: 1807, x: 260, y: 0 });
    seeker.life = Infinity;
    world.bullets.push(seeker);
    const flak = (w: World) => w.bullets.filter((b) => b.kind === 'flak' && b.owner === enemy.uid);
    for (let f = 0; f < 40 && !flak(world).length; f++) world.step(emptyInput());
    expect(flak(world).length).toBeGreaterThan(0);
    expect(world.player.life).toBe(HUGE);
  });

  test('5005 Forcefield absorbs a hit and never fires', () => {
    const world = arena();
    const enemy = spawn(world, [5005]);
    enemy.life = enemy.maxLife = 100;
    expect(run(world, 30)).toBe(0);
    expect(enemy.forcefieldReady).toBe(true);
    world.damage(enemy, 10);
    expect(enemy.life).toBe(100);
    expect(enemy.forcefield).toBeLessThan(40);
  });

  test('3015 Rocket Launcher fires rockets at the player', () => {
    const world = arena();
    const enemy = spawn(world, [3015]);
    const other = bystander(world);
    run(world, 300);
    expect(world.bullets.some((b) => b.kind === 'rocket') || world.player.life < HUGE).toBe(true);
    expect(other.life).toBe(HUGE);
    expect(enemy.guns.length).toBe(1);
  });

  test('3006 Drone Converter turns a player homing shot into an enemy seeker at the player', () => {
    const world = arena();
    const enemy = spawn(world, [3006]);
    const homing = projectile({ enemy: false, kind: 'seeker', symbol: 1807, x: 60, y: 0 });
    const plain = projectile({ enemy: false, symbol: 1721, x: 70, y: 0 });
    const theirs = projectile({ enemy: true, kind: 'seeker', symbol: 1807, x: 80, y: 0 });
    world.bullets.push(homing, plain, theirs);
    world.fireGun(enemy, enemy.guns[0], emptyInput());
    const made = world.bullets.filter(
      (b) => b.owner === enemy.uid && b.kind === 'seeker' && !b.dead,
    );
    expect(made.length).toBe(1);
    expect(made[0].enemy).toBe(true);
    expect(made[0].targetId).toBe(world.player.uid);
    expect(made[0].speed).toBe(10);
    expect(made[0].damage).toBe(15);
    expect(homing.dead || homing.removeAfterFrame || !world.bullets.includes(homing)).toBe(true);
    expect(world.bullets.includes(plain) && !plain.dead).toBe(true);
    expect(theirs.enemy).toBe(true);
  });

  for (const type of [3011, 3012])
    test(`${type} Teleport moves the enemy next to the player, never onto it`, () => {
      const world = arena();
      const enemy = spawn(world, [type]);
      const other = bystander(world, { x: 220, y: 90 });
      const player = { x: world.player.x, y: world.player.y },
        otherAt = { x: other.x, y: other.y };
      const limit = fieldRadius(world.field) - enemy.radius,
        minimum = enemy.radius + world.player.radius + 40;
      let moved = 0,
        last = { x: enemy.x, y: enemy.y };
      for (let f = 0; f < 600; f++) {
        world.step(emptyInput());
        expect(Number.isFinite(enemy.x) && Number.isFinite(enemy.y)).toBe(true);
        expect(Math.hypot(enemy.x, enemy.y)).toBeLessThanOrEqual(limit + 1e-6);
        expect(Math.hypot(enemy.x - world.player.x, enemy.y - world.player.y)).toBeGreaterThan(
          minimum - 1e-6,
        );
        if (enemy.x !== last.x || enemy.y !== last.y) moved++;
        last = { x: enemy.x, y: enemy.y };
      }
      expect(moved).toBeGreaterThan(0);
      expect({ x: world.player.x, y: world.player.y }).toEqual(player);
      expect({ x: other.x, y: other.y }).toEqual(otherAt);
    });

  test('3017 Apocalypse Cannon hits the player and never collapses a field', () => {
    const world = arena();
    const enemy = spawn(world, [3017]);
    const other = bystander(world);
    const runtime = world.runtimeFor(world.field);
    let shots = 0,
      hit = false;
    // Its rate is long: pull the trigger once, then let the slow shot fly.
    for (let f = 0; f < 3; f++) world.step(emptyInput());
    world.fireGun(enemy, enemy.guns[0], emptyInput());
    for (let f = 0; f < 600; f++) {
      const before = world.player.life;
      world.step(emptyInput());
      if (world.player.life < before) hit = true;
      for (const b of world.bullets)
        if (b.kind === 'apocalypse') {
          shots++;
          expect(b.enemy).toBe(true);
          expect(b.detonating).toBeUndefined();
        }
      expect(runtime.apocalypse).toBe(false);
    }
    expect(shots).toBeGreaterThan(0);
    expect(hit).toBe(true);
    expect(other.life).toBe(HUGE);
    expect(enemy.guns.length).toBe(1);
  });

  test('3017 shot that leaves the field is removed without detonating', () => {
    const world = arena();
    const enemy = spawn(world, [3017]);
    const shot = projectile({
      enemy: true,
      kind: 'apocalypse',
      owner: enemy.uid,
      x: 1e5,
      y: 0,
      angle: 0,
      speed: 1,
    });
    world.addBullet(shot, enemy);
    for (let f = 0; f < 3; f++) world.step(emptyInput());
    expect(shot.dead).toBe(true);
    expect(shot.detonating).toBeUndefined();
    expect(world.runtimeFor(world.field).apocalypse).toBe(false);
  });
});

describe('ally bays on an enemy (decision 186)', () => {
  const bays = [
    { part: 3007, design: allyData.swarm, max: 1, hurts: true },
    { part: 3016, design: allyData.mine, max: 1, hurts: false },
    { part: 3019, design: allyData.gunship, max: 4, hurts: true },
  ];
  const minionsOf = (world: World, owner: Tank) =>
    world.field.enemies.filter((e) => !e.dead && e.bayOwner === owner.uid);
  for (const { part: type, design: minionDesign, max, hurts } of bays) {
    test(`${type}: minions are capped enemies with no reward, whose shots hurt the player only`, () => {
      const world = arena();
      const enemy = spawn(world, [type]);
      const other = bystander(world);
      const ids = new Set<number>();
      let most = 0,
        hit = false;
      for (let f = 0; f < 1500; f++) {
        const before = world.player.life;
        world.step(emptyInput());
        if (world.player.life < before) hit = true;
        const minions = minionsOf(world, enemy);
        most = Math.max(most, minions.length);
        expect(minions.length).toBeLessThanOrEqual(max);
        for (const m of minions) {
          ids.add(m.uid);
          expect(m.side).toBe('enemy');
          expect(m.design.id).toBe(minionDesign.id);
          expect(m.reward).toBe(0);
        }
        for (const b of world.bullets) if (ids.has(b.owner)) expect(b.enemy).toBe(true);
        for (const e of [enemy, other]) expect(e.life).toBe(HUGE);
      }
      expect(most).toBeGreaterThan(0);
      if (hurts) expect(hit).toBe(true);
      expect(world.stats.kills).toBe(0);
    });

    test(`${type}: killing the owner removes its minions and leaves no enemy`, () => {
      const world = arena();
      const enemy = spawn(world, [type]);
      for (let f = 0; f < 400 && minionsOf(world, enemy).length === 0; f++)
        world.step(emptyInput());
      expect(minionsOf(world, enemy).length).toBeGreaterThan(0);
      const bubbles = world.runtimeFor(world.field).pickups.length;
      world.kill(enemy);
      world.step(emptyInput());
      expect(world.field.enemies.length).toBe(0);
      expect(world.stats.kills).toBe(1);
      expect(world.runtimeFor(world.field).pickups.length).toBeLessThanOrEqual(
        bubbles + Math.ceil(enemy.reward) * 4,
      );
    });
  }

  test('a minion is worth nothing: it drops no bubbles and counts no kill', () => {
    const world = arena();
    const enemy = spawn(world, [3007]);
    for (let f = 0; f < 400 && minionsOf(world, enemy).length === 0; f++) world.step(emptyInput());
    const [minion] = minionsOf(world, enemy);
    const pickups = world.runtimeFor(world.field).pickups.length;
    world.kill(minion);
    world.step(emptyInput());
    expect(world.runtimeFor(world.field).pickups.length).toBe(pickups);
    expect(world.stats.kills).toBe(0);
    expect(world.field.enemies.includes(minion)).toBe(false);
  });

  test('a save in the middle of a fight keeps the owner, its minions and the cap', () => {
    const world = new World([], [STARTER], 17);
    world.jump({ x: 1, y: 0 });
    for (let i = 0; i < 300 && world.mode === 'transit'; i++) world.step(emptyInput());
    world.player.life = world.player.maxLife = HUGE;
    for (const e of world.field.enemies) e.dead || world.kill(e);
    world.step(emptyInput());
    const enemy = world.spawnEnemy(design([3019, 3007], 'bay-owner'), { x: 220, y: 0 });
    enemy.movement.stationary = true;
    enemy.life = enemy.maxLife = HUGE;
    for (let f = 0; f < 900; f++) world.step(emptyInput());
    const minions = minionsOf(world, enemy);
    expect(minions.length).toBeGreaterThan(0);
    const result = captureCheckpoint(world);
    if (!result.safe) throw new Error(`Not safe to capture: ${result.reason}`);
    const restored = restoreCheckpoint(JSON.parse(JSON.stringify(result.checkpoint)));
    if (!restored.ok) throw new Error(`Not restored: ${restored.reason}`);
    const back = restored.world;
    const owner = back.field.enemies.find((e) => e.design.id === 'bay-owner')!;
    expect(owner).toBeDefined();
    const saved = back.field.enemies.filter((e) => e.bayOwner !== undefined);
    expect(saved.length).toBe(minions.length);
    for (const m of saved) {
      expect(m.bayOwner).toBe(owner.uid);
      expect(m.reward).toBe(0);
    }
    // The cap holds after the restore, and the owner's death still clears its minions.
    back.player.life = back.player.maxLife = HUGE;
    for (let f = 0; f < 600; f++) {
      back.step(emptyInput());
      for (const g of [3007, 3019]) {
        const count = back.field.enemies.filter(
          (e) => !e.dead && e.bayOwner === owner.uid && e.design.id === bayDesign(g).id,
        ).length;
        expect(count).toBeLessThanOrEqual(g === 3019 ? 4 : 1);
      }
    }
    back.kill(owner);
    back.step(emptyInput());
    expect(back.field.enemies.some((e) => e.bayOwner === owner.uid)).toBe(false);
  });

  test('an older save with no bay marks still loads', () => {
    const world = new World([], [STARTER], 17);
    const result = captureCheckpoint(world);
    if (!result.safe) throw new Error(`Not safe to capture: ${result.reason}`);
    const text = JSON.stringify(result.checkpoint);
    expect(text.includes('bayId')).toBe(false);
    expect(restoreCheckpoint(JSON.parse(text)).ok).toBe(true);
  });
});

describe('all seven new parts on one enemy', () => {
  test('1500 frames: no throw, no NaN', () => {
    const world = arena();
    const enemy = spawn(world, LAST_SEVEN);
    for (let f = 0; f < 1500; f++) {
      world.step(emptyInput());
      for (const v of [enemy.x, enemy.y, enemy.life, world.player.x, world.player.y])
        expect(Number.isNaN(v)).toBe(false);
      expect(world.player.life).toBeGreaterThan(0);
    }
  });
});
