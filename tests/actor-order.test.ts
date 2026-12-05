import { importActorFixtures } from './fixtures/actor-attachments';
import { expect, test } from 'bun:test';
import { World, emptyInput } from '../src/game/simulation/world';
import { createTank } from '../src/game/simulation/tank';
import { BOSSES, STARTER } from '../src/game/data/catalog';
import { WEAPONS } from '../src/game/data/weapons';
import { FIELD_RADIUS } from '../src/game/core/constants';
import { applyProjectileStatus } from '../src/game/simulation/status';

// An enemy's life, speed and reward come from its build, so the fixture sets its own: 100 life
// and no bubbles. It stands still (the stationary flag) unless `moving`, and then moves by the
// calculated tier 1 speed, 2.8 pixels a frame.
function setup(weapon = 4001, moving = false) {
  const world = new World([], [], 1);
  world.player.life = 40;
  world.hitTest = () => false;
  world.player.x = -200;
  const design = {
    ...STARTER,
    avatar: false,
    parts: [STARTER.parts[0], { ...STARTER.parts[1], type: weapon }],
  };
  const tank = createTank(world.nextId(), design, 'enemy', 100, 0, 100);
  tank.reward = 0;
  tank.movement.stationary = !moving;
  world.field.enemies = [tank];
  importActorFixtures(world);
  return { world, tank };
}

test('an infected enemy moves and fires before its final infection tick', () => {
  const { world, tank } = setup(4001, true);
  tank.life = 1;
  tank.status.infect = Infinity;
  tank.infectCounter = 11;
  tank.guns[0].counter = WEAPONS[4001].rate - 1;
  world.step(emptyInput());
  expect(tank.x).toBe(102.8);
  expect(tank.dead).toBe(true);
  const bullet = world.bullets.find((bullet) => bullet.owner === tank.uid)!;
  expect(bullet).toBeDefined();
  expect(bullet.age).toBe(1);
});

test('jam and sticky reset before parts and movement, while weaken still covers infection that frame', () => {
  const { world, tank } = setup(4001, true);
  tank.status.jam = 1;
  tank.status.sticky = 1;
  tank.status.weaken = 1;
  tank.status.infect = Infinity;
  tank.infectCounter = 11;
  tank.guns[0].counter = WEAPONS[4001].rate - 1;
  world.step(emptyInput());
  expect(tank.x).toBe(102.8);
  expect(tank.life).toBe(98);
  expect(tank.status.weaken).toBe(0);
  expect(world.bullets.some((bullet) => bullet.owner === tank.uid)).toBe(true);
});

test('an ordinary enemy with a B id counts sticky down, moves and is bound by the field edge', () => {
  // Boss treatment comes from `Tank.boss` (the game's own boss encounter), not from the id.
  for (const id of ['B2-local', 'B1-local']) {
    const { world, tank } = setup(4001, true);
    tank.design = { ...tank.design, id };
    tank.status.sticky = 3;
    world.step(emptyInput());
    expect(tank.status.sticky).toBe(2);
    expect(tank.boss).toBe(false);
    // It moves by its calculated speed, slowed to 30% by the sticky shot (0.84, in twips 0.8).
    expect(tank.x).toBe(100.8);
    tank.x = FIELD_RADIUS + 10;
    world.step(emptyInput());
    expect(tank.dead).toBe(true);
    expect(world.stats.sumo).toBe(1);
  }
});

test('the game`s own boss keeps its sticky shot, is held at the centre and leaves no sumo', () => {
  const { world, tank } = setup(4001, true);
  const boss = createTank(
    world.nextId(),
    BOSSES[0],
    'enemy',
    100,
    0,
    undefined,
    undefined,
    world,
    true,
  );
  world.field.enemies = [boss];
  importActorFixtures(world);
  boss.status.sticky = 3;
  world.step(emptyInput());
  expect(tank.boss).toBe(false);
  expect(boss.status.sticky).toBe(3);
  expect([boss.x, boss.y]).toEqual([0, 0]);
  boss.x = FIELD_RADIUS + 10;
  world.step(emptyInput());
  expect(world.stats.sumo).toBe(0);
});

test('stun recovery skips boundary checks for the entire reset frame and keeps protection maintenance active', () => {
  const { world, tank } = setup();
  tank.x = FIELD_RADIUS + 10;
  tank.status.stun = 1;
  tank.shield = 2;
  world.step(emptyInput());
  expect(tank.dead).toBe(false);
  expect(tank.status.stun).toBe(0);
  expect(tank.shield).toBe(1);
  expect(world.stats.sumo).toBe(0);
  world.step(emptyInput());
  expect(world.stats.sumo).toBe(1);
  expect(tank.dead).toBe(true);
});

test('ally escape bypasses shields and forcefields and drops its reward without enemy kill credit', () => {
  const { world } = setup();
  const ally = createTank(
    world.nextId(),
    {
      ...STARTER,
      avatar: false,
      speed: 0,
      reward: 5,
      parts: [STARTER.parts[0], { ...STARTER.parts[1], type: 5005 }],
    },
    'ally',
    FIELD_RADIUS + 10,
    0,
  );
  ally.shield = 100;
  const rewards: number[] = [];
  const drop = world.dropBubbles.bind(world);
  world.dropBubbles = (pos, amount) => {
    rewards.push(amount);
    drop(pos, amount);
  };
  world.allies.push(ally);
  importActorFixtures(world);
  world.step(emptyInput());
  expect(ally.dead).toBe(true);
  expect(ally.life).toBe(0);
  expect(world.allies).toContain(ally);
  expect(ally.displayChildren).toEqual([]);
  expect(rewards).toEqual([5]);
  expect(world.stats.kills).toBe(0);
  world.step(emptyInput());
  expect(world.allies).toEqual([]);
});

test('a spawner appends enemies to the live actor loop, so their first Run is immediate', () => {
  const { world, tank } = setup(4003);
  tank.guns[0].counter = WEAPONS[4003].rate - 1;
  world.step(emptyInput());
  expect(world.field.enemies.length).toBe(2);
  expect(world.field.enemies[1].age).toBe(1);
});

test('rotating weapon phases use active part calls and retain mounted rotation through jam and stun', () => {
  const { world, tank } = setup(4015);
  tank.age = 1234;
  tank.guns[0].angle = 30;
  for (let i = 0; i < 100; i++) world.step(emptyInput());
  expect(tank.guns[0].angle).toBe(30);
  expect(world.bullets).toEqual([]);
  world.step(emptyInput());
  expect(tank.guns[0].angle).toBe(35);
  const cycle = { ...tank.guns[0].rotatingCycle! };
  applyProjectileStatus(world, tank, 'jam', 3);
  for (let i = 0; i < 3; i++) world.step(emptyInput());
  expect(tank.guns[0].rotatingCycle).toEqual(cycle);
  applyProjectileStatus(world, tank, 'stun', 2);
  for (let i = 0; i < 3; i++) world.step(emptyInput());
  expect(tank.guns[0].rotatingCycle).toEqual(cycle);
  world.step(emptyInput());
  expect(tank.guns[0].angle).toBe(40);
});

test('suppression volleys retain the separate 120-call delay and five-call spacing', () => {
  const { world, tank } = setup(4017);
  const shots: number[] = [];
  const insert = world.addBullet.bind(world);
  let frame = 0;
  world.addBullet = (bullet) => {
    shots.push(frame);
    return insert(bullet);
  };
  for (frame = 1; frame <= 310; frame++) world.step(emptyInput());
  expect(shots).toEqual([124, 129, 134, 139, 144, 149, 154, 159, 164, 169, 174, 298, 303, 308]);
  expect(tank.guns[0].suppressionCycle?.delay).toBe(-16);
});

test('destination enemy boundaries and death drops intentionally use the outgoing wrapper', () => {
  const { world, tank } = setup();
  world.field.scale = 0.5;
  world.field.enemies = [];
  world.jump({ x: 1, y: 0 });
  const next = world.transit!.next;
  next.scale = 2;
  tank.x = 250;
  tank.reward = 5;
  next.enemies = [tank];
  world.step(emptyInput());
  expect(tank.dead).toBe(true);
  expect(world.stats.sumo).toBe(1);
  expect(world.runtimeFor(next).pickups).toEqual([]);
  expect(world.pickups.map((pickup) => pickup.value)).toEqual([5]);
  expect(world.pickups[0].x).toBe(250);
  // The drop is outside the outgoing border; it is clamped there instead of removed.
  world.step(emptyInput());
  expect(world.pickups).toHaveLength(1);
  // The border it is clamped to is the outgoing wrapper's: 415 * 0.5, not the destination's 415 * 2.
  expect(Math.hypot(world.pickups[0].x, world.pickups[0].y)).toBeLessThanOrEqual(415 * 0.5);
});
