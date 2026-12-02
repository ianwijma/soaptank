import { expect, test } from 'bun:test';
import { BOSSES, STARTER } from '../src/game/data/catalog';
import { FIELD_RADIUS } from '../src/game/core/constants';
import { Random } from '../src/game/core/math';
import { createTank } from '../src/game/simulation/tank';
import { actorAngle, createActorMovement, moveActor } from '../src/game/simulation/actor-movement';
import { playStats } from '../src/game/simulation/play-stats';

// An enemy moves by the speed and turn rate its parts give it (`playStats`): the STARTER's parts
// are a tier 1 build, so 2.8 pixels and 4.2 degrees per frame. An ally keeps its stored speed,
// which the tests that use one set to 2 (turn rate 3).
const SPEED = 2.8;
const TURN = 4.2;
const ENEMY_DESIGN = { ...STARTER, id: 'E-motion-test', avatar: false };
const ALLY_DESIGN = { ...ENEMY_DESIGN, speed: 2 };

function actor() {
  return {
    ...createTank(10, ENEMY_DESIGN, 'enemy'),
    movement: createActorMovement(),
  };
}
function allyActor() {
  return { ...createTank(10, ALLY_DESIGN, 'ally'), movement: createActorMovement() };
}

test('the enemy under test moves by the calculated tier 1 speed', () => {
  expect(playStats(ENEMY_DESIGN)).toMatchObject({ speed: SPEED, turnRate: TURN });
});
function quietRandom() {
  const rng = new Random(1);
  rng.next = () => 0.5;
  return rng;
}

test('translation stores twips before applying the preceding turn and damps force by whole-vector length', () => {
  const tank = actor();
  tank.movement.frames = 2;
  tank.movement.rate = 3;
  tank.velocity = { x: 0.08, y: 0.08 };
  moveActor(tank, 1, quietRandom());
  expect([tank.x, tank.y, tank.rotation]).toEqual([2.85, 0.05, 3]);
  expect(tank.movement.frames).toBe(1);
  expect(tank.velocity.x).toBeCloseTo(0.072);
  expect(tank.velocity.y).toBeCloseTo(0.072);
  moveActor(tank, 1, quietRandom());
  expect(tank.rotation).toBe(6);
  expect(tank.velocity).toEqual({ x: 0, y: 0 });
});

test('movement setup owns independent state and samples a radial heading', () => {
  const first = createActorMovement({ x: 0, y: 10 }),
    second = createActorMovement();
  expect(first.lastAngle).toBe(90);
  expect(second.lastAngle).toBe(0);
  first.swarmPoint = { x: 20, y: 30 };
  expect(second.swarmPoint).toBeNull();
  expect(second).toMatchObject({
    frames: 0,
    rate: 0,
    hold: 0,
    safety: false,
    wallFlower: false,
    skittish: false,
    stationary: false,
  });
});

test('safety turns use radial history and reversed rolls without rotating on the planning frame', () => {
  const tank = actor();
  tank.x = 390;
  moveActor(tank, 1, quietRandom());
  expect([tank.x, tank.y, tank.rotation]).toEqual([392.8, 0, 0]);
  // The quiet roll is a 150 degree turn.
  expect(tank.movement).toMatchObject({
    frames: Math.round(150 / TURN),
    rate: -TURN,
    hold: 29,
    safety: true,
    lastAngle: 0,
  });
  moveActor(tank, 1, quietRandom());
  expect(tank.rotation).toBe(-TURN);
  expect(tank.movement).toMatchObject({ frames: Math.round(150 / TURN) - 1, hold: 28 });
  const crossing = actor();
  crossing.x = -390;
  crossing.y = 1;
  crossing.rotation = 180;
  crossing.movement.lastAngle = -179;
  moveActor(crossing, 1, quietRandom());
  expect(crossing.movement.rate).toBe(-TURN);
});

test('Skittish intentionally keeps the halved fractional counter and negative countdown', () => {
  const tank = actor(),
    rng = quietRandom();
  tank.x = 390;
  tank.movement.skittish = true;
  rng.next = () => 0;
  moveActor(tank, 1, rng);
  // A roll of 0 is a 120 degree turn; Skittish halves its frame count.
  expect(tank.movement).toMatchObject({
    frames: Math.round(120 / TURN) / 2,
    rate: -TURN,
    hold: 9,
    safety: true,
  });
  tank.movement.frames = 0.5;
  moveActor(tank, 1, rng);
  expect(tank.movement.frames).toBe(-0.5);
  moveActor(tank, 1, rng);
  expect(tank.movement.frames).toBe(-1.5);
});

test('pursuit samples the translated position with a strict 200px gate and Wall Flower bypass', () => {
  const tank = allyActor();
  moveActor(tank, 1, quietRandom());
  expect(tank.movement.swarmPoint).toBeNull();
  tank.movement.swarmPoint = { x: 2, y: 200 };
  moveActor(tank, 1, quietRandom());
  expect(tank.movement.frames).toBe(30);
  tank.movement.frames = 0;
  tank.movement.swarmPoint = { x: 6, y: 200 };
  moveActor(tank, 1, quietRandom());
  expect(tank.movement.frames).toBe(0);
  tank.movement.wallFlower = true;
  tank.movement.swarmPoint = { x: 8, y: 200 };
  moveActor(tank, 1, quietRandom());
  expect(tank.movement.frames).toBe(30);
});

test('stationary enemies apply only force while allies ignore the stationary flag', () => {
  const tank = actor();
  tank.movement.stationary = true;
  tank.movement.frames = 4;
  tank.velocity = { x: 0.08, y: -0.08 };
  moveActor(tank, 1, quietRandom());
  expect([tank.x, tank.y, tank.rotation]).toEqual([0.05, -0.05, 0]);
  expect(tank.velocity.x).toBeCloseTo(0.072);
  expect(tank.movement.frames).toBe(4);
  moveActor(tank, 1, quietRandom());
  expect(tank.velocity).toEqual({ x: 0, y: 0 });
  const ally = allyActor();
  ally.movement.stationary = true;
  moveActor(ally, 1, quietRandom());
  expect(ally.x).toBe(2);
});

test('the game`s own boss centers, advances the previous turn then plans from the avatar; a boss of another kind stays put', () => {
  // The game's own boss (the tank its encounter spawns, `boss: true`) turns by its hand-set
  // stored speed, 0.1: 0.15 degrees a frame.
  const boss = BOSSES[0];
  expect(boss.id.startsWith('B1')).toBe(true);
  const tank = {
    ...createTank(10, boss, 'enemy', 0, 0, undefined, undefined, undefined, true),
    movement: createActorMovement(),
  };
  expect(tank.boss).toBe(true);
  tank.x = tank.y = 100;
  tank.status.sticky = 5;
  tank.velocity = { x: 0.2, y: 0 };
  moveActor(tank, 1, quietRandom(), { x: 0, y: 400 });
  expect([tank.x, tank.y, tank.rotation, tank.movement.frames]).toEqual([0, 0, 0, 600]);
  expect(tank.velocity.x).toBeCloseTo(0.18);
  moveActor(tank, 1, quietRandom(), { x: 0, y: 400 });
  expect(tank.rotation).toBeCloseTo(0.15);
  // A boss whose id is not B1... holds still (no such boss is in the game: a flagged fixture).
  const other = actor();
  other.boss = true;
  other.design = { ...other.design, id: 'B2-test' };
  other.x = 100;
  other.velocity = { x: 0.2, y: 0 };
  moveActor(other, 1, quietRandom(), { x: 0, y: 400 });
  expect([other.x, other.y, other.rotation, other.velocity.x]).toEqual([100, 0, 0, 0.2]);
});

test('an ordinary enemy whose design id starts with B moves like any enemy', () => {
  // Boss treatment comes from how the tank entered the game (`Tank.boss`), not from its id.
  for (const id of ['B2-local', 'B1-local', 'B10000001']) {
    const tank = actor();
    tank.design = { ...tank.design, id };
    expect(tank.boss).toBe(false);
    tank.x = 100;
    tank.y = 50;
    tank.velocity = { x: 0.2, y: 0 };
    moveActor(tank, 1, quietRandom(), { x: 0, y: 400 });
    // It moved forward by its calculated speed (not stuck, not snapped to the origin).
    expect(tank.x).toBeCloseTo(100 + SPEED + 0.2 * 1);
    expect([tank.y, tank.velocity.x]).toEqual([50, expect.closeTo(0.18)]);
  }
});

test('opposite-direction planning keeps signed 180-degree ties', () => {
  expect([actorAngle(180), actorAngle(-180), actorAngle(540), actorAngle(-540)]).toEqual([
    180, -180, 180, -180,
  ]);
  const positive = actor();
  positive.movement.swarmPoint = { x: -400, y: 0 };
  moveActor(positive, 1, quietRandom());
  const frames = Math.round(180 / TURN);
  expect(positive.movement).toMatchObject({ frames, rate: 180 / frames });
  const negative = actor();
  negative.movement.swarmPoint = { x: -400, y: -0 };
  moveActor(negative, 1, quietRandom());
  expect(negative.movement).toMatchObject({ frames, rate: -180 / frames });
});

test('the length read of an outer-ring wanderer keeps its wandering unbiased', () => {
  const tank = actor(),
    rng = quietRandom(),
    draws = [0, 0.999];
  tank.x = 350;
  tank.rotation = 180;
  let index = 0;
  rng.next = () => draws[index++] ?? 0.5;
  moveActor(tank, 1, rng);
  expect(tank.movement).toMatchObject({ frames: Math.round(100 / TURN), rate: TURN });
  expect(tank.rotation).toBe(180);
  expect(index).toBe(2);
});

test('zero-speed pursuit and a zero wander roll keep their Infinity/NaN state', () => {
  // No calculated enemy stands still, so the zero speed is an ally's stored one.
  const stopped = allyActor();
  stopped.design = { ...stopped.design, speed: 0 };
  stopped.movement.swarmPoint = { x: 0, y: 400 };
  moveActor(stopped, 1, quietRandom());
  expect(stopped.movement.frames).toBe(Infinity);
  expect(stopped.movement.rate).toBe(0);
  const tank = actor(),
    rng = quietRandom(),
    draws = [0, 0.5];
  rng.next = () => draws.shift() ?? 0.5;
  moveActor(tank, 1, rng);
  expect(tank.movement.frames).toBe(0);
  expect(Number.isNaN(tank.movement.rate)).toBe(true);
  moveActor(tank, 1, rng);
  expect(tank.rotation).toBe(0);
});

test('safety lookahead keeps the exact scaled radius boundary and sticky speed', () => {
  // After its step the tank looks 30 speeds and its radius ahead: x + 31 * 2.8 reaches the wall.
  const exact = actor();
  exact.radius = 0;
  exact.x = FIELD_RADIUS - 31 * SPEED;
  moveActor(exact, 1, quietRandom());
  expect(exact.movement.safety).toBe(false);
  const outside = actor();
  outside.radius = 0;
  outside.x = FIELD_RADIUS - 31 * SPEED + 0.1;
  moveActor(outside, 1, quietRandom());
  expect(outside.movement.safety).toBe(true);
  const scaled = actor();
  scaled.x = 500;
  moveActor(scaled, 2, quietRandom());
  expect(scaled.movement.safety).toBe(false);
  const sticky = actor();
  sticky.status.sticky = 1;
  moveActor(sticky, 1, quietRandom());
  expect(sticky.x).toBe(0.8);
});
