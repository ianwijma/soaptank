import { importPickupFixtures } from './fixtures/pickup-attachments';
import { expect, test } from 'bun:test';
import { World, emptyInput } from '../src/game/simulation/world';
import { collectBubble, movePickup, pickupValues } from '../src/game/simulation/pickups';
import { STARTER } from '../src/game/data/catalog';
import type { Pickup } from '../src/game/core/types';

function pickup(world: World, x: number, options: Partial<Pickup> = {}): Pickup {
  const value: Pickup = {
    uid: world.nextId(),
    x,
    y: 0,
    value: 1,
    vx: 0,
    vy: 0,
    rotation: 0,
    scattering: false,
    collected: false,
    forced: false,
    dead: false,
    ...options,
  };
  world.pickups.push(value);
  importPickupFixtures(world);
  return value;
}

test('pickup contact is checked before movement; a near-center latch pays on the following frame', () => {
  const world = new World([], [], 1);
  world.player.life = 1;
  world.hitTest = (_, x) => x < 20;
  const value = pickup(world, 20, { forced: true });
  world.step(emptyInput());
  expect(value.x).toBe(6);
  expect(value.collected).toBe(false);
  expect(world.player.life).toBe(1);
  world.step(emptyInput());
  expect(world.pickups).toEqual([]);
  expect(world.player.life).toBe(2);
  world.hitTest = () => false;
  const center = pickup(world, 5);
  world.step(emptyInput());
  expect(center.collected).toBe(true);
  expect(world.player.life).toBe(2);
  world.step(emptyInput());
  expect(world.player.life).toBe(3);
  expect(world.pickups).toEqual([]);
});

test('bubbles refill health first and only the overflow fills growth', () => {
  const world = new World([], [STARTER, STARTER], 1);
  expect(world.player.maxLife).toBe(50);
  world.player.life = 40;
  // Health only.
  collectBubble(world, 5);
  expect([world.player.life, world.growth]).toEqual([45, 0]);
  // Split: 5 refill health, 45 go to growth.
  collectBubble(world, 50);
  expect([world.player.life, world.growth]).toEqual([50, 45]);
  // Growth only, while health is full.
  collectBubble(world, 1);
  expect([world.player.life, world.growth]).toEqual([50, 46]);
  // Growth stops at the level's length (100 at level 1); the rest is lost.
  collectBubble(world, 50);
  collectBubble(world, 50);
  expect([world.player.life, world.growth]).toEqual([50, 100]);
});

test('a negative bubble value changes neither health nor growth', () => {
  const world = new World([], [STARTER, STARTER], 1);
  world.player.life = 40;
  world.growth = 30;
  collectBubble(world, -5);
  expect([world.player.life, world.growth]).toEqual([40, 30]);
  collectBubble(world, -1000);
  expect([world.player.life, world.growth]).toEqual([40, 30]);
});

test('a collected pickup pays health first, then growth, through the field step', () => {
  const world = new World([], [], 1);
  world.player.life = 48;
  pickup(world, 0, { value: 5 });
  world.step(emptyInput());
  expect(world.player.life).toBe(50);
  expect(world.growth).toBe(3);
});

test('visible contact collects during scattering without taking a movement step', () => {
  const world = new World([], [], 1),
    value = pickup(world, 0, { vx: 20, scattering: true });
  world.player.life = 1;
  world.step(emptyInput());
  expect(world.player.life).toBe(2);
  expect(value.x).toBe(0);
  expect(value.dead).toBe(true);
});

test('scattering damps before movement and transitions into attraction on the sub-half-pixel frame', () => {
  const world = new World([], [], 1),
    value = pickup(world, 50, { vx: 1, scattering: true });
  world.hitTest = () => false;
  for (let i = 0; i < 6; i++) {
    world.step(emptyInput());
    expect(value.scattering).toBe(true);
    expect(value.vx).toBeCloseTo(0.9 ** (i + 1));
  }
  const before = value.x,
    scattered = before + 0.9 ** 7;
  world.step(emptyInput());
  expect(value.scattering).toBe(false);
  expect(value.x).toBeCloseTo(scattered - (1 - scattered / 100) * 7);
});

test('acquisition remains strictly within 100px for every class; only attraction speed scales cubically', () => {
  for (const classId of [1, 3, 6]) {
    const world = new World([], [], 1);
    world.player.design = { ...world.player.design, classId };
    const far = pickup(world, 100),
      near = pickup(world, 99);
    movePickup(world, far);
    movePickup(world, near);
    expect(far.x).toBe(100);
    expect(near.x).toBeCloseTo(99 - (1 - 99 / (100 * classId ** 3)) * 7);
  }
});

test('completion attraction cancels scattering and pulls at fourteen pixels from any range', () => {
  const world = new World([], [], 1),
    value = pickup(world, 300, { forced: true, scattering: true, vx: 22 });
  movePickup(world, value);
  expect(value.scattering).toBe(false);
  expect(value.x).toBe(286);
  expect(value.vx).toBe(-14);
});

test('bounds are checked before moving; a pickup past the border bounces back at the same speed', () => {
  const world = new World([], [], 1);
  world.hitTest = () => false;
  const first = pickup(world, 414, { vx: 20, scattering: true });
  world.step(emptyInput());
  expect(first.x).toBe(432);
  // Past the border: clamped to it, velocity reflected, then the normal step runs.
  world.step(emptyInput());
  expect(world.pickups).toEqual([first]);
  expect(first.dead).toBe(false);
  expect(first.vx).toBeCloseTo(-20 * 0.81);
  expect(first.x).toBeCloseTo(415 + first.vx);
  expect(first.x).toBeLessThan(415);
});

test('collection audio uses each field timer rather than the world-frame remainder and freezes in pause', () => {
  const world = new World([], [], 1);
  const events: number[] = [];
  for (let frame = 0; frame < 11; frame++) {
    pickup(world, 0);
    world.step(emptyInput());
    if (world.drainEvents().some((event) => event.type === 'collect')) events.push(frame);
  }
  expect(events).toEqual([0, 5, 10]);
  expect(world.stats.collected).toBe(11);
  const counter = world.runtimeFor(world.field).collectTimer;
  world.pause();
  world.step(emptyInput());
  expect(world.runtimeFor(world.field).collectTimer).toBe(counter);
});

test('denominations preserve the small-drop distribution and large-drop remainder bug', () => {
  expect(pickupValues(4)).toEqual([1, 1, 1, 1]);
  expect(pickupValues(8)).toEqual([5, 1, 1, 1]);
  expect(pickupValues(13)).toEqual([5, ...Array(8).fill(1)]);
  expect(pickupValues(20)).toEqual([5, 5, 5, 5]);
  expect(pickupValues(51)).toEqual([50]);
  expect(pickupValues(55)).toEqual([50, 5, 1]);
  expect(pickupValues(76)).toEqual([50, 5, 5, 5, 5, 5]);
  expect(pickupValues(99)).toEqual([50, ...Array(9).fill(5), 1, 1, 1, 1]);
  expect(pickupValues(100)).toEqual([50, 50]);
});
