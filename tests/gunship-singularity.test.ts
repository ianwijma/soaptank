import { expect, test } from 'bun:test';
import { SIMULATION_BOX } from '../src/game/core/constants';
import type { TankDesign } from '../src/game/core/types';
import { STARTER, partById } from '../src/game/data/catalog';
import allyData from '../src/game/data/allies.json';
import { WEAPONS } from '../src/game/data/weapons';
import { decodeTankCode, encodeTankCode } from '../src/game/services/tank-code';
import { partUnlocked } from '../src/game/core/part-unlocks';
import { createProjectile } from '../src/game/simulation/create-projectile';
import { World, emptyInput } from '../src/game/simulation/world';
import { importActorFixtures } from './fixtures/actor-attachments';
import { fixtureEnemy } from './fixtures/fixture-enemy';

const armed = (type: number): TankDesign => ({
  ...STARTER,
  parts: [STARTER.parts[0], { ...STARTER.parts[1], type }],
});
/** A world whose avatar carries one weapon, with a still enemy `distance` pixels to the east. */
function setup(type: number, distance = 300) {
  const world = new World([], [armed(type)], 1);
  world.player.life = 1000;
  const enemy = fixtureEnemy(
    world.nextId(),
    { ...STARTER, avatar: false, life: 5000, speed: 0 },
    distance,
    0,
    5000,
    5000,
  );
  enemy.guns = [];
  world.field.enemies = [enemy];
  importActorFixtures(world);
  // The enemy is a 24 pixel box: contact is where a point lies inside it.
  world.hitTest = (tank, x, y) =>
    tank !== world.player && Math.abs(x - tank.x) <= 24 && Math.abs(y - tank.y) <= 24;
  return { world, enemy };
}
const east = { ...emptyInput(), aim: { x: SIMULATION_BOX.cx + 300, y: SIMULATION_BOX.cy } };
const step = (world: World, count: number, fire = false) => {
  for (let i = 0; i < count; i++) world.step({ ...east, fire });
};
const gunships = (world: World) =>
  world.allies.filter((a) => a.design.id === allyData.gunship.id && !a.dead);

test('the two new weapons are parts of tier 7 and 8, in the catalog and in tank codes', async () => {
  const rows = [3019, 3020].map((id) => partById(id)!);
  expect(rows.map((p) => [p.id, p.name, p.gp, p.bp, p.classCost, p.lower, p.tier])).toEqual([
    [3019, 'Gunship Bay', 7, 6, 7, false, 7],
    [3020, 'Singularity', 9, 6, 8, false, 8],
  ]);
  expect(partUnlocked(3019, 6)).toBe(false);
  expect(partUnlocked(3019, 7)).toBe(true);
  expect(partUnlocked(3020, 7)).toBe(false);
  expect(partUnlocked(3020, 8)).toBe(true);
  const design = {
    ...STARTER,
    parts: [
      STARTER.parts[0],
      ...rows.map((p, i) => ({ ...STARTER.parts[1], key: `${i + 2}_mc`, type: p.id })),
    ],
  };
  const decoded = await decodeTankCode(await encodeTankCode(design));
  expect(decoded.parts.map((p) => p.type)).toEqual([STARTER.parts[0].type, 3019, 3020]);
});

test('Gunship Bay launches a gunship ally of 60 life and keeps at most four alive', () => {
  const { world } = setup(3019);
  const gun = world.player.guns[0];
  expect(WEAPONS[3019].rate).toBe(300);
  world.fireGun(world.player, gun, east);
  expect(gunships(world)).toHaveLength(1);
  const ship = gunships(world)[0];
  expect([ship.life, ship.maxLife]).toEqual([60, 60]);
  expect(ship.guns.map((g) => g.part.type).sort()).toEqual([6001, 7002, 7003]);
  for (let i = 0; i < 8; i++) world.fireGun(world.player, gun, east);
  expect(gunships(world)).toHaveLength(4);
  // A gunship that is lost is replaced by the next launch.
  world.damage(gunships(world)[0], 1000);
  step(world, 2);
  expect(gunships(world)).toHaveLength(3);
  world.fireGun(world.player, gun, east);
  expect(gunships(world)).toHaveLength(4);
  // The older allies keep their own life of 15.
  expect(allyData.swarm.life).toBe(15);
  expect(allyData.mine.life).toBe(15);
});

test('a gunship fires its machine gun and its seekers at the enemy', () => {
  const { world, enemy } = setup(3019, 200);
  world.fireGun(world.player, world.player.guns[0], east);
  const ship = gunships(world)[0];
  ship.x = 0;
  ship.y = 0;
  const seen = new Set<number>();
  for (let i = 0; i < 100; i++) {
    world.step(east);
    for (const b of world.bullets)
      if (!b.enemy && b.partType !== undefined && [7002, 7003].includes(b.partType))
        seen.add(b.partType);
  }
  expect([...seen].sort()).toEqual([7002, 7003]);
  expect(enemy.life).toBeLessThan(5000);
});

test('Singularity fires a slow orb of speed 2 that lives 180 frames', () => {
  const { world } = setup(3020, 900);
  expect(WEAPONS[3020]).toMatchObject({
    rate: 400,
    speed: 2,
    damage: 2,
    explode: 200,
    splashDamage: 60,
  });
  world.fireGun(world.player, world.player.guns[0], east);
  const orb = world.bullets[0];
  expect(orb).toMatchObject({
    kind: 'singularity',
    speed: 2,
    damage: 2,
    partType: 3020,
    enemy: false,
  });
  step(world, 179);
  expect(orb.dead).toBe(false);
  step(world, 2);
  expect(orb.dead).toBe(true);
});

test('Singularity pulls enemies within 220 pixels by 3 pixels a frame, hurts on touch, then explodes', () => {
  const { world, enemy } = setup(3020, 0);
  const near = fixtureEnemy(
    world.nextId(),
    { ...STARTER, avatar: false, life: 5000, speed: 0 },
    0,
    0,
    5000,
    5000,
  );
  near.guns = [];
  const far = fixtureEnemy(
    world.nextId(),
    { ...STARTER, avatar: false, life: 5000, speed: 0 },
    0,
    0,
    5000,
    5000,
  );
  far.guns = [];
  world.field.enemies = [enemy, near, far];
  importActorFixtures(world);
  const orb = createProjectile(world.nextId(), {
    owner: world.player.uid,
    enemy: false,
    kind: 'singularity',
    symbol: 1794,
    x: 0,
    y: 0,
    angle: 0,
    speed: 0,
    damage: 2,
    partType: 3020,
  });
  world.addBullet(orb);
  enemy.x = 100;
  enemy.y = 0;
  near.x = 0;
  near.y = 200;
  far.x = 300;
  far.y = 0;
  const tickOnce = () => world.step({ ...emptyInput() });
  tickOnce();
  tickOnce();
  // Inside 220 pixels: each moves 3 pixels toward the orb every frame; outside it stays.
  expect(Math.round(enemy.x)).toBe(97);
  expect(Math.round(near.y)).toBe(197);
  expect(far.x).toBe(300);
  // Pulled to the orb, the enemies lose 2 life every 6 frames.
  for (let i = 0; i < 60; i++) tickOnce();
  expect(enemy.x).toBeLessThan(5);
  expect(5000 - enemy.life).toBeGreaterThan(0);
  expect((5000 - enemy.life) % 2).toBe(0);
  const lost = 5000 - enemy.life;
  expect(lost).toBeLessThanOrEqual(2 * Math.ceil(61 / 6));
  // At the end of its life the orb explodes: 60 damage within 200 pixels, none beyond.
  orb.age = 179;
  const before = [enemy.life, far.life];
  far.x = 150;
  tickOnce();
  expect(orb.dead).toBe(true);
  expect(before[0] - enemy.life).toBeGreaterThanOrEqual(60);
  expect(before[1] - far.life).toBe(60);
  far.life = 5000;
});

test('an enemy Singularity pulls the avatar toward it and hurts it', () => {
  const { world } = setup(3020, 900);
  const player = world.player;
  const orb = createProjectile(world.nextId(), {
    owner: 99999,
    enemy: true,
    kind: 'singularity',
    symbol: 1794,
    x: player.x + 150,
    y: player.y,
    angle: 90,
    speed: 0,
    damage: 2,
    partType: 3020,
  });
  world.addBullet(orb);
  world.hitTest = (tank, x, y) =>
    Math.abs(x - tank.x) <= 24 && Math.abs(y - tank.y) <= 24 && tank === player;
  step(world, 1);
  const start = player.x;
  step(world, 20);
  // The avatar is pulled toward the orb (east), at most 3 pixels a frame.
  expect(player.velocity.x).toBeGreaterThan(0);
  expect(player.velocity.x).toBeLessThanOrEqual(3.0001);
  expect(player.x - start).toBeGreaterThan(20);
  expect(player.x - start).toBeLessThanOrEqual(61);
  // Dragged to the orb, it is hurt: 2 every 6 frames.
  step(world, 60);
  expect(player.life).toBeLessThan(1000);
});
