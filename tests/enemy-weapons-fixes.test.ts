import { describe, expect, test } from 'bun:test';
import { AVATARS, STARTER } from '../src/game/data/catalog';
import type { Field, Projectile, Tank, TankDesign, TankPart } from '../src/game/core/types';
import { fieldRadius } from '../src/game/core/field-radius';
import { captureCheckpoint } from '../src/game/simulation/checkpoint';
import { restoreCheckpoint } from '../src/game/simulation/checkpoint-restore';
import { createProjectile } from '../src/game/simulation/create-projectile';
import { emptyInput, World } from '../src/game/simulation/world';
import { createTank } from '../src/game/simulation/tank';
import { tickGuns } from '../src/game/simulation/weapons';
import { importActorFixtures } from './fixtures/actor-attachments';
import { setFieldFixtureLayout } from './fixtures/field-layout';

// Decision 180 and 186 follow-ups: an enemy's Seeker Flak shoots down player seekers, and the
// arena's "enemy fire off" switch stops every offensive enemy part, not only its shots.

const base = AVATARS[0];
const bubble = base.parts.find((p) => Math.floor(p.type / 1000) === 1)!;
const part = (type: number, key: string): TankPart => ({ ...bubble, key, type, twin: '' });
const design = (types: number[], id = 'e1'): TankDesign => ({
  ...base,
  id,
  avatar: false,
  sourceCode: undefined,
  parts: [bubble, ...types.map((type, i) => part(type, `w${i}`))],
});
const HUGE = 1e6;
function arena() {
  const world = new World([], [STARTER], 2, undefined, undefined, undefined, undefined, true);
  world.player.life = world.player.maxLife = HUGE;
  return world;
}
function spawn(world: World, types: number[], at = { x: 100, y: 0 }) {
  const enemy = world.spawnEnemy(design(types), at);
  enemy.movement.stationary = true;
  enemy.life = enemy.maxLife = HUGE;
  return enemy;
}
const shot = (over: Partial<Projectile>) =>
  createProjectile(1000 + Math.floor(Math.random() * 1e6), {
    owner: -1,
    enemy: true,
    kind: 'shell',
    symbol: 1721,
    x: 0,
    y: 0,
    angle: 0,
    speed: 0,
    damage: 0,
    ...over,
  });

test("an enemy's flak burst removes a player seeker next to it", () => {
  const world = arena();
  const flak = shot({ enemy: true, kind: 'flak', symbol: 1721, x: 300, y: 0 });
  const seeker = shot({ enemy: false, kind: 'seeker', symbol: 1807, x: 330, y: 0 });
  seeker.life = Infinity;
  world.bullets.push(flak, seeker);
  world.explode(flak, 60, 2);
  expect(world.bullets.includes(seeker)).toBe(false);
});

describe('enemy fire off', () => {
  const offensive = [3002, 3003, 3006, 3007, 3016, 3019];
  /** Runs one enemy with the part and says what it did to the player, the field and the shots. */
  function effects(type: number, fire: boolean) {
    const world = arena();
    world.enemyFire = fire;
    const enemy = spawn(world, [type], { x: 100, y: 0 });
    const homing = shot({ enemy: false, kind: 'seeker', symbol: 1807, x: 100, y: -60 });
    homing.life = Infinity;
    world.bullets.push(homing);
    for (let f = 0; f < 600; f++) world.step(emptyInput());
    return {
      hurt: world.player.life < HUGE,
      stunned: world.player.status.stun > 0,
      minions: world.field.enemies.some((e) => e !== enemy && !e.dead),
      shotGone: !world.bullets.includes(homing) || homing.dead || homing.enemy,
    };
  }
  for (const type of offensive)
    test(`${type} does nothing while the switch is off, and something while it is on`, () => {
      const on = effects(type, true);
      expect(Object.values(on).some(Boolean), 'acts when on').toBe(true);
      expect(effects(type, false)).toEqual({
        hurt: false,
        stunned: false,
        minions: false,
        shotGone: false,
      });
    });

  test('4026 Spike does not hurt or push the player while the switch is off', () => {
    const life = (fire: boolean) => {
      const world = new World([], [], 3);
      world.enemyFire = fire;
      const owner = createTank(
        world.nextId(),
        {
          ...STARTER,
          id: 'E-spike',
          avatar: false,
          speed: 0,
          parts: [STARTER.parts[0], { ...STARTER.parts[1], type: 4026, rotation: 0 }],
        },
        'enemy',
        0,
        0,
        undefined,
        undefined,
        world,
      );
      world.field.enemies = [owner];
      importActorFixtures(world);
      world.player.life = 40;
      world.player.radius = 0.1;
      Object.assign(world.player, world.muzzle(owner, owner.guns[0], 13, 6));
      setFieldFixtureLayout(world);
      world.hitTest = () => true;
      world.actorParents.sync(world);
      tickGuns(world, owner, emptyInput());
      return world.player.life;
    };
    expect(life(true)).toBeLessThan(40);
    expect(life(false)).toBe(40);
  });

  test('a 2017 beam that is out goes when the switch goes off, and comes back when it is on', () => {
    const world = arena();
    const enemy = spawn(world, [2017]);
    const beams = () => world.bullets.filter((b) => b.owner === enemy.uid && b.kind === 'beam');
    for (let f = 0; f < 300 && beams().length === 0; f++) world.step(emptyInput());
    expect(beams().length).toBe(1);
    world.enemyFire = false;
    for (let f = 0; f < 10; f++) world.step(emptyInput());
    expect(beams().length).toBe(0);
    const life = world.player.life;
    for (let f = 0; f < 300; f++) world.step(emptyInput());
    expect(world.player.life).toBe(life);
    world.enemyFire = true;
    for (let f = 0; f < 300 && beams().length === 0; f++) world.step(emptyInput());
    expect(beams().length).toBe(1);
  });

  test("a stunned enemy's 2017 beam goes at once when the switch goes off", () => {
    const world = arena();
    const enemy = spawn(world, [2017]);
    const beams = () =>
      world.bullets.filter((b) => b.owner === enemy.uid && b.kind === 'beam' && !b.dead);
    for (let f = 0; f < 300 && beams().length === 0; f++) world.step(emptyInput());
    expect(beams().length).toBe(1);
    // A stunned enemy skips its gun tick, so the switch cannot rely on the next trigger.
    enemy.status.stun = 1000;
    world.enemyFire = false;
    const life = world.player.life;
    world.step(emptyInput());
    expect(beams().length).toBe(0);
    for (let f = 0; f < 40; f++) world.step(emptyInput());
    expect(world.player.life).toBe(life);
  });

  test("the Leviathan's 4023 still clears a player Apocalypse while the switch is off", () => {
    const world = arena();
    world.enemyFire = false;
    const enemy = spawn(world, [4023]);
    const apocalypse = shot({ enemy: false, kind: 'apocalypse', symbol: 1721, x: 0, y: -80 });
    apocalypse.life = Infinity;
    world.bullets.push(apocalypse);
    world.runtimeFor(world.field).apocalypse = true;
    world.fireGun(
      enemy,
      enemy.guns.find((g) => g.part.type === 4023)!,
      emptyInput(),
    );
    expect(apocalypse.dead).toBe(true);
    expect(world.runtimeFor(world.field).apocalypse).toBe(false);
  });
});

/** A world in the middle of a crossing, with the field it is going to. */
function crossing() {
  const world = new World([], [STARTER], 17);
  world.player.life = world.player.maxLife = HUGE;
  world.jump({ x: 1, y: 0 });
  world.step(emptyInput());
  if (!world.transit) throw new Error('No crossing');
  return { world, next: world.transit.next };
}
/** An enemy standing in the incoming field of a crossing. */
function incoming(world: World, field: Field, types: number[], id: string) {
  const enemy = createTank(world.nextId(), design(types, id), 'enemy', 120, 0, HUGE, HUGE, world);
  world.attachActor(enemy, field);
  field.enemies.push(enemy);
  return enemy;
}
/** Fires a gun the way the incoming field's tick does, with that field as the context. */
function fireInField(world: World, field: Field, enemy: Tank, type: number) {
  const gun = enemy.guns.find((g) => g.part.type === type)!;
  (world as unknown as { inField(f: Field, run: () => void): void }).inField(field, () =>
    world.fireGun(enemy, gun, emptyInput()),
  );
  return gun;
}

describe('crossings', () => {
  test('a bay fired during a crossing puts its minion in its own field, and it dies with it', () => {
    const { world, next } = crossing();
    const owner = incoming(world, next, [3007], 'bay-owner');
    fireInField(world, next, owner, 3007);
    const minion = next.enemies.find((e) => e.bayOwner === owner.uid);
    expect(minion).toBeDefined();
    expect(world.currentWrapper.enemies.some((e) => e.bayOwner === owner.uid)).toBe(false);
    world.kill(owner);
    expect(minion!.dead).toBe(true);
  });

  test('a 2017 beam declined during a crossing is made again once the enemy can fire', () => {
    const { world, next } = crossing();
    const enemy = incoming(world, next, [2017], 'beamer');
    const gun = fireInField(world, next, enemy, 2017);
    expect(gun.beamRefs).toBeUndefined();
    for (let f = 0; f < 600 && world.transit; f++) world.step(emptyInput());
    expect(world.transit).toBeNull();
    expect(world.currentWrapper).toBe(next);
    world.fireGun(enemy, gun, emptyInput());
    expect(world.bullets.some((b) => b.owner === enemy.uid && b.kind === 'beam')).toBe(true);
  });
});

test('a bay minion pushed out of the field counts for no Pro Sumo', () => {
  const world = arena();
  const owner = spawn(world, [3007]);
  for (let f = 0; f < 400 && !world.field.enemies.some((e) => e.bayOwner === owner.uid); f++)
    world.step(emptyInput());
  const minion = world.field.enemies.find((e) => e.bayOwner === owner.uid)!;
  expect(minion).toBeDefined();
  minion.x = fieldRadius(world.field) + 100;
  minion.y = 0;
  minion.movement.stationary = true;
  world.step(emptyInput());
  expect(minion.dead).toBe(true);
  expect(world.stats.sumo).toBe(0);
  // A regular enemy pushed out still counts.
  const other = spawn(world, [], { x: fieldRadius(world.field) + 100, y: 0 });
  world.step(emptyInput());
  expect(other.dead).toBe(true);
  expect(world.stats.sumo).toBe(1);
});

test('a v0.4.0 save whose custom enemy has no clocks for its player parts loads and fires them', () => {
  const world = new World([], [STARTER], 17);
  world.jump({ x: 1, y: 0 });
  for (let i = 0; i < 300 && world.mode === 'transit'; i++) world.step(emptyInput());
  world.player.life = world.player.maxLife = HUGE;
  for (const e of world.field.enemies) e.dead || world.kill(e);
  world.step(emptyInput());
  const enemy = world.spawnEnemy(design([2001, 4001, 3002], 'old-save'), { x: 160, y: 0 });
  enemy.movement.stationary = true;
  for (let f = 0; f < 5; f++) world.step(emptyInput());
  const result = captureCheckpoint(world);
  if (!result.safe) throw new Error(`Not safe to capture: ${result.reason}`);
  const data = JSON.parse(JSON.stringify(result.checkpoint));
  // v0.4.0 kept clocks for an enemy's 4xxx and 6xxx parts only.
  let stripped = 0;
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const npc = node as { design?: TankDesign; guns?: { key: string }[] };
    if (npc.design?.id === 'old-save' && Array.isArray(npc.guns)) {
      const keys = new Map(npc.design.parts.map((p) => [p.key, p.type]));
      const before = npc.guns.length;
      npc.guns = npc.guns.filter((g) => [4, 6].includes(Math.floor(keys.get(g.key)! / 1000)));
      stripped += before - npc.guns.length;
    }
    for (const value of Object.values(node)) walk(value);
  };
  walk(data);
  expect(stripped).toBe(2);
  const restored = restoreCheckpoint(data);
  if (!restored.ok) throw new Error(`Not restored: ${restored.reason}`);
  const back = restored.world;
  back.player.life = back.player.maxLife = HUGE;
  const again = back.field.enemies.find((e) => e.design.id === 'old-save')!;
  expect(again.guns.map((g) => g.part.type)).toEqual(enemy.guns.map((g) => g.part.type));
  const fired = new Set<number>();
  const original = back.fireGun.bind(back);
  back.fireGun = (t, g, i) => {
    if (t === again) fired.add(g.part.type);
    return original(t, g, i);
  };
  for (let f = 0; f < 600; f++) back.step(emptyInput());
  expect(fired.has(2001)).toBe(true);
});
