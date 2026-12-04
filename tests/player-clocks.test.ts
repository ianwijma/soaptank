import { setFieldFixtureLayout } from '../tools/fixtures/field-layout';
import { importAvatarFixture } from '../tools/fixtures/avatar-attachments';
import { importPickupFixtures } from './fixtures/pickup-attachments';
import { importActorFixtures } from './fixtures/actor-attachments';
import { expect, test } from 'bun:test';
import { World, emptyInput } from '../src/game/simulation/world';
import { movementFrom } from '../src/game/core/movement';
import { AVATARS, STARTER } from '../src/game/data/catalog';
import { StageRuntime } from '../src/game/services/stage-runtime';
import { WEAPONS } from '../src/game/data/weapons';
import { createTank } from '../src/game/simulation/tank';
import { fixtureEnemy } from './fixtures/fixture-enemy';
import { applyProjectileStatus } from '../src/game/simulation/status';
import type { Projectile } from '../src/game/core/types';

function setup(...weapons: number[]) {
  const world = new World([], [], 1);
  world.player = createTank(
    world.nextId(),
    {
      ...STARTER,
      parts: [
        STARTER.parts[0],
        ...weapons.map((type, i) => ({ ...STARTER.parts[1], type, key: `gun-${i}` })),
      ],
    },
    'player',
    0,
    0,
    50,
    1,
  );
  importAvatarFixture(world);
  world.hitTest = () => false;
  return world;
}
const fire = () => ({ ...emptyInput(), fire: true });
const readout = (world: World) =>
  world.hud.readout(world.player, world.secondaryCounter, world.growth, world.growthLength);
const frames = (world: World, count: number) => {
  for (let i = 0; i < count; i++) world.step(emptyInput());
};

test('manual triggers precede combat, cooldowns follow it, and HUD retains the interface snapshot', () => {
  const world = setup(2001);
  world.step(fire());
  expect(world.player.guns[0].counter).toBe(12);
  expect(readout(world).rows[0].fill).toBe(0);
  expect(world.bullets[0].age).toBe(1);
  world.step(emptyInput());
  expect(world.player.guns[0].counter).toBe(11);
  expect(readout(world).rows[0].fill).toBeCloseTo(1 / 13);
  world.pickups.push({
    uid: world.nextId(),
    x: 0,
    y: 0,
    value: 5,
    vx: 0,
    vy: 0,
    rotation: 0,
    scattering: false,
    collected: true,
    forced: false,
    dead: false,
  });
  importPickupFixtures(world);
  world.step(emptyInput());
  expect(world.player.life).toBe(6);
  expect(readout(world).life).toBe(1);
  world.step(emptyInput());
  expect(readout(world).life).toBe(6);
});

test('large-class manual triggers use the prior part aim, then aim updates in Avatar.Run', () => {
  const world = setup(2001);
  world.player = createTank(
    world.nextId(),
    { ...world.player.design, classId: 4 },
    'player',
    0,
    0,
    50,
    1,
  );
  importAvatarFixture(world);
  const gun = world.player.guns[0];
  gun.part = { ...gun.part, x: 0, y: 0 };
  gun.angle = 30;
  world.step({ ...fire(), aim: { x: 275, y: 125 } });
  expect(world.bullets[0].angle).toBe(30);
  expect(gun.angle).toBeCloseTo(-90);
  gun.counter = -1;
  world.step({ ...fire(), aim: { x: 275, y: 125 } });
  expect(world.bullets.at(-1)!.angle).toBeCloseTo(-90);
});

test('passive weapons run before infection, allowing their final shot before a late lethal tick', () => {
  const world = setup(5006);
  world.progression.level = 1;
  world.progression.history.push(STARTER);
  world.player.status.infect = Infinity;
  world.player.infectCounter = 11;
  world.step(emptyInput());
  expect(world.player.life).toBe(0);
  expect(world.bullets[0].kind).toBe('orbital');
  expect(world.bullets[0].age).toBe(0);
});

test('secondary readiness includes its separate zero reset frame and advances during travel', () => {
  const world = setup(3010);
  world.secondaryCounter = 2;
  world.jump({ x: 1, y: 0 });
  world.step(emptyInput());
  expect(world.secondaryCounter).toBe(1);
  world.step(emptyInput());
  expect(world.secondaryCounter).toBe(0);
  world.step(emptyInput());
  expect(world.secondaryCounter).toBe(-1);
  world.pause();
  world.step(emptyInput());
  expect(world.secondaryCounter).toBe(-1);
});

test('auto cannon acquires after its first attempt and retains the last equally close target', () => {
  const world = setup(5003);
  const design = { ...STARTER, avatar: false, speed: 0, parts: [STARTER.parts[0]] };
  const left = fixtureEnemy(world.nextId(), design, -100, 0),
    right = fixtureEnemy(world.nextId(), design, 100, 0);
  world.field.enemies = [left, right];
  importActorFixtures(world);
  world.player.guns[0].part = { ...world.player.guns[0].part, x: 0, y: 0 };
  world.step(emptyInput());
  expect(world.bullets).toEqual([]);
  expect(world.player.guns[0].autoTargetId).toBe(right.uid);
  world.step(emptyInput());
  expect(world.bullets[0].age).toBe(0);
  expect(world.bullets[0].angle).toBe(0);
});

test('flak acquisition includes friendly infection shots and waits one part call before firing', () => {
  const world = setup(5004);
  const seeker: Projectile = {
    uid: world.nextId(),
    owner: world.player.uid,
    enemy: false,
    x: 50,
    y: 0,
    kind: 'infect',
    angle: 0,
    heading: 0,
    speed: 0,
    damage: 1,
    radius: 2,
    age: 0,
    life: 500,
    explode: 0,
    hit: new Set(),
    targetId: null,
    dead: false,
    symbol: 15,
    orbit: 0,
  };
  const target = createTank(
    world.nextId(),
    { ...STARTER, avatar: false, life: 100 },
    'enemy',
    200,
    0,
  );
  world.field.enemies.push(target);
  importActorFixtures(world);
  seeker.targetId = target.uid;
  world.bullets.push(seeker);
  world.step(emptyInput());
  expect(world.bullets).toHaveLength(1);
  world.step(emptyInput());
  expect(world.bullets.some((bullet) => bullet.kind === 'flak' && bullet.age === 0)).toBe(true);
});

test('player launcher fires every 5 steps from current emitters through jam and stun, and holds in pause', () => {
  const world = setup(3015),
    gun = world.player.guns[0],
    spawn = world.spawnVolley.bind(world),
    born: number[][] = [];
  world.spawnVolley = (...args) => {
    const shots = spawn(...args);
    const bullet = world.bullets.at(-1)!;
    born.push([bullet.x, bullet.y, bullet.age]);
    return shots;
  };
  world.fireGun(world.player, gun, emptyInput());
  frames(world, 4);
  expect(world.bullets).toEqual([]);
  world.player.x = 50;
  setFieldFixtureLayout(world);
  world.pause();
  applyProjectileStatus(world, world.player, 'jam');
  applyProjectileStatus(world, world.player, 'stun');
  frames(world, 100);
  expect(world.bullets).toEqual([]);
  world.resume();
  world.step(emptyInput());
  expect(world.bullets).toHaveLength(1);
  expect(born).toEqual([[57.05, -14.35, 0]]);
  frames(world, 45);
  expect(born).toHaveLength(10);
  // Every rocket is seen at birth, before its first move.
  expect(born.map(([, , age]) => age)).toEqual(Array(10).fill(0));
  frames(world, 50);
  expect(born).toHaveLength(10);
});

test('the ten launcher shots land 5 steps apart however the steps are batched', () => {
  for (const batches of [Array(60).fill(20), Array(12).fill(100), [7, 93, 41, 1, 100, 58, 900]]) {
    const world = setup(3015),
      stage = new StageRuntime(world.mainEffects),
      shotSteps: number[] = [];
    world.fireGun(world.player, world.player.guns[0], emptyInput());
    stage.subscribe({
      mainStep: () => {
        const shots = world.stats.shots;
        world.step(emptyInput());
        if (world.stats.shots > shots) shotSteps.push(world.stats.frames);
      },
    });
    for (let i = 0; world.stats.frames < 60; i++) stage.advance(batches[i % batches.length]);
    expect(shotSteps).toEqual([5, 10, 15, 20, 25, 30, 35, 40, 45, 50]);
  }
});

test('normal crossing/replacement cancel timers; direct death/Destroy attachments consume rejected events', () => {
  // Shot counts cannot show a cancel: a rejected callback fires nothing either. Count the timers.
  const pending = (world: World) =>
    (world as unknown as { stepTimers: { timers: unknown[] } }).stepTimers.timers.length;
  const normal = setup(3015);
  normal.fireGun(normal.player, normal.player.guns[0], emptyInput());
  expect(pending(normal)).toBe(1);
  normal.jump({ x: 1, y: 0 });
  expect(pending(normal)).toBe(0);
  frames(normal, 50);
  expect(normal.stats.shots).toBe(0);
  const replaced = setup(3015);
  replaced.fireGun(replaced.player, replaced.player.guns[0], emptyInput());
  expect(pending(replaced)).toBe(1);
  replaced.editPlayer(STARTER);
  expect(pending(replaced)).toBe(0);
  frames(replaced, 50);
  expect(replaced.stats.shots).toBe(0);
  for (const caller of ['death', 'Destroy']) {
    const escaped = setup(3015);
    escaped.fireGun(escaped.player, escaped.player.guns[0], emptyInput());
    if (caller === 'death') escaped.damage(escaped.player, 5);
    else escaped.jump({ x: 1, y: 0 }, false, { finalizeParts: false });
    frames(escaped, 10); // Two shots come due and are rejected.
    expect(escaped.stats.shots).toBe(0);
    escaped.player.x = escaped.transit!.target.x;
    escaped.player.y = escaped.transit!.target.y;
    setFieldFixtureLayout(escaped);
    escaped.step(emptyInput());
    expect(escaped.mode).toBe('playing');
    frames(escaped, 50);
    expect(escaped.stats.shots).toBe(8);
  }
});

test('Massive Cannon completion follows the bullet phase and observes looping authored frames during pause', () => {
  const world = setup(3008),
    gun = world.player.guns[0];
  world.fireGun(world.player, gun, emptyInput());
  frames(world, 5); // Constructor before ENTER1: presented EXIT5 is frame5.
  world.pause();
  frames(world, 20); // EXIT25 is25; the next ENTER reaches26 before Run polls.
  expect(world.bullets).toEqual([]);
  world.player.x = 40;
  setFieldFixtureLayout(world);
  world.resume();
  world.step(emptyInput());
  expect(world.bullets[0].damage).toBe(100);
  expect(world.bullets[0].age).toBe(0);
  expect([world.bullets[0].x, world.bullets[0].y]).toEqual([70.75, 0.45]);
  world.step(emptyInput());
  expect(world.bullets[0].age).toBe(1);
  const loop = setup(3008);
  loop.fireGun(loop.player, loop.player.guns[0], emptyInput());
  loop.pause();
  frames(loop, 26);
  loop.resume();
  loop.step(emptyInput());
  expect(loop.bullets).toEqual([]); // Frame1 was reached again, not a latched completion.
});

test('arrival clears the one registered callback engine while the next layer remains empty', () => {
  const world = setup(3008);
  world.fireGun(world.player, world.player.guns[0], emptyInput());
  world.jump({ x: 1, y: 0 });
  const transit = world.transit!,
    runtime = world.runtimeFor(transit.next);
  world.registerEffectCallback({
    owner: world.player,
    gun: world.player.guns[0],
    total: 26,
    frame: 1,
  });
  expect(world.runtimeFor(world.currentWrapper).pending).toHaveLength(2);
  expect(runtime.pending).toHaveLength(0);
  world.player.x = transit.target.x;
  world.player.y = transit.target.y;
  setFieldFixtureLayout(world);
  world.step(emptyInput());
  expect(world.mode).toBe('playing');
  expect(runtime.pending).toEqual([]);
  frames(world, 30);
  expect(world.bullets.some((bullet) => bullet.damage === 100)).toBe(false);
});

test('maintained player beams survive without refresh and stop immediately on release during pause', () => {
  const world = setup(2017);
  world.step(fire());
  const beam = world.bullets[0];
  expect(beam.life).toBe(Infinity);
  world.pause();
  frames(world, 100);
  expect(world.bullets).toEqual([beam]);
  world.stopPrimaryFire();
  expect(world.bullets).toEqual([]);
  expect(world.mode).toBe('paused');
});

test('enemy launcher retains its six-call burst delay after the first complete burst', () => {
  const world = setup();
  const tank = createTank(
    world.nextId(),
    {
      ...STARTER,
      avatar: false,
      speed: 0,
      parts: [STARTER.parts[0], { ...STARTER.parts[1], type: 4020 }],
    },
    'enemy',
    100,
    0,
  );
  world.field.enemies = [tank];
  importActorFixtures(world);
  const gun = tank.guns[0];
  world.fireGun(tank, gun, emptyInput());
  world.step(emptyInput());
  expect(world.bullets).toHaveLength(1);
  frames(world, 24);
  expect(gun.burst).toBe(0);
  expect(gun.burstTimer).toBe(6);
  world.bullets = [];
  world.fireGun(tank, gun, emptyInput());
  frames(world, 5);
  expect(world.bullets).toEqual([]);
  world.step(emptyInput());
  expect(world.bullets).toHaveLength(1);
  expect(WEAPONS[4020].rate).toBe(150);
});

test('normal boundary FinalPartCall clears readouts before the initiation frame can rebuild and freeze them', () => {
  const world = setup(5002);
  world.field.enemies = [
    createTank(
      world.nextId(),
      { ...STARTER, avatar: false, speed: 0, parts: [STARTER.parts[0]] },
      'enemy',
      350,
      0,
    ),
  ];
  importActorFixtures(world);
  world.step(emptyInput());
  expect(world.tacticalHud.passives).toHaveLength(1);
  world.player.x = 425;
  setFieldFixtureLayout(world);
  world.step(emptyInput());
  expect(world.mode).toBe('transit');
  expect(world.tacticalHud.passives).toHaveLength(1);
  const rebuilt = world.tacticalHud.passives;
  world.step(emptyInput());
  expect(world.tacticalHud.passives).toBe(rebuilt);
});

test('field firing audio latches during pause, which also holds the rocket volley', () => {
  const world = setup(3015);
  world.fireGun(world.player, world.player.guns[0], emptyInput());
  frames(world, 5);
  expect(world.stats.shots).toBe(1);
  expect(world.drainEvents().filter((event) => event.type === 'shoot')).toHaveLength(1);
  world.pause();
  const timer = world.runtimeFor(world.field).shootTimer;
  frames(world, 100);
  expect(world.stats.shots).toBe(1);
  expect(world.runtimeFor(world.field).shootTimer).toBe(timer);
  world.resume();
  frames(world, 45);
  expect(world.stats.shots).toBe(10);
});

test('heavy steering reads the previous movement vector while pointer steering continues during transit', () => {
  const heavy = setup(2001);
  // A built-in tier 4 tank: handling comes from the parts.
  heavy.player.design = AVATARS.find((tank) => tank.classId === 4)!;
  heavy.step({ ...emptyInput(), ...movementFrom({ down: true }) });
  expect(heavy.player.velocity.y).toBeCloseTo(0.27);
  expect(heavy.player.rotation).toBe(0);
  heavy.step({ ...emptyInput(), ...movementFrom({ down: true }) });
  expect(heavy.player.rotation).toBeCloseTo(0.0675);
  const light = setup(2001);
  light.jump({ x: 1, y: 0 });
  light.step({ ...emptyInput(), aim: { x: 275, y: 125 } });
  expect(light.player.rotation).toBe(-90);
});

test('shield and Massive Cannon retain their part counters; jam can suppress a new launcher timer independently of the shared timer', () => {
  const shield = setup(3010),
    massive = setup(3008),
    rockets = setup(3015);
  shield.step({ ...emptyInput(), secondary: true });
  massive.step({ ...emptyInput(), secondary: true });
  expect(shield.player.guns[0].counter).toBe(WEAPONS[3010].rate - 1);
  expect(massive.player.guns[0].counter).toBe(WEAPONS[3008].rate - 1);
  applyProjectileStatus(rockets, rockets.player, 'jam', 1);
  rockets.fireGun(rockets.player, rockets.player.guns[0], emptyInput());
  frames(rockets, 50);
  expect(rockets.bullets).toEqual([]);
});
