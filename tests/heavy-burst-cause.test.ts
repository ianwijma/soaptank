import { importAvatarFixture } from '../tools/fixtures/avatar-attachments';
import { importActorFixtures } from './fixtures/actor-attachments';
import { convertDrones } from '../src/game/simulation/converter';
import { createTank } from '../src/game/simulation/tank';
import { tickGuns } from '../src/game/simulation/weapons';
import { expect, test } from 'bun:test';
import type { FxEndCause, Projectile } from '../src/game/core/types';
import { STARTER } from '../src/game/data/catalog';
import { createProjectile } from '../src/game/simulation/create-projectile';
import { tickBullet } from '../src/game/simulation/projectiles';
import { fixtureEnemy } from './fixtures/fixture-enemy';
import { World, emptyInput } from '../src/game/simulation/world';

function setup(struckPart: boolean) {
  const world = new World([], [], 10);
  world.fxEnabled = true;
  const target = fixtureEnemy(world.nextId(), { ...STARTER, avatar: false, life: 100 });
  world.field.enemies = [target];
  importActorFixtures(world);
  world.hitTest = (tank) => tank === target;
  // A shield or forcefield contact touches no single part (decision 156).
  world.hitPart = () => struckPart;
  return { world, target };
}
function heavy(world: World, options: Partial<Projectile> = {}) {
  const bullet = createProjectile(world.nextId(), {
    owner: world.player.uid,
    enemy: false,
    kind: 'shell',
    symbol: 1721,
    x: 0,
    y: 0,
    angle: 0,
    speed: 0,
    damage: 10,
    radius: 6,
    partType: 2002,
    ...options,
  });
  world.runtimeFor(world.field).bullets.push(bullet);
  return bullet;
}
const bursts = (world: World) => world.drainFx().filter((r) => r.kind === 'burst');

test('a heavy shot that hits an unshielded tank ends with one burst, cause hit', () => {
  const { world } = setup(true);
  const bullet = heavy(world);
  tickBullet(world, bullet, emptyInput());
  expect(bullet.dead).toBe(true);
  world.removeBullet(bullet, bullet.endCause ?? null);
  const found = bursts(world);
  expect(found.length).toBe(1);
  expect(found[0].cause).toBe('hit');
  expect(found[0].size).toBe(6);
});

test('a heavy shot stopped by a shield ends with one burst, cause neutralised', () => {
  const { world } = setup(false);
  const bullet = heavy(world);
  tickBullet(world, bullet, emptyInput());
  expect(bullet.dead).toBe(true);
  world.removeBullet(bullet, bullet.endCause ?? null);
  const found = bursts(world);
  expect(found.length).toBe(1);
  expect(found[0].cause).toBe('neutralised');
});

test('a heavy shot that flies out of bounds ends with one burst, cause leave', () => {
  const { world } = setup(true);
  world.hitTest = () => false;
  const bullet = heavy(world, { x: 100000, y: 100000 });
  tickBullet(world, bullet, emptyInput());
  expect(bullet.dead).toBe(true);
  world.removeBullet(bullet, bullet.endCause ?? null);
  const found = bursts(world);
  expect(found.length).toBe(1);
  expect(found[0].cause).toBe('leave');
});

test('a heavy shot whose life runs out leaves, and a removal with no cause emits no burst', () => {
  const { world } = setup(true);
  const spent = heavy(world, { life: 1 });
  tickBullet(world, spent, emptyInput());
  world.removeBullet(spent, spent.endCause ?? null);
  const plain = heavy(world);
  world.removeBullet(plain, null);
  expect(bursts(world).map((r) => r.cause)).toEqual(['leave']);
});

test('a light shot emits no burst', () => {
  const { world } = setup(true);
  const bullet = heavy(world, { radius: 3, partType: 2001 });
  world.removeBullet(bullet, 'hit');
  expect(bursts(world)).toEqual([]);
});

test('every path that ends a heavy shot in the frame sweep leaves a cause', () => {
  const ends: [string, boolean, Partial<Projectile>, FxEndCause][] = [
    ['hit', true, {}, 'hit'],
    ['shield', false, {}, 'neutralised'],
    ['wall', true, { x: 100000, y: 100000 }, 'leave'],
    ['life', true, { life: 1 }, 'leave'],
    [
      'bounce-less pierce at the wall',
      true,
      { kind: 'pierce', partType: 3008, x: 100000, y: 100000 },
      'leave',
    ],
  ];
  for (const [, struckPart, options, cause] of ends) {
    const { world } = setup(struckPart);
    if (options.x !== undefined || options.life !== undefined) world.hitTest = () => false;
    const bullet = heavy(world, options);
    world.step(emptyInput());
    const found = bursts(world);
    expect(found.length).toBe(1);
    expect(found[0].cause).toBe(cause);
    expect(world.bullets).not.toContain(bullet);
  }
});

test('the sweep meets a heavy shot with no cause: it ends without a burst', () => {
  const { world } = setup(true);
  const bullet = heavy(world);
  bullet.dead = true;
  world.step(emptyInput());
  expect(world.bullets).not.toContain(bullet);
  expect(bursts(world)).toEqual([]);
});

test('a big shot that is not heavy emits no burst: turret expiry, cluster fuse, singularity', () => {
  const { world } = setup(true);
  world.hitTest = () => false;
  const turret = heavy(world, {
    kind: 'turret',
    radius: 8,
    partType: undefined,
    turretHome: undefined,
  });
  tickBullet(world, turret, emptyInput());
  expect(turret.dead).toBe(true);
  expect(turret.endCause).toBe('leave');
  const cluster = heavy(world, { kind: 'cluster', radius: 6, partType: 3018, age: 100 });
  tickBullet(world, cluster, emptyInput());
  expect(cluster.dead).toBe(true);
  expect(cluster.endCause).toBe('leave');
  const orb = heavy(world, { kind: 'singularity', radius: 6, partType: 3020, age: 1000 });
  tickBullet(world, orb, emptyInput());
  expect(orb.dead).toBe(true);
  expect(orb.endCause).toBe('leave');
  const apocalypse = heavy(world, { kind: 'apocalypse', radius: 12, partType: 3017 });
  world.removeBullet(apocalypse, 'neutralised');
  for (const shot of [turret, cluster, orb]) world.removeBullet(shot, shot.endCause!);
  expect(bursts(world)).toEqual([]);
});

test('grow, bubble-buster and converter set their cause on the shot they end', () => {
  const { world } = setup(true);
  world.hitTest = () => false;
  const grow = heavy(world, { kind: 'grow', radius: 7, partType: 2015, artAlpha: 0 });
  tickBullet(world, grow, emptyInput());
  expect(grow.endCause).toBe('leave');
  expect(world.bullets).not.toContain(grow);
  // A shot a bubble-buster deflected, out of bounds: its cause is leave, and a heavy one bursts.
  const deflected = heavy(world, { x: 100000, y: 100000, deflected: { x: 1, y: 0 } });
  tickBullet(world, deflected, emptyInput());
  expect(deflected.endCause).toBe('leave');
  world.removeBullet(deflected, deflected.endCause ?? null);
  expect(bursts(world).map((r) => r.cause)).toEqual(['leave']);
  // The converter takes out the shots queued for removal, neutralised.
  const queued = heavy(world, { removeAfterFrame: true });
  convertDrones(world, world.player);
  expect(queued.endCause).toBe('neutralised');
  expect(bursts(world).map((r) => r.cause)).toEqual(['neutralised']);
});

test('explode() neutralises the hostile destroyable shots it reaches, and a heavy one is not one of them', () => {
  const { world } = setup(true);
  const seeker = heavy(world, {
    enemy: true,
    kind: 'seeker',
    symbol: 2016,
    radius: 2,
    partType: undefined,
  });
  const shell = heavy(world, { enemy: true, x: 1, y: 0 });
  world.explode(heavy(world, { x: 0, y: 0 }), 60, 2);
  expect(seeker.endCause).toBe('neutralised');
  expect(world.bullets).not.toContain(seeker);
  // a heavy shell is not destroyable: it flies on and does not burst
  expect(world.bullets).toContain(shell);
  expect(bursts(world)).toEqual([]);
});

test('Area Burst (3003) and the neutralizer (4023) give the shots they remove the cause neutralised', () => {
  const emp = setup(true);
  emp.world.player = createTank(
    emp.world.nextId(),
    {
      ...STARTER,
      parts: [STARTER.parts[0], { ...STARTER.parts[1], type: 3003, key: 'g0', x: 0, y: 0 }],
    },
    'player',
  );
  importAvatarFixture(emp.world);
  const gun = emp.world.player.guns[0],
    pos = emp.world.muzzle(emp.world.player, gun);
  const seeker = heavy(emp.world, {
    enemy: true,
    kind: 'seeker',
    symbol: 2016,
    radius: 2,
    partType: undefined,
    x: pos.x,
    y: pos.y,
  });
  emp.world.fireGun(emp.world.player, gun, emptyInput());
  expect(seeker.endCause).toBe('neutralised');
  expect(emp.world.bullets).not.toContain(seeker);
  expect(bursts(emp.world)).toEqual([]);
  // The neutralizer takes the apocalypse: it is big but not heavy, so no burst either.
  const nz = setup(true);
  const owner = createTank(
    nz.world.nextId(),
    {
      ...STARTER,
      avatar: false,
      parts: [STARTER.parts[0], { ...STARTER.parts[1], type: 4023, key: 'g0', x: 0, y: 0 }],
    },
    'enemy',
  );
  const apocalypse = heavy(nz.world, { kind: 'apocalypse', radius: 12, partType: 3017 });
  nz.world.runtimeFor(nz.world.field).apocalypse = true;
  tickGuns(nz.world, owner, emptyInput());
  expect(apocalypse.endCause).toBe('neutralised');
  expect(nz.world.bullets).not.toContain(apocalypse);
  expect(bursts(nz.world)).toEqual([]);
});
