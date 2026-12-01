import { expect, test } from 'bun:test';
import { AssetPack } from '../src/game/assets/asset-pack';
import type { SpriteInfo } from '../src/game/core/art/art-types';
import { actorPlaybackCount } from '../src/game/core/actor-artwork';
import { ENEMIES, STARTER } from '../src/game/data/catalog';
import metadata from '../src/game/data/part-timelines.json';
import type { Tank } from '../src/game/core/types';
import { clearPickups } from '../src/game/simulation/pickup-display';
import { movePickup, spawnPickups, tickPickups } from '../src/game/simulation/pickups';
import { createTank } from '../src/game/simulation/tank';
import { World, emptyInput } from '../src/game/simulation/world';
import { setFieldFixtureLayout } from './fixtures/field-layout';

const counts = (world: World) => ({
  effects: world.effectEngine.artwork.clockCount,
  pickups: world.pickupDisplays.clockCount,
  tanks: world.actorArtwork.clockCount,
});
function steps(world: World, frames: number) {
  for (let i = 0; i < frames; i++) world.step(emptyInput());
}
function arrive(world: World) {
  world.player.x = world.transit!.target.x;
  world.player.y = world.transit!.target.y;
  setFieldFixtureLayout(world);
  world.step(emptyInput());
  expect(world.transit).toBeNull();
}
function cross(world: World, x: number) {
  world.jump({ x, y: 0 });
  arrive(world);
}
const far = { x: 200, y: 0 };

test('a completed, discarded or cleared effect releases its clock', () => {
  const world = new World([], [], 5),
    before = counts(world).effects;
  world.addCombatEffect(far, 'impact', {}, true);
  expect(counts(world).effects).toBe(before + 1);
  steps(world, 20);
  expect(counts(world).effects).toBe(before);

  world.effectEngine.discard(world.addCombatEffect(far, 'impact', {}, true));
  expect(counts(world).effects).toBe(before);

  world.addCombatEffect(far, 'impact', {}, true);
  world.effectEngine.clear();
  expect(counts(world).effects).toBe(before);
});

test('field unload releases effects still queued for a field that never flushes again', () => {
  const world = new World([], [], 5),
    before = counts(world).effects;
  world.jump({ x: 1, y: 0 });
  const superseded = world.transit!.next;
  world.addCombatEffect(far, 'impact', {}, false, superseded);
  world.jump({ x: 1, y: 0 });
  world.addCombatEffect(far, 'impact', {}, false, world.currentWrapper);
  // Queue after the leaving field's last flush, as an effect callback can on arrival.
  const leaving = world.currentWrapper,
    clear = world.effectEngine.clear.bind(world.effectEngine);
  world.effectEngine.clear = () => {
    world.addCombatEffect(far, 'impact', {}, false, leaving);
    clear();
  };
  arrive(world);
  steps(world, 20);
  expect(counts(world).effects).toBe(before);
});

test('field unload also releases effects queued for a completed outgoing field', () => {
  const world = new World([], [], 5),
    before = counts(world).effects;
  world.jump({ x: 1, y: 0 });
  world.fieldVisit.completed = true;
  const leaving = world.currentWrapper,
    clear = world.effectEngine.clear.bind(world.effectEngine);
  // An incoming repulsor queues a ripple after the leaving field's last flush.
  world.effectEngine.clear = () => {
    world.addCombatEffect(far, 'ripple', {}, false, leaving);
    clear();
  };
  arrive(world);
  steps(world, 20);
  expect(counts(world).effects).toBe(before);
});

test('a disposed pack stops advancing the clips it registered on live tanks', () => {
  const pack = new AssetPack();
  Object.assign(pack, {
    sprites: new Map((metadata.sprites as SpriteInfo[]).map((s) => [s.id, s])),
  });
  const design = { ...STARTER, parts: [{ ...STARTER.parts[0], type: 1501 }] };
  const world = new World([], [], 5);
  const tank: Tank = createTank(world.nextId(), design, 'enemy', 0, 0, undefined, undefined, world);
  const clip = pack.partClip(tank, design.parts[0]);
  steps(world, 3);
  const age = clip.age;
  expect(age).toBeGreaterThan(0);
  pack.dispose();
  expect(actorPlaybackCount(tank)).toBe(0);
  steps(world, 5);
  expect(clip.age).toBe(age);
});

test('a collected, escaped or cleared pickup releases its clock', () => {
  const world = new World([], [], 5);
  const spawn = () => {
    spawnPickups(world, far, 1);
    expect(counts(world).pickups).toBe(1);
    return world.pickups[0];
  };
  spawn().collected = true;
  tickPickups(world);
  expect(counts(world).pickups).toBe(0);

  const escaped = spawn();
  escaped.x = 10000;
  movePickup(world, escaped);
  expect(counts(world).pickups).toBe(0);

  spawn();
  clearPickups(world, world.field);
  expect(counts(world).pickups).toBe(0);
});

test('field unload releases pickups left behind, including array-only removals', () => {
  const world = new World([], [], 5);
  world.field.cleared = false;
  spawnPickups(world, far, 2);
  world.pickups = [world.pickups[0]];
  world.jump({ x: 1, y: 0 });
  expect(counts(world).pickups).toBe(2);
  arrive(world);
  expect(counts(world).pickups).toBe(0);
});

test('a killed enemy or ally releases its clock when its field removes it', () => {
  const world = new World([], [], 5),
    before = counts(world).tanks;
  const enemy = world.spawnEnemy(ENEMIES[0], far),
    ally = world.spawnAlly(ENEMIES[0], { x: -200, y: 0 });
  expect(counts(world).tanks).toBe(before + 2);
  world.kill(enemy);
  world.kill(ally);
  steps(world, 1);
  expect(counts(world).tanks).toBe(before);
  const frozen = [enemy.artAge, ally.artAge];
  steps(world, 5);
  expect([enemy.artAge, ally.artAge]).toEqual(frozen);
});

test('field unload releases allies and replaced avatars but keeps cached enemies', () => {
  const world = new World([], [], 5);
  world.editPlayer(STARTER);
  world.spawnAlly(ENEMIES[0], far);
  const enemy = world.spawnEnemy(ENEMIES[0], { x: -200, y: 0 });
  // A replaced avatar can still be a shot's target until the field goes.
  expect(counts(world).tanks).toBe(4);
  world.jump({ x: 1, y: 0 });
  const fresh = world.transit!.next.enemies.length;
  arrive(world);
  expect(counts(world).tanks).toBe(2 + fresh);
  const age = enemy.artAge;
  steps(world, 3);
  expect(enemy.artAge).toBe(age + 3);
});

test("a pack replacing a tank's mounted playback drops the old one", () => {
  const pack = new AssetPack();
  Object.assign(pack, {
    sprites: new Map((metadata.sprites as SpriteInfo[]).map((s) => [s.id, s])),
  });
  const design = { ...STARTER, parts: [{ ...STARTER.parts[0], type: 1501 }] };
  const world = new World([], [], 5);
  const tank: Tank = createTank(world.nextId(), design, 'enemy', 0, 0, undefined, undefined, world);
  const old = pack.partClip(tank, design.parts[0]);
  tank.design = { ...design };
  const next = pack.partClip(tank, tank.design.parts[0]);
  expect(next).not.toBe(old);
  expect(actorPlaybackCount(tank)).toBe(1);
  const age = old.age;
  steps(world, 5);
  expect(old.age).toBe(age);
  expect(next.age).toBeGreaterThan(0);
});

test('a long headless run keeps every registry bounded by what the world holds', () => {
  const world = new World([], [], 17);
  const peak = { effects: 0, pickups: 0 };
  let direction = 1;
  for (let frame = 0; frame < 4000; frame++) {
    if (frame % 200 === 0) {
      // Cross back and forth, so cached fields are restored and rolled ones left behind.
      if (!world.transit) {
        cross(world, direction);
        if (frame % 600 === 0) direction = -direction;
      }
      for (const enemy of [...world.field.enemies].slice(0, 3)) world.kill(enemy);
    }
    world.player.life = 1;
    if (world.mode !== 'playing') break;
    world.step({ ...emptyInput(), fire: true, aim: { x: 275 + (frame % 300) - 150, y: 100 } });
    world.drainEvents();
    peak.effects = Math.max(peak.effects, counts(world).effects);
    peak.pickups = Math.max(peak.pickups, counts(world).pickups);
    const held = new Set([
      world.player,
      ...world.cache.tanks(),
      ...world
        .attachedFields()
        .flatMap(({ field, runtime }) => [
          ...world.actorParents.owned(field),
          ...field.enemies,
          ...runtime.allies,
        ]),
    ]);
    expect(counts(world).tanks).toBeLessThanOrEqual(held.size);
  }
  expect(world.stats.frames).toBeGreaterThan(3000);
  expect(world.stats.kills).toBeGreaterThan(10);
  expect(world.stats.shots).toBeGreaterThan(50);
  expect(peak.effects).toBeGreaterThan(0);
  expect(peak.pickups).toBeGreaterThan(0);
  expect(peak.effects).toBeLessThan(100);
  expect(peak.pickups).toBeLessThan(300);
});
