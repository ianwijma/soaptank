import { importAvatarFixture } from '../tools/fixtures/avatar-attachments';
import { importActorFixtures } from './fixtures/actor-attachments';
import { expect, test } from 'bun:test';
import { World, emptyInput } from '../src/game/simulation/world';
import { STARTER } from '../src/game/data/catalog';
import { WEAPONS } from '../src/game/data/weapons';
import { createTank } from '../src/game/simulation/tank';
import { fixtureEnemy } from './fixtures/fixture-enemy';
import { orderSecondaries, tickGuns } from '../src/game/simulation/weapons';
import { tickBullet } from '../src/game/simulation/projectiles';
import { projectileImpact } from '../src/game/simulation/effects';

function setup(...types: number[]) {
  const world = new World([], [], 8);
  world.player = createTank(
    world.nextId(),
    {
      ...STARTER,
      parts: [
        STARTER.parts[0],
        ...types.map((type, i) => ({ ...STARTER.parts[1], type, key: `g${i}`, x: 0, y: 0 })),
      ],
    },
    'player',
  );
  importAvatarFixture(world);
  world.hitTest = () => false;
  world.player.life = 1;
  world.player.maxLife = 50;
  return world;
}
function shot(world: World, type: number) {
  const gun = world.player.guns.find((g) => g.part.type === type)!;
  world.spawnVolley(world.player, gun, WEAPONS[type]);
  return world.bullets.at(-1)!;
}
const queue = (world: World) => world.runtimeFor(world.field).effectQueue;

test('projectile callbacks choose effect art separately from damage and splash', () => {
  const matrix: [number, number[]][] = [
    [2001, [1723]],
    [2009, [1723]],
    [2010, [1723, 1746]],
    [2011, [1740]],
    [3004, [1723, 1745]],
    [3008, [1723, 1746]],
    [3009, [1767]],
    [3013, []],
    [2017, []],
    [3014, []],
    [2018, []],
    [5004, []],
    [5006, [1767]],
  ];
  for (const [type, expected] of matrix) {
    const world = setup(type);
    const bullet = shot(world, type);
    world.runtimeFor(world.field).clearEffectQueue(); // Separate Constructor/Setup from collision.
    projectileImpact(world, bullet);
    expect(queue(world).map((e) => e.symbol)).toEqual(expected);
  }
  const world = setup(2001),
    target = createTank(100, { ...STARTER, avatar: false }, 'enemy', 100, 0);
  world.damage(target, 1);
  world.kill(target);
  world.explode(shot(world, 2001), 100, 1);
  expect(queue(world)).toEqual([]);
  expect(world.effects).toEqual([]);
});

test('queued effects flush after field combat; paused clips loop and cleanup waits for polling', () => {
  const world = setup();
  const effect = world.addCombatEffect({ x: 30, y: 40 }, 'impact');
  expect(world.effects).toEqual([]);
  world.step(emptyInput());
  expect(world.effects).toEqual([effect]);
  expect(effect.age).toBe(1);
  world.mode = 'paused';
  for (let i = 0; i < 6; i++) world.step(emptyInput());
  expect(effect.age).toBe(7);
  expect(world.effects).toEqual([effect]);
  world.mode = 'playing';
  world.step(emptyInput());
  expect(world.effects).toEqual([]); // currentFrame4 triggers engine cleanup.
});

test('both field queues register in the outgoing engine layer; arrival discards live clips', () => {
  const world = setup();
  world.jump({ x: 1, y: 0 });
  const next = world.transit!.next,
    runtime = world.runtimeFor(next);
  next.enemies = [];
  world.addCombatEffect({ x: 12, y: 13 }, 'impact');
  world.addCombatEffect({ x: -40, y: 25 }, 'impact', {}, false, next);
  world.step(emptyInput());
  expect(runtime.effects).toEqual([]);
  expect(world.effects.map((e) => [e.x, e.y])).toEqual([
    [12, 13],
    [-40, 25],
  ]);
  world.addCombatEffect({ x: 0, y: 0 }, 'rocketTrail', {}, true);
  for (let i = 0; i < 200 && world.transit; i++) world.step(emptyInput());
  expect(world.transit).toBeNull();
  expect(world.effects).toEqual([]);
});

test('rocket trails join every third successful movement position and start without a segment', () => {
  const world = setup(3015),
    rocket = shot(world, 3015);
  rocket.x = rocket.y = 0;
  rocket.angle = rocket.heading = 0;
  rocket.wobbleAmplitude = 0;
  for (let i = 0; i < 9; i++) tickBullet(world, rocket, emptyInput());
  expect(world.effects.map((e) => [e.symbol, e.x, e.y, e.line])).toEqual([
    [2175, 30, 0, undefined],
    [2175, 60, 0, { x: -30, y: 0 }],
    [2175, 90, 0, { x: -30, y: 0 }],
  ]);
  expect(world.effects.every((e) => e.duration === 25 && e.layer === 'bottom')).toBe(true);
  expect(queue(world)).toEqual([]);
});

test('teleport uses both authored registration endpoints, boundary clamp, one-per-frame gate and slot swaps', () => {
  const world = setup(3003, 3012, 3008, 3011);
  const guns = orderSecondaries(world.player.guns);
  expect(guns.map((g) => g.part.type)).toEqual([3003, 3011, 3008, 3012]);
  const gun = guns[1];
  gun.part = { ...gun.part, x: 10, y: 0, scale: 1 };
  world.fireGun(world.player, gun, { ...emptyInput(), aim: { x: 375, y: 225 } });
  expect(
    world
      .runtimeFor(world.field)
      .queuedEffectRequests.map(({ clip, x, y }) => [
        'symbol' in clip ? clip.symbol : undefined,
        x,
        y,
        'duration' in clip ? clip.duration : undefined,
      ]),
  ).toEqual([
    [1769, 20, 0, 12],
    [1769, 100, 0, 12],
  ]);
  expect(world.player.x).toBe(80);
  expect(world.mainEffects.flashes).toEqual([{ color: 0xffffff, fillAlpha: 1, alpha: 1 }]);
  world.fireGun(world.player, guns[3], emptyInput());
  expect(queue(world)).toHaveLength(2);
  world.player.teleportReady = true;
  world.fireGun(world.player, guns[3], { ...emptyInput(), aim: { x: 2000, y: 225 } });
  expect(world.runtimeFor(world.field).queuedEffectRequests.at(-1)!.x).toBeCloseTo(
    423.75 * world.field.scale,
  );
});

test('burst damage and its clip share the emitter center and exact 145px radius', () => {
  const world = setup(3003),
    gun = world.player.guns[0],
    pos = world.muzzle(world.player, gun);
  const enemies = [145, 145.01].map((offset, i) =>
    fixtureEnemy(100 + i, { ...STARTER, avatar: false, life: 100 }, pos.x + offset, pos.y),
  );
  world.field.enemies = enemies;
  importActorFixtures(world);
  world.fireGun(world.player, gun, emptyInput());
  expect(enemies.map((e) => e.life)).toEqual([75, 100]);
  expect(
    world
      .runtimeFor(world.field)
      .queuedEffectRequests.map(({ clip, x, y }) => [
        'symbol' in clip ? clip.symbol : undefined,
        x,
        y,
      ]),
  ).toEqual([[1789, pos.x, pos.y]]);
});

test('ripple remains ready until a target is close, then replaces ally force and emits once', () => {
  const world = setup(),
    enemy = createTank(
      100,
      {
        ...STARTER,
        avatar: false,
        speed: 0,
        parts: [STARTER.parts[0], { ...STARTER.parts[1], type: 4024 }],
      },
      'enemy',
      500,
      0,
    );
  const gun = enemy.guns[0];
  gun.counter = 80;
  tickGuns(world, enemy, emptyInput());
  expect(gun.counter).toBe(80);
  expect(queue(world)).toEqual([]);
  enemy.x = 80;
  const ally = createTank(101, { ...STARTER, avatar: false }, 'ally', 10, 0);
  ally.velocity = { x: 999, y: 999 };
  world.allies.push(ally);
  importActorFixtures(world);
  tickGuns(world, enemy, emptyInput());
  expect(queue(world).map((e) => e.symbol)).toEqual([52]);
  expect(gun.counter).toBe(0);
  expect(ally.velocity.x).toBeLessThan(0);
  expect(ally.velocity.y).toBeCloseTo(0);
  expect(world.player.velocity.x).toBeLessThan(0);
});

test('ripple pushes a tier 7 or 8 player away, gently, never inward (decision 51 values)', () => {
  const pushed = (tier: number) => {
    const world = setup(),
      enemy = createTank(
        100,
        {
          ...STARTER,
          avatar: false,
          speed: 0,
          parts: [STARTER.parts[0], { ...STARTER.parts[1], type: 4024 }],
        },
        'enemy',
        80,
        0,
      );
    world.player.design = { ...world.player.design, classId: tier };
    enemy.guns[0].counter = 80;
    importActorFixtures(world);
    tickGuns(world, enemy, emptyInput());
    return world.player.velocity.x;
  };
  // Same distance, so the push follows the tier's force alone: 3, 2.1 and 1.5 at tiers 6, 7, 8.
  const [six, seven, eight] = [pushed(6), pushed(7), pushed(8)];
  expect(eight).toBeLessThan(0);
  expect(Math.abs(seven)).toBeLessThan(Math.abs(six));
  expect(seven).toBeCloseTo((six * 2.1) / 3, 5);
  expect(eight).toBeCloseTo((six * 1.5) / 3, 5);
});

test('neutralizer consumes its fuse flag, immediately creates scaled clips and cools only while armed', () => {
  const world = setup(3017),
    enemy = createTank(
      100,
      { ...STARTER, avatar: false, parts: [STARTER.parts[0], { ...STARTER.parts[1], type: 4023 }] },
      'enemy',
      100,
      0,
    );
  const gun = enemy.guns[0],
    bullet = shot(world, 3017);
  const runtime = world.runtimeFor(world.field);
  expect(gun.counter).toBe(240);
  tickGuns(world, enemy, emptyInput());
  expect(bullet.dead).toBe(false);
  runtime.apocalypse = true;
  tickGuns(world, enemy, emptyInput());
  expect(bullet.dead).toBe(true);
  expect(runtime.apocalypse).toBe(false);
  expect(gun.counter).toBe(0);
  expect(world.effects.map((e) => [e.symbol, e.scale, e.duration])).toEqual([[2212, 3, 29]]);
  tickGuns(world, enemy, emptyInput());
  expect(gun.counter).toBe(0);
});

test('Area Burst immediately detaches only hostile destroyable shots, without impact callbacks', () => {
  const world = setup(3003, 5006),
    gun = world.player.guns[0],
    pos = world.muzzle(world.player, gun);
  function enemyShot(type: number, offset = 0) {
    const owner = createTank(
      world.nextId(),
      { ...STARTER, avatar: false, parts: [STARTER.parts[0], { ...STARTER.parts[1], type }] },
      'enemy',
    );
    const before = world.bullets.length;
    world.spawnVolley(owner, owner.guns[0], WEAPONS[type]);
    const bullet = world.bullets[before];
    Object.assign(bullet, { x: pos.x + offset, y: pos.y });
    return bullet;
  }
  const seeker = enemyShot(4002, 145),
    orbital = enemyShot(4010),
    sapper = enemyShot(4012),
    outside = enemyShot(4002, 145.01),
    nonfinite = enemyShot(4002, NaN),
    ordinary = enemyShot(4001),
    mine = enemyShot(4009),
    seekerMine = enemyShot(4021),
    rocket = enemyShot(4020),
    friendly = shot(world, 5006);
  Object.assign(friendly, pos);
  seekerMine.detonating = 1; // Armed/seeking still does not mean destroyable.
  world.runtimeFor(world.field).clearEffectQueue();
  world.fireGun(world.player, gun, emptyInput());
  expect(world.bullets).toEqual([outside, nonfinite, ordinary, mine, seekerMine, rocket, friendly]);
  expect([seeker, orbital, sapper].every((bullet) => !bullet.dead)).toBe(true);
  expect(queue(world).map((effect) => effect.symbol)).toEqual([1789]);
  expect(world.effects).toEqual([]);
});

test('Area Stun changes state immediately through shields and forcefields, with independent marks', () => {
  const world = setup(3002),
    gun = world.player.guns[0],
    pos = world.muzzle(world.player, gun);
  const enemies = [0, 145, 145.01, NaN].map((offset, i) =>
    fixtureEnemy(
      100 + i,
      {
        ...STARTER,
        avatar: false,
        life: 100,
        parts: [STARTER.parts[0], ...(i === 1 ? [{ ...STARTER.parts[1], type: 5005 }] : [])],
      },
      pos.x + offset,
      pos.y,
    ),
  );
  enemies[0].shield = 100;
  world.field.enemies = enemies;
  importActorFixtures(world);
  world.fireGun(world.player, gun, emptyInput());
  expect(enemies.map((enemy) => [enemy.stunned, enemy.status.stun])).toEqual([
    [true, 101],
    [true, 101],
    [false, 0],
    [false, 0],
  ]);
  expect(enemies.map((enemy) => enemy.life)).toEqual([100, 100, 100, 100]);
  expect(enemies[0].statusDecoration).toMatchObject({ kind: 'stun', duration: 100, artAge: 0 });
  expect(enemies[1].statusDecoration).toBeUndefined();
  expect(queue(world).map((effect) => effect.symbol)).toEqual([1789]);
});

test('Area Burst flushes lethal enemies before returning and preserves their non-destroyable pods', () => {
  const world = setup(3003),
    gun = world.player.guns[0],
    pos = world.muzzle(world.player, gun),
    enemy = createTank(
      100,
      {
        ...STARTER,
        avatar: false,
        life: 25,
        parts: [STARTER.parts[0], { ...STARTER.parts[1], type: 4022 }],
      },
      'enemy',
      pos.x,
      pos.y,
    );
  world.field.enemies = [enemy];
  importActorFixtures(world);
  world.fireGun(world.player, gun, emptyInput());
  expect(world.field.enemies).toEqual([]);
  expect(world.runtimeFor(world.field).enemyRemovals).toEqual([]);
  expect(world.stats.kills).toBe(1);
  expect(world.bullets).toHaveLength(6);
  expect(world.bullets.every((bullet) => bullet.kind === 'seekerMine' && !bullet.dead)).toBe(true);
});

for (const type of [3011, 3012])
  test(`teleporter ${type} moves the retained field through the full secondary frame`, () => {
    const world = setup(type),
      field = world.currentWrapper;
    world.player.guns[0].part = { ...world.player.guns[0].part, x: 10, y: 0, scale: 1 };
    const calls: number[] = [];
    world.onCameraMove = (x) => {
      calls.push(x);
      if (x === 80) {
        expect(world.fieldDisplays.readPose(field).pose.x).toBe(-80);
        expect(world.fieldDisplays.readPose(field, 'avatarUnder').pose.x).toBe(80);
        expect(world.worldDisplays.read(field, 'bullet').pose.x).toBe(0);
      }
    };
    world.step({ ...emptyInput(), secondary: true, aim: { x: 375, y: 225 } });
    expect(world.player.x).toBe(80);
    expect(world.actorParents.point(world.player, field)).toEqual({ x: 80, y: 0 });
    expect(calls).toEqual([0, 80]);
    expect(world.worldDisplays.read(field, 'bullet').pose.x).toBe(-80);
    world.step(emptyInput());
    expect(world.player.x).toBe(80);
    expect(world.fieldDisplays.readPose(field).pose.x).toBe(-80);
  });

test('a teleport goes to the teleport point of the input when it has one, not to the aim', () => {
  const world = setup(3011);
  world.player.guns[0].part = { ...world.player.guns[0].part, x: 10, y: 0, scale: 1 };
  world.step({
    ...emptyInput(),
    secondary: true,
    aim: { x: 375, y: 225 },
    teleport: { x: 415, y: 225 },
  });
  // 40 further than the aim point alone takes it (80, above).
  expect(world.player.x).toBe(120);
});

test('rocket drawing follows immediate registration and targets that exact constructed child', () => {
  const world = setup(3015),
    rocket = shot(world, 3015);
  rocket.x = rocket.y = 0;
  rocket.angle = rocket.heading = 0;
  rocket.wobbleAmplitude = 0;
  const created: number[] = [];
  const create = world.effectEngine.create.bind(world.effectEngine);
  world.effectEngine.create = (...args) => {
    const clip = args[0];
    if ('duration' in clip && clip.symbol === 2175) {
      expect(clip.playback!.lineTarget!.lines).toEqual([]);
      created.push(clip.x);
    }
    create(...args);
  };
  for (let i = 0; i < 6; i++) tickBullet(world, rocket, emptyInput());
  expect(created).toEqual([30, 60]);
  expect(world.effects.map((clip) => clip.playback!.lineTarget!.lines)).toEqual([
    [],
    [{ x: -30, y: 0, width: 2, color: 0xffffff, alpha: 0.3 }],
  ]);
});
