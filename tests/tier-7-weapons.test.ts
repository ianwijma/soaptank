import { expect, test } from 'bun:test';
import { SIMULATION_BOX } from '../src/game/core/constants';
import type { Projectile, TankDesign } from '../src/game/core/types';
import { PARTS, STARTER, partById } from '../src/game/data/catalog';
import { WEAPONS } from '../src/game/data/weapons';
import { decodeTankCode, encodeTankCode } from '../src/game/services/tank-code';
import { partUnlocked } from '../src/game/core/part-unlocks';
import { createProjectile } from '../src/game/simulation/create-projectile';
import { tickBullet } from '../src/game/simulation/projectiles';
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
const live = (world: World, kind: Projectile['kind']) =>
  world.bullets.filter((b) => !b.dead && b.kind === kind);

test('the three new weapons are tier 7 parts for class 7, in the catalog and in tank codes', async () => {
  const rows = [2023, 2024, 3018].map((id) => partById(id)!);
  expect(rows.map((p) => [p.id, p.name, p.gp, p.bp, p.classCost, p.lower, p.tier])).toEqual([
    [2023, 'Rail Driver', 6, 4, 7, false, 7],
    [2024, 'Prism Beam', 7, 5, 7, false, 7],
    [3018, 'Cluster Barrage', 6, 5, 7, false, 7],
  ]);
  // The three of this file and the Gunship Bay (tests/gunship-singularity.test.ts).
  expect(PARTS.filter((p) => p.id >= 2000 && p.tier === 7)).toHaveLength(4);
  expect(partUnlocked(2023, 6)).toBe(false);
  expect(partUnlocked(2023, 7)).toBe(true);
  const design = {
    ...STARTER,
    parts: [
      STARTER.parts[0],
      ...rows.map((p, i) => ({ ...STARTER.parts[1], key: `${i + 2}_mc`, type: p.id })),
    ],
  };
  const decoded = await decodeTankCode(await encodeTankCode(design));
  expect(decoded.parts.map((p) => p.type)).toEqual([STARTER.parts[0].type, 2023, 2024, 3018]);
});

test('Rail Driver charges for 40 frames, then fires a slug that pierces every enemy and bounces once', () => {
  const { world } = setup(2023);
  const gun = world.player.guns[0];
  world.fireGun(world.player, gun, emptyInput());
  expect(world.bullets).toHaveLength(0);
  step(world, 39);
  expect(world.bullets).toHaveLength(0);
  step(world, 3);
  const slug = world.bullets[0];
  expect(world.bullets).toHaveLength(1);
  expect(slug).toMatchObject({
    kind: 'pierce',
    speed: 30,
    damage: 60,
    partType: 2023,
    maxBounces: 1,
  });
  expect(WEAPONS[2023]).toMatchObject({ rate: 160, charge: 40 });
});

test('the Rail Driver slug passes through two enemies in a row, then turns once at the wall', () => {
  const { world, enemy } = setup(2023, 100);
  const second = fixtureEnemy(
    world.nextId(),
    { ...STARTER, avatar: false, life: 5000, speed: 0 },
    200,
    0,
    5000,
    5000,
  );
  second.guns = [];
  world.field.enemies.push(second);
  importActorFixtures(world);
  const slug = createProjectile(world.nextId(), {
    owner: world.player.uid,
    enemy: false,
    kind: 'pierce',
    symbol: 1728,
    x: 40,
    y: 0,
    angle: 0,
    speed: 30,
    damage: 60,
    maxBounces: 1,
  });
  world.addBullet(slug);
  for (let i = 0; i < 12; i++) tickBullet(world, slug, emptyInput());
  expect([enemy.life, second.life]).toEqual([5000 - 60, 5000 - 60]);
  expect(slug.dead).toBe(false);
  // The first wall contact turns it back; it is no miss, and what it passed can be hit again.
  for (let i = 0; i < 20 && !slug.bounces; i++) tickBullet(world, slug, emptyInput());
  expect(slug.bounces).toBe(1);
  expect(slug.dead).toBe(false);
  expect(Math.cos((slug.angle * Math.PI) / 180)).toBeLessThan(-0.99);
  expect(world.stats.friendlyMissed).toBe(0);
  for (let i = 0; i < 40; i++) tickBullet(world, slug, emptyInput());
  expect(second.life).toBe(5000 - 120);
  // The second wall contact ends it.
  for (let i = 0; i < 40 && !slug.dead; i++) tickBullet(world, slug, emptyInput());
  expect(slug.dead).toBe(true);
  expect(slug.bounces).toBe(1);
});

test('Prism Beam holds three beams at -15, 0 and +15 degrees that reach 520 pixels and hit every 3 frames', () => {
  const { world, enemy } = setup(2024, 300);
  // A field twice as wide, so that the wall is farther away than the reach.
  world.field.scale = 2;
  step(world, 6, true);
  const beams = live(world, 'beam');
  expect(beams).toHaveLength(3);
  expect(beams.every((b) => b.partType === 2024 && b.damage === 1)).toBe(true);
  const base = beams[1].angle;
  expect(beams.map((b) => Math.round(b.angle - base))).toEqual([-15, 0, 15]);
  // The side beams meet no wall or enemy: they are as long as the weapon reaches. The middle beam
  // ends at the enemy.
  expect([beams[0].beamLength, beams[2].beamLength]).toEqual([520, 520]);
  expect(beams[1].beamLength).toBeLessThan(300);
  // Only the middle beam crosses the enemy: one point for every 3 frames of contact.
  const before = enemy.life;
  step(world, 30, true);
  const lost = before - enemy.life;
  expect(lost).toBeGreaterThanOrEqual(9);
  expect(lost).toBeLessThanOrEqual(10);
  step(world, 1, false);
  world.stopPrimaryFire();
  expect(live(world, 'beam')).toHaveLength(0);
  expect(world.player.guns[0].beamRefs).toBeUndefined();
});

test('Cluster Barrage bursts into its seekers on the first enemy it hits, before the fuse (decision 59)', () => {
  const { world } = setup(3018, 60);
  world.fireGun(world.player, world.player.guns[0], east);
  const shell = world.bullets[0];
  expect(shell.kind).toBe('cluster');
  let frames = 0;
  while (!shell.dead && frames < 39) {
    step(world, 1);
    frames++;
  }
  expect(shell.dead).toBe(true);
  expect(frames).toBeLessThan(40);
  // The ring is born next to the enemy, so some seekers may have landed in the same frame.
  expect(live(world, 'seeker').length).toBeGreaterThan(0);
});

test('Cluster Barrage fires a heavy shell that bursts after 40 frames into 6 homing seekers', () => {
  const { world, enemy } = setup(3018, 380);
  enemy.y = 150;
  world.hitTest = () => false;
  world.fireGun(world.player, world.player.guns[0], east);
  const shell = world.bullets[0];
  expect(shell).toMatchObject({ kind: 'cluster', speed: 7, damage: 40, radius: 6, partType: 3018 });
  step(world, 40);
  expect(shell.dead).toBe(false);
  expect(live(world, 'seeker')).toHaveLength(0);
  step(world, 1);
  const seekers = live(world, 'seeker');
  expect(shell.dead).toBe(true);
  expect(seekers).toHaveLength(6);
  expect(seekers.every((s) => !s.enemy && s.damage === 12 && s.speed === 6 && s.life <= 120)).toBe(
    true,
  );
  expect(seekers.every((s) => s.targetId === enemy.uid)).toBe(true);
  // They hunt the enemy: after a few frames every seeker turned toward it.
  step(world, 4);
  const turned = live(world, 'seeker').map((s) => Math.round(s.angle));
  // The ring starts 12 pixels wide, so the angles differ a little; none still points the way it was born.
  expect(Math.max(...turned) - Math.min(...turned)).toBeLessThan(20);
  expect(turned[0]).not.toBe(0);
});
