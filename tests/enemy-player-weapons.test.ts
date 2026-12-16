import { describe, expect, test } from 'bun:test';
import { STARTER, AVATARS, ENEMIES } from '../src/game/data/catalog';
import { WEAPONS } from '../src/game/data/weapons';
import type { Projectile, Tank, TankDesign, TankPart } from '../src/game/core/types';
import { decodeBuildCode } from '../src/game/core/tank-code-v2';
import { designFromBuild } from '../src/game/services/tank-code-build';
import { normalizeDesign } from '../src/game/simulation/design-stats';
import { createTank, ENEMY_EXCLUDED_PLAYER_PARTS } from '../src/game/simulation/tank';
import { createProjectile } from '../src/game/simulation/create-projectile';
import { deflectFirstEnemy } from '../src/game/simulation/bubble-buster';
import { tickRepulsor } from '../src/game/simulation/repulsor';
import { starSplit } from '../src/game/simulation/starburst';
import { projectileCallback } from '../src/game/simulation/projectile-contact';
import { emptyInput, World } from '../src/game/simulation/world';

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
    if (t.side === 'enemy') calls++;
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

  test('the excluded parts make no gun on an enemy (open question)', () => {
    const world = arena();
    const enemy = spawn(world, [...ENEMY_EXCLUDED_PLAYER_PARTS, 2001]);
    expect(enemy.guns.map((g) => g.part.type)).toEqual([2001]);
  });
});

describe('every included player part on an enemy', () => {
  const included = Object.keys(WEAPONS)
    .map(Number)
    .filter((type) => [2, 3, 5].includes(Math.floor(type / 1000)))
    .filter((type) => !ENEMY_EXCLUDED_PLAYER_PARTS.includes(type));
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
});
