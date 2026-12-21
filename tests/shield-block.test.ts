import { expect, test } from 'bun:test';
import { STARTER } from '../src/game/data/catalog';
import type { Projectile, ProjectileKind, Tank } from '../src/game/core/types';
import { createProjectile } from '../src/game/simulation/create-projectile';
import { tickBullet } from '../src/game/simulation/projectiles';
import { SHIELD_BLOCKS, shieldBlocksShot } from '../src/game/simulation/shield-block';
import { createTank } from '../src/game/simulation/tank';
import { World, emptyInput } from '../src/game/simulation/world';

function setup() {
  const world = new World([], [], 76);
  world.player = createTank(world.nextId(), STARTER, 'player', 0, 0, 0, 0);
  world.field.enemies = [];
  world.hitTest = () => false;
  world.fxEnabled = true;
  const tank = world.player;
  tank.x = 0;
  tank.y = 0;
  tank.shield = 25;
  tank.shieldDiameter = 100;
  return { world, tank };
}

const PLAYER_LIFE = setup().tank.life;

function shot(over: Partial<Projectile>): Projectile {
  return createProjectile(1000, {
    owner: -1,
    enemy: true,
    kind: 'shell',
    symbol: 1723,
    x: 200,
    y: 0,
    angle: 180,
    speed: 10,
    damage: 5,
    life: 100,
    ...over,
  } as never);
}

function run(world: World, b: Projectile, frames: number) {
  for (let i = 0; i < frames && !b.dead; i++) tickBullet(world, b, emptyInput());
}

test('an enemy shot is destroyed at the shield circle before it reaches the tank', () => {
  const { world, tank } = setup();
  const life = tank.life;
  const b = shot({});
  run(world, b, 40);
  expect(b.dead).toBe(true);
  expect(b.endCause).toBe('neutralised');
  expect(tank.life).toBe(life);
  expect(b.x).toBeGreaterThanOrEqual(50);
});

test('a fast shot does not tunnel through the circle', () => {
  const { world, tank } = setup();
  const b = shot({ x: 300, speed: 400, radius: 2 });
  const life = tank.life;
  run(world, b, 5);
  expect(b.dead).toBe(true);
  expect(b.endCause).toBe('neutralised');
  expect(tank.life).toBe(life);
});

test('a shot spawned inside the circle is destroyed on its first tick', () => {
  const { world } = setup();
  const b = shot({ x: 10, y: 5, angle: 0 });
  tickBullet(world, b, emptyInput());
  expect(b.dead).toBe(true);
  expect(b.endCause).toBe('neutralised');
});

test("the shielded tank's own shot leaves its shield and flies on", () => {
  const { world } = setup();
  const b = shot({ enemy: false, x: 10, y: 0, angle: 0 });
  run(world, b, 20);
  expect(b.dead).toBe(false);
  expect(b.x).toBeGreaterThan(100);
});

test('a player shot is destroyed by a shielded enemy', () => {
  const { world } = setup();
  const enemy = createTank(world.nextId(), STARTER, 'enemy', 0, 0, 300, 0) as Tank;
  enemy.x = 300;
  enemy.y = 0;
  enemy.shield = 25;
  enemy.shieldDiameter = 100;
  world.field.enemies = [enemy];
  const b = shot({ enemy: false, x: 100, y: 0, angle: 0 });
  run(world, b, 40);
  expect(b.dead).toBe(true);
  expect(b.endCause).toBe('neutralised');
  expect(b.x).toBeLessThan(300);
});

test('a beam keeps the old rule', () => {
  const { world, tank } = setup();
  const b = shot({ kind: 'beam' });
  const before = tank.life;
  tickBullet(world, b, emptyInput());
  expect(b.endCause).not.toBe('neutralised');
  expect(tank.life).toBe(before);
});

test('a blocked shot records a shield-hit fx on the circle with the frame', () => {
  const { world, tank } = setup();
  world.stats.frames = 7;
  const b = shot({});
  run(world, b, 40);
  const records = world.drainFx().filter((r) => r.kind === 'shield-hit');
  expect(records).toHaveLength(1);
  const r = records[0]!;
  expect(Math.hypot(r.x - tank.x, r.y - tank.y)).toBeCloseTo(50, 6);
  expect(r.size).toBe(50);
  expect(r.tankId).toBe(tank.uid);
  expect(r.frame).toBe(7);
  expect(r.angle).toBe(180);
});

// Decision 243: every kind with the audit result of the code before the circle existed.
// true: the old shield cancelled every effect of the kind on the tank, so the circle destroys it.
const EXPECTED: Record<ProjectileKind, boolean> = {
  shell: true,
  seeker: true,
  pierce: true,
  ricochet: true,
  leech: true,
  grow: true,
  push: false,
  rocket: true,
  mine: true,
  seekerMine: true,
  spin: true,
  infect: false,
  star: true,
  cluster: true,
  singularity: false,
  apocalypse: false,
  beam: false,
  healBeam: false,
  whip: false,
  buster: false,
  flak: true,
  sapper: true,
  orbital: true,
  turret: false,
  builder: false,
};

test('the kind table lists every kind with the audited result', () => {
  expect(SHIELD_BLOCKS).toEqual(EXPECTED);
});

for (const [kind, blocked] of Object.entries(EXPECTED) as [ProjectileKind, boolean][]) {
  // Decision 256: a pierce shot is not destroyed; it passes through the circle (tested below).
  if (kind === 'pierce') continue;
  test(`${kind}: an enemy shot in the player's shield is ${blocked ? 'destroyed' : 'left alone'}`, () => {
    const { world } = setup();
    const b = shot({ kind, x: 10, y: 0, angle: 0 });
    expect(shieldBlocksShot(world, b)).toBe(blocked);
    expect(b.dead).toBe(blocked);
    expect(world.drainFx().filter((r) => r.kind === 'shield-hit')).toHaveLength(blocked ? 1 : 0);
  });
}

test('an ink shot passes: its screen effect and status come before the shield check', () => {
  const { world } = setup();
  const b = shot({ x: 10, y: 0, status: 'ink' });
  expect(shieldBlocksShot(world, b)).toBe(false);
});

test("the player's leech passes a shielded enemy (its bubble is made on contact)", () => {
  const { world } = setup();
  const enemy = createTank(world.nextId(), STARTER, 'enemy', 0, 0, 300, 0) as Tank;
  enemy.x = 300;
  enemy.shield = 25;
  enemy.shieldDiameter = 100;
  world.field.enemies = [enemy];
  const b = shot({ kind: 'leech', enemy: false, x: 290, y: 0, angle: 0 });
  expect(shieldBlocksShot(world, b)).toBe(false);
  const plain = shot({ kind: 'shell', enemy: false, x: 290, y: 0, angle: 0 });
  expect(shieldBlocksShot(world, plain)).toBe(true);
  // A shielded enemy that carries a carrier part is still hit there: the shot passes.
  enemy.guns = [{ part: { type: 4013 } } as never];
  const second = shot({ kind: 'shell', enemy: false, x: 290, y: 0, angle: 0 });
  expect(shieldBlocksShot(world, second)).toBe(false);
});

test('shots that only ever harmed the avatar are not blocked by an ally shield', () => {
  const { world } = setup();
  const ally = createTank(world.nextId(), STARTER, 'ally', 0, 0, 300, 0) as Tank;
  ally.x = 300;
  ally.shield = 25;
  ally.shieldDiameter = 100;
  world.allies = [ally];
  for (const kind of ['sapper', 'seekerMine', 'seeker'] as const) {
    const b = shot({ kind, x: 290, y: 0, angle: 0 });
    expect(shieldBlocksShot(world, b)).toBe(false);
  }
  expect(shieldBlocksShot(world, shot({ kind: 'shell', x: 290, y: 0, angle: 0 }))).toBe(true);
});

/** The player's shield plus an ally beside it and a dummy enemy (contact needs one in the field). */
function setupWithAlly(allyX: number) {
  const { world, tank } = setup();
  const ally = createTank(world.nextId(), STARTER, 'ally', 0, 0, allyX, 0) as Tank;
  ally.x = allyX;
  ally.y = 0;
  ally.maxLife = 500;
  ally.life = 500;
  world.allies = [ally];
  world.field.enemies = [createTank(world.nextId(), STARTER, 'enemy', 0, 0, 900, 0) as Tank];
  return { world, tank, ally };
}

test('decision 256: splash of a shell goes off at the circle and spares the shielded tank', () => {
  const { world, tank, ally } = setupWithAlly(120);
  const life = tank.life;
  const allyLife = ally.life;
  const b = shot({ explode: 125, splashDamage: 30 });
  run(world, b, 40);
  expect(b.endCause).toBe('neutralised');
  expect(ally.life).toBeLessThan(allyLife);
  expect(tank.life).toBe(life);
  expect(tank.shield).toBe(25);
});

test('decision 256: a pierce shot splashes at the circle, once, and flies on through it', () => {
  const { world, tank, ally } = setupWithAlly(110);
  const allyLife = ally.life;
  const b = shot({ kind: 'pierce', explode: 75, splashDamage: 30, speed: 10 });
  run(world, b, 20);
  expect(b.dead).toBe(false);
  expect(b.x).toBeLessThan(50);
  expect(ally.life).toBe(allyLife - 30);
  expect(tank.life).toBe(PLAYER_LIFE);
  expect(tank.shield).toBe(25);
  run(world, b, 10);
  expect(ally.life).toBe(allyLife - 30);
  expect(world.drainFx().filter((r) => r.kind === 'shield-hit')).toHaveLength(1);
});

test('decision 256: a pierce shot carries on through the circle to a tank behind', () => {
  const { world, tank, ally } = setupWithAlly(-150);
  world.hitTest = (t, x, y) => t === ally && Math.abs(x - ally.x) < 15 && Math.abs(y) < 15;
  const allyLife = ally.life;
  const b = shot({ kind: 'pierce', speed: 10, damage: 5 });
  run(world, b, 60);
  expect(ally.life).toBeLessThan(allyLife);
  expect(tank.life).toBe(PLAYER_LIFE);
  expect(tank.shield).toBe(25);
});

test('decision 256: a cluster shell bursts into seekers at the circle', () => {
  const { world, tank } = setup();
  const b = shot({ kind: 'cluster', partType: 3018 });
  const before = world.bullets.length;
  run(world, b, 40);
  expect(b.endCause).toBe('neutralised');
  expect(world.bullets.filter((s) => s.kind === 'seeker').length).toBeGreaterThan(0);
  expect(world.bullets.length).toBeGreaterThan(before);
  expect(tank.life).toBe(PLAYER_LIFE);
});

test('decision 256: a flak shot air-bursts at the circle and spares the shielded tank', () => {
  const { world, tank, ally } = setupWithAlly(90);
  const allyLife = ally.life;
  const b = shot({ kind: 'flak', symbol: 1723 });
  run(world, b, 40);
  expect(b.endCause).toBe('neutralised');
  expect(ally.life).toBeLessThan(allyLife);
  expect(tank.life).toBe(PLAYER_LIFE);
  expect(tank.shield).toBe(25);
});

test('review 2, finding 2: a NaN shield diameter falls back to 65 px and never blocks far away', () => {
  const { world, tank } = setup();
  tank.shieldDiameter = Number.NaN;
  const far = shot({ x: 300, y: 0, angle: 0 });
  expect(shieldBlocksShot(world, far)).toBe(false);
  expect(far.dead).toBe(false);
  expect(world.drainFx().filter((r) => r.kind === 'shield-hit')).toHaveLength(0);
  const near = shot({ x: 60, y: 0, angle: 0 });
  expect(shieldBlocksShot(world, near)).toBe(true);
  const records = world.drainFx().filter((r) => r.kind === 'shield-hit');
  expect(records).toHaveLength(1);
  expect(Number.isFinite(records[0]!.x) && Number.isFinite(records[0]!.y)).toBe(true);
  tank.shieldDiameter = Number.POSITIVE_INFINITY;
  expect(shieldBlocksShot(world, shot({ x: 300, y: 0, angle: 0 }))).toBe(false);
});

test('review 2, finding 3: a flak round bursts only once', () => {
  const { world, tank, ally } = setupWithAlly(90);
  tank.shieldDiameter = 100;
  const allyLife = ally.life;
  const b = shot({ kind: 'flak', symbol: 1723, x: 120, speed: 4 });
  run(world, b, 80);
  expect(b.dead).toBe(true);
  expect(allyLife - ally.life).toBe(2);
});

test('review 2, finding 3: a flak round whose timed burst fired does not burst again at the circle', () => {
  const { world, ally } = setupWithAlly(90);
  const allyLife = ally.life;
  const b = shot({ kind: 'flak', symbol: 1723, x: 140, speed: 1 });
  // The timed burst has already gone off; the round is still live.
  (b as { burstFired?: boolean }).burstFired = true;
  run(world, b, 120);
  expect(ally.life).toBe(allyLife);
});

test('review 2 re-check, finding 3: the real timeline fires the timed burst at frame 15, the circle at 18, one burst', () => {
  const { world, ally } = setupWithAlly(90);
  const allyLife = ally.life;
  const b = shot({ kind: 'flak', symbol: 1723, x: 67, speed: 1, radius: 0 });
  const total = world.projectileTimelines.totalFrames(b);
  world.projectileTimelines.initialize(b);
  const lifeAt: number[] = [];
  let endedAt = 0;
  // The game's order: the shot ticks, then the carrier frame advances its art clip.
  for (let frame = 1; frame <= total && !b.dead; frame++) {
    tickBullet(world, b, emptyInput());
    world.projectileTimelines.advance(b);
    lifeAt[frame] = ally.life;
    if (b.dead) endedAt = frame;
  }
  expect(endedAt).toBe(18);
  expect(b.burstFired).toBe(true);
  expect(b.endCause).toBe('neutralised');
  // Timed burst first (frame 15), then the circle contact (frame 18) adds nothing.
  expect(lifeAt[14]).toBe(allyLife);
  expect(lifeAt[15]).toBe(allyLife - 2);
  expect(ally.life).toBe(allyLife - 2);
});

test('review 2, finding 4: a stationary mine outside the circle is not moved into it', () => {
  const { world, tank } = setup();
  const b = shot({ kind: 'mine', x: 60, y: 0, speed: 10, angle: 0 });
  b.movementEnabled = false;
  for (let i = 0; i < 4; i++) tickBullet(world, b, emptyInput());
  expect(b.dead).toBe(false);
  expect(tank.life).toBe(PLAYER_LIFE);
});

test('review 2, finding 4: splash goes off at the first contact point on the circle', () => {
  const { world, ally } = setupWithAlly(90);
  const allyLife = ally.life;
  // Steps 53 -> 43: it crosses the rim (x=50) mid-frame and ends the frame inside the circle.
  // Splash reach is 40 * 1.15 = 46: from the rim the ally at 90 is hit (40), from 43 it is not (47).
  const b = shot({ explode: 40, splashDamage: 30, x: 203, speed: 10, radius: 0 });
  run(world, b, 40);
  expect(b.endCause).toBe('neutralised');
  expect(ally.life).toBe(allyLife - 30);
});

function twoShieldsCase(farFirst: boolean) {
  const { world, tank } = setup();
  tank.shield = 0;
  tank.y = 900; // out of every splash and shield
  const make = (x: number, y: number, shield: number) => {
    const t = createTank(world.nextId(), STARTER, 'ally', 0, 0, x, y) as Tank;
    t.x = x;
    t.y = y;
    t.maxLife = 500;
    t.life = 500;
    t.shield = shield;
    t.shieldDiameter = 100;
    return t;
  };
  const near = make(100, 30, 25);
  const far = make(108, -30, 25);
  const behind = make(-82, 0, 0);
  world.allies = farFirst ? [far, near, behind] : [near, far, behind];
  world.field.enemies = [createTank(world.nextId(), STARTER, 'enemy', 0, 0, 900, 0) as Tank];
  // The reviewer's 3004 shell: x 56 -> 68 at y = 0; the circle at (100, 30) is reached first.
  const b = shot({ explode: 125, splashDamage: 30, x: 68, y: 0, angle: 0, speed: 12, radius: 0 });
  b.shieldFrom = { x: 56, y: 0 };
  expect(shieldBlocksShot(world, b)).toBe(true);
  return { b, behind, near, far };
}

test('review 2 re-check, finding 4: with two circles reached in one step the first in travel wins', () => {
  for (const farFirst of [false, true]) {
    const { b, behind } = twoShieldsCase(farFirst);
    // The burst goes off on the nearer circle (x = 60), not the farther one (x = 68 or so), within
    // reach of the tank behind (142 from 60, 150 from the other).
    expect(b.x).toBeCloseTo(60, 0);
    expect(behind.life).toBe(470);
  }
});

test('decision 256: an infection shot still infects a shielded tank', () => {
  const { world, tank } = setup();
  world.field.enemies = [createTank(world.nextId(), STARTER, 'enemy', 0, 0, 900, 0) as Tank];
  world.hitTest = (t) => t === tank;
  const b = shot({ kind: 'infect', symbol: 15, status: 'infect', x: 10, y: 0, angle: 0 });
  tickBullet(world, b, emptyInput());
  expect(b.endCause).not.toBe('neutralised');
  expect(tank.status.infect).toBeGreaterThan(0);
});
