import { expect, test } from 'bun:test';
import { actorPlaybackCount } from '../src/game/core/actor-artwork';
import { STARTER } from '../src/game/data/catalog';
import { createTank } from '../src/game/simulation/tank';
import { World, emptyInput } from '../src/game/simulation/world';

// The world owns the animation poses the shapes read: held strongly, dropped where the
// playback registries release a tank's artwork.

const design = { ...STARTER, parts: [{ ...STARTER.parts[0], type: 1501 }] };
const spawn = (world: World) =>
  createTank(world.nextId(), design, 'enemy', 0, 0, undefined, undefined, world);

test('a pose read twice is the same clip, and a tank keeps its pose while the world holds it', () => {
  const world = new World([], [], 5),
    tank = spawn(world),
    part = tank.design.parts[0];
  const clip = world.poses.partClip(tank, part);
  expect(world.poses.partClip(tank, part)).toBe(clip);
  world.step({ ...emptyInput() });
  expect(world.poses.partClip(tank, part)).toBe(clip);
});

test('releasing a tank freezes its pose and stops its playback; other tanks keep theirs', () => {
  const world = new World([], [], 5),
    leaving = spawn(world),
    staying = spawn(world);
  const before = [leaving, staying].map((t) => world.poses.partClip(t, t.design.parts[0]));
  const observed = actorPlaybackCount(leaving);
  expect(observed).toBe(1);
  const frame = before[0].age;
  world.actorArtwork.release(leaving);
  expect(actorPlaybackCount(leaving)).toBe(observed - 1);
  expect(world.poses.partClip(staying, staying.design.parts[0])).toBe(before[1]);
  // A late read returns the frozen pose, not a new clip, and registers nothing.
  for (let i = 0; i < 3; i++) world.step({ ...emptyInput() });
  const late = world.poses.partClip(leaving, leaving.design.parts[0]);
  expect(late).toBe(before[0]);
  expect(late.age).toBe(frame);
  expect(actorPlaybackCount(leaving)).toBe(0);
});

test('a field unload keeps only the poses of the tanks the world still holds', () => {
  const world = new World([], [], 5),
    kept = spawn(world),
    dropped = spawn(world);
  const before = [kept, dropped].map((t) => world.poses.partClip(t, t.design.parts[0]));
  const frame = before[1].age;
  world.actorArtwork.releaseAllBut(new Set([kept]));
  expect(actorPlaybackCount(dropped)).toBe(0);
  expect(actorPlaybackCount(kept)).toBe(1);
  expect(world.poses.partClip(kept, kept.design.parts[0])).toBe(before[0]);
  // The unloaded tank's late read is the same frozen pose and registers nothing.
  for (let i = 0; i < 3; i++) world.step({ ...emptyInput() });
  const late = world.poses.partClip(dropped, dropped.design.parts[0]);
  expect(late).toBe(before[1]);
  expect(late.age).toBe(frame);
  expect(actorPlaybackCount(dropped)).toBe(0);
});

test('two worlds keep separate poses for separate tanks', () => {
  const a = new World([], [], 5),
    b = new World([], [], 5);
  expect(a.poses).not.toBe(b.poses);
  const tank = spawn(a);
  expect(b.poses.partClip(tank, tank.design.parts[0])).not.toBe(
    a.poses.partClip(tank, tank.design.parts[0]),
  );
});
