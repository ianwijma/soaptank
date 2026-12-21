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

test('decision 256: an infection shot still infects a shielded tank', () => {
  const { world, tank } = setup();
  world.field.enemies = [createTank(world.nextId(), STARTER, 'enemy', 0, 0, 900, 0) as Tank];
  world.hitTest = (t) => t === tank;
  const b = shot({ kind: 'infect', symbol: 15, status: 'infect', x: 10, y: 0, angle: 0 });
  tickBullet(world, b, emptyInput());
  expect(b.endCause).not.toBe('neutralised');
  expect(tank.status.infect).toBeGreaterThan(0);
});
