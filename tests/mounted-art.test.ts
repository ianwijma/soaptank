import { expect, test } from 'bun:test';
import { ClipTimeline } from '../src/game/core/art/clip-timeline';
import { STARTER } from '../src/game/data/catalog';
import { createTank } from '../src/game/simulation/tank';
import { World, emptyInput } from '../src/game/simulation/world';
import { massiveChargeFrame } from '../src/game/core/mounted-art';

// Mounted poses are created with the tank and stepped by the world's artwork pass, so each test
// moves them with `world.artworkFrame()` and reads them afterwards. Reading moves nothing.
function setup() {
  const world = new World([], [], 1);
  world.field.enemies = [];
  world.player = createTank(
    991,
    {
      ...STARTER,
      parts: [0, 1].map((i) => ({
        ...STARTER.parts[1],
        type: 3008,
        key: `massive-${i}`,
      })),
    },
    'player',
  );
  const tank = world.player;
  // The stage owns the tank's artwork clock, as for every tank the world builds.
  world.actorArtwork.construct(tank);
  const pose = (index = 0) =>
    world.poses.partClip(tank, tank.guns[index].part).children.get(19)!.clip;
  const fire = (index = 0) => world.fireGun(tank, tank.guns[index], emptyInput());
  const frames = (count: number) => {
    for (let i = 0; i < count; i++) world.artworkFrame();
  };
  return { world, tank, pose, fire, frames };
}

test('play resumes a stopped script without rerunning it or restarting an active frame', () => {
  const clip = new ClipTimeline(27, { 1: { type: 'stop' } });
  clip.tick();
  clip.play();
  expect(clip.frame).toBe(1);
  expect(clip.playing).toBe(true);
  expect(clip.tick()).toBe(2);
  clip.play();
  expect(clip.frame).toBe(2);
  for (let i = 0; i < 26; i++) clip.tick();
  expect(clip.frame).toBe(1);
  expect(clip.playing).toBe(false);
});

test('charge artwork uses the shared mounted timeline and removes particles on frame27', () => {
  const { tank, pose, fire, frames } = setup();
  const charge = pose();
  frames(1); // Initialize the stopped frame before the play call.
  expect(charge.placements).toHaveLength(0);
  fire();
  frames(1);
  expect([tank.artAge, charge.frame]).toEqual([2, 2]);
  expect(charge.placements.length).toBeGreaterThan(0);
  frames(25);
  expect(charge.frame).toBe(27);
  expect(charge.placements).toHaveLength(0);
  frames(1);
  expect(charge.frame).toBe(1);
});

test('each mount resumes after its initialized frame1 and reading changes nothing', () => {
  // `dense` is read after every frame, `sparse` not until the end: the poses are the same.
  const sparse = setup(),
    dense = setup();
  for (const run of [sparse, dense]) {
    run.frames(1);
    run.fire();
  }
  for (let elapsed = 0; elapsed <= 26; elapsed++) {
    if (elapsed) {
      dense.frames(1);
      sparse.frames(1);
    }
    expect(dense.pose().frame).toBe(elapsed + 1);
    expect(massiveChargeFrame(dense.tank.guns[0], dense.tank.artAge)).toBe(elapsed + 1);
  }
  expect(sparse.pose().frame).toBe(dense.pose().frame);
  expect(sparse.pose(1).frame).toBe(1);
  sparse.frames(1);
  dense.frames(1);
  expect([sparse.pose().frame, dense.pose().frame]).toEqual([1, 1]);
  expect(massiveChargeFrame(sparse.tank.guns[0], sparse.tank.artAge)).toBe(1);
  sparse.fire(1);
  sparse.frames(3);
  expect([sparse.pose().frame, sparse.pose(1).frame]).toEqual([1, 4]);
});

test('overlapping play calls preserve phase, later episodes catch up and new tanks start idle', () => {
  const { world, tank, pose, fire, frames } = setup();
  frames(1);
  fire();
  frames(9);
  fire();
  expect(tank.guns[0].mountedPlay?.age).toBe(2);
  expect(tank.artAge).toBe(10);
  expect(pose().frame).toBe(10);
  frames(190);
  // The previous loop is idle, even if nobody rendered its completion.
  fire();
  frames(5);
  expect(tank.artAge).toBe(205);
  expect(pose().frame).toBe(6);
  const replacement = createTank(992, tank.design, 'player', 0, 0, undefined, undefined, world);
  frames(3);
  expect(
    world.poses.partClip(replacement, replacement.guns[0].part).children.get(19)!.clip.frame,
  ).toBe(1);
});

test('pause and crossing keep mounted art advancing while forcefield copies stay idle', () => {
  const { world, tank, fire, pose } = setup();
  world.advanceArtwork(); // Explicitly initialize the stopped frame before the play call.
  fire();
  world.pause();
  for (let i = 0; i < 8; i++) world.step(emptyInput());
  expect([tank.age, tank.artAge, pose().frame]).toEqual([0, 9, 9]);
  const clone = world.poses.forcefieldPartClip(tank, tank.guns[0].part);
  expect(clone.children.get(19)!.clip.frame).toBe(1);
  world.resume();
  world.jump({ x: 1, y: 0 });
  for (let i = 0; i < 3; i++) world.step(emptyInput());
  expect(tank.artAge).toBe(12);
  expect(pose().frame).toBe(12);
  expect(tank.guns[0].mountedPlay?.age).toBe(2);
});
