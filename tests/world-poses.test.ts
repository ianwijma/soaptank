import { expect, test } from 'bun:test';
import type { ArtClip } from '../src/game/core/art/art-clip';
import type { Tank, TankDesign } from '../src/game/core/types';
import { ENEMIES, STARTER } from '../src/game/data/catalog';
import { createTank } from '../src/game/simulation/tank';
import { World, emptyInput } from '../src/game/simulation/world';

// The world owns the animation poses the shapes read. It creates a tank's mounted poses with the
// tank and steps them in its artwork pass, holds them strongly, and drops them where the
// playback registries release a tank's artwork. Reading a pose moves nothing.

const design = { ...STARTER, parts: [{ ...STARTER.parts[0], type: 1501 }] };
const spawn = (world: World) =>
  createTank(world.nextId(), design, 'enemy', 0, 0, undefined, undefined, world);

test('a tank has its mounted poses before anything reads them, and they step without reads', () => {
  const world = new World([], [], 5);
  const before = world.poses.size;
  const tank = spawn(world);
  // Created with the tank, at the constructor frame, before any script runs.
  expect(world.poses.size).toBe(before + 1);
  expect(world.poses.phase(tank)).toEqual({ frame: 0, phase: 'constructor' });
  for (let i = 0; i < 5; i++) world.step({ ...emptyInput() });
  // Five frames later and still unread, the poses stand at the fifth frame.
  expect(world.poses.phase(tank)).toEqual({ frame: 5, phase: 'exit' });
  const clip = world.poses.partClip(tank, tank.design.parts[0]);
  expect(clip.age).toBe(5);
  expect(world.poses.size).toBe(before + 1);
});

test('a pose read twice is the same clip, and a tank keeps its pose while the world holds it', () => {
  const world = new World([], [], 5),
    tank = spawn(world),
    part = tank.design.parts[0];
  const clip = world.poses.partClip(tank, part);
  expect(world.poses.partClip(tank, part)).toBe(clip);
  world.step({ ...emptyInput() });
  expect(world.poses.partClip(tank, part)).toBe(clip);
});

test('reading a pose neither creates nor advances one', () => {
  const world = new World([], [], 5),
    tank = spawn(world),
    part = tank.design.parts[0];
  const clip = world.poses.partClip(tank, part),
    age = clip.age;
  for (let i = 0; i < 50; i++) world.poses.partClip(tank, part);
  expect(clip.age).toBe(age);
  expect(world.poses.phase(tank)).toEqual({ frame: 0, phase: 'constructor' });
  // A tank the world never built has no animation: its parts show their first frame, however
  // often they are read, and the world holds no pose for it.
  const foreign = createTank(world.nextId(), design, 'enemy');
  const size = world.poses.size;
  const first = world.poses.partClip(foreign, part);
  expect(first.age).toBe(1);
  world.step({ ...emptyInput() });
  foreign.artAge = 40;
  expect(world.poses.partClip(foreign, part)).toBe(first);
  expect(first.age).toBe(1);
  expect(world.poses.size).toBe(size);
  expect(world.poses.phase(foreign)).toBeUndefined();
});

test('releasing a tank freezes its pose and stops its playback; other tanks keep theirs', () => {
  const world = new World([], [], 5),
    leaving = spawn(world),
    staying = spawn(world);
  const before = [leaving, staying].map((t) => world.poses.partClip(t, t.design.parts[0]));
  const held = world.poses.size;
  for (let i = 0; i < 2; i++) world.step({ ...emptyInput() });
  const frame = before[0].age;
  expect(frame).toBe(2);
  world.actorArtwork.release(leaving);
  expect(world.poses.size).toBe(held - 1);
  expect(world.poses.partClip(staying, staying.design.parts[0])).toBe(before[1]);
  // A late read returns the frozen pose, not a new clip, and registers nothing.
  for (let i = 0; i < 3; i++) world.step({ ...emptyInput() });
  const late = world.poses.partClip(leaving, leaving.design.parts[0]);
  expect(late).toBe(before[0]);
  expect(late.age).toBe(frame);
  expect(before[1].age).toBe(frame + 3);
  expect(world.poses.size).toBe(held - 1);
});

test('a field unload keeps only the poses of the tanks the world still holds', () => {
  const world = new World([], [], 5),
    kept = spawn(world),
    dropped = spawn(world);
  const before = [kept, dropped].map((t) => world.poses.partClip(t, t.design.parts[0]));
  const held = world.poses.size;
  for (let i = 0; i < 2; i++) world.step({ ...emptyInput() });
  const frame = before[1].age;
  expect(held).toBe(3); // The avatar and the two tanks.
  world.actorArtwork.releaseAllBut(new Set([kept]));
  expect(world.poses.size).toBe(1);
  expect(world.poses.partClip(kept, kept.design.parts[0])).toBe(before[0]);
  // The unloaded tank's late read is the same frozen pose and registers nothing.
  for (let i = 0; i < 3; i++) world.step({ ...emptyInput() });
  const late = world.poses.partClip(dropped, dropped.design.parts[0]);
  expect(late).toBe(before[1]);
  expect(late.age).toBe(frame);
  expect(world.poses.size).toBe(1);
});

test('two worlds keep separate poses for separate tanks', () => {
  const a = new World([], [], 5),
    b = new World([], [], 5);
  expect(a.poses).not.toBe(b.poses);
  const tank = spawn(a);
  expect(b.poses.size).toBe(a.poses.size - 1);
  expect(b.poses.partClip(tank, tank.design.parts[0])).not.toBe(
    a.poses.partClip(tank, tank.design.parts[0]),
  );
});

// A scenario with animated bodies, a firing mounted gun and hits: the player's avatar has two
// wiggling bodies and a massive-charge gun, and fights three enemies whose bubbles animate.
const fighter: TankDesign = {
  ...STARTER,
  id: 'pose-fighter',
  parts: [
    { ...STARTER.parts[0], key: 'wiggle-a', type: 1501, x: 0, y: -14, scale: 1, rotation: 0 },
    { ...STARTER.parts[0], key: 'wiggle-b', type: 1501, x: 0, y: 14, scale: 1, rotation: 0 },
    { ...STARTER.parts[1], key: 'charge', type: 3008, x: 22, y: 0, scale: 1, rotation: 0 },
    { ...STARTER.parts[1], key: 'gun', type: 2001, x: 22, y: 12, scale: 1, rotation: 0 },
  ],
};

/** Everything below a clip's frame, so any child that moved differently shows. */
function clipDigest(clip: ArtClip): number[] {
  return [clip.age, clip.frame, ...[...clip.children.values()].flatMap((c) => clipDigest(c.clip))];
}

/**
 * One run of the scenario. A "renderer" reads every pose of every tank on every frame, as the
 * drawing code does, and probes hits; a run without one reads nothing. The poses are followed
 * through the clips the world made with each tank, so following them reads nothing either.
 */
function scenario(renderer: boolean) {
  const world = new World([], [], 31);
  const clips = new Map<Tank, ArtClip[]>();
  const construct = world.actorArtwork.construct.bind(world.actorArtwork);
  world.actorArtwork.construct = (tank) => {
    construct(tank);
    clips.set(
      tank,
      tank.design.parts.flatMap((part) =>
        world.poses.art.hasPartTimeline(part.type) ? [world.poses.partClip(tank, part)] : [],
      ),
    );
  };
  world.secondaryHelpSeen = true; // No help dialog stops the run.
  world.editPlayer(fighter);
  world.player.life = 30;
  world.field.enemies = [];
  for (const [i, design] of [ENEMIES[0], ENEMIES[1], ENEMIES[2]].entries())
    world.spawnEnemy(design, { x: 90 + 30 * i, y: -60 + 60 * i });
  const frames: unknown[] = [];
  for (let frame = 0; frame < 240; frame++) {
    world.step({
      ...emptyInput(),
      fire: frame % 50 < 40,
      secondary: frame % 31 < 3,
      aim: { x: 275 + 150, y: 225 + ((frame % 90) - 45) },
    });
    if (renderer) {
      for (const tank of [world.player, ...world.field.enemies])
        for (const part of tank.design.parts) {
          if (world.poses.art.hasPartTimeline(part.type)) world.poses.partClip(tank, part);
          for (let x = -30; x <= 30; x += 15) world.hitTest(tank, tank.x + x, tank.y + x / 2);
        }
      world.protectionRadius(world.player);
      // Widths read the status marks, infection and forcefield poses too.
      for (const tank of [world.player, ...world.field.enemies]) world.displayWidth(tank);
    }
    frames.push({
      rng: world.rng.state,
      mode: world.mode,
      player: [world.player.x, world.player.y, world.player.life, world.player.artAge],
      enemies: world.field.enemies.map((e) => [e.uid, e.x, e.y, e.life, e.artAge]),
      stats: { ...world.stats },
      charge: world.player.guns.map((gun) => gun.mountedPlay?.age ?? -1),
      poses: [...clips].map(([tank, list]) => [
        tank.uid,
        world.poses.phase(tank)?.frame,
        ...list.map(clipDigest),
      ]),
    });
  }
  return { world, frames };
}

test('a renderer that reads every pose every frame changes nothing: same poses, hits and random draws', () => {
  const drawn = scenario(true),
    blind = scenario(false);
  expect(drawn.frames.length).toBe(240);
  drawn.frames.forEach((frame, index) => expect(frame).toEqual(blind.frames[index]));
  // The scenario is not idle: shots hit both ways, the mounted gun played and the poses moved.
  expect(blind.world.stats.shots).toBeGreaterThan(10);
  expect(blind.world.stats.damageDone).toBeGreaterThan(100);
  expect(blind.world.stats.enemyShots).toBeGreaterThan(30);
  expect(blind.world.player.guns.some((gun) => gun.mountedPlay)).toBe(true);
  expect(
    new Set(blind.frames.map((frame) => JSON.stringify((frame as { poses: unknown }).poses))).size,
  ).toBeGreaterThan(100);
});
