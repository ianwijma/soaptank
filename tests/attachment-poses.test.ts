import { expect, test } from 'bun:test';
import type { ArtClip } from '../src/game/core/art/art-clip';
import { tankDisplayWidth } from '../src/game/core/art/tank-shapes';
import type { Tank, TankDesign } from '../src/game/core/types';
import { STARTER } from '../src/game/data/catalog';
import { detachForcefield, refreshForcefield } from '../src/game/simulation/forcefield';
import { applyProjectileStatus } from '../src/game/simulation/status';
import { World, emptyInput } from '../src/game/simulation/world';

// Forcefield, status and infection poses are created at their rule events and stepped once per
// frame by the world's artwork pass. The scripted sequence below was run against the code that
// created and caught them up when they were read; its results are pinned as literals, so the
// stepped poses must equal what reading them used to give.

const part = (key: string, type: number, x: number, y: number) => ({
  ...STARTER.parts[0],
  key,
  type,
  x,
  y,
  scale: 1,
  rotation: 0,
});
const still = (id: string, parts: TankDesign['parts']): TankDesign => ({
  ...STARTER,
  id,
  avatar: false,
  speed: 0,
  life: 10000, // Outlasts the infection, so the poses are read all the way.
  parts,
});
// A holds a forcefield; B takes the status effects.
const shielded = still('shielded', [part('wiggle', 1501, 0, -16), part('field', 5005, 0, 0)]);
const victim = still('victim', [part('wiggle-a', 1501, 0, -16), part('wiggle-b', 1501, 0, 16)]);

function clipDigest(clip: ArtClip): number[] {
  return [clip.age, clip.frame, ...[...clip.children.values()].flatMap((c) => clipDigest(c.clip))];
}
function hash(values: unknown) {
  let h = 2166136261;
  for (const c of JSON.stringify(values)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
const round = (value: number) => Math.round(value * 1000) / 1000;

/** What drawing and hit tests see of the attachments: every pose, size and width. */
function seen(world: World, shield: Tank, victim: Tank) {
  const poses = world.poses;
  const field = shield.forcefieldAttached
    ? [
        round(poses.forcefieldRadius(shield)),
        ...shield.design.parts.flatMap((p) =>
          p.type === 5005 ? [] : [clipDigest(poses.forcefieldPartClip(shield, p))],
        ),
      ]
    : [];
  const marks = victim.statusDecoration
    ? victim.statusDecoration.marks.map((_, i) => clipDigest(poses.statusClip(victim, i)))
    : [];
  const infection = victim.status.infect > 0 ? clipDigest(poses.infectionClip(victim)) : [];
  return {
    hash: hash([field, marks, infection]),
    shield: round(tankDisplayWidth(poses, shield)),
    victim: round(tankDisplayWidth(poses, victim)),
  };
}

const FRAMES = 140;
const SAMPLE = 5;

/** The scripted sequence. `read` says when a renderer reads: every frame, or never. */
function run(read: boolean) {
  const world = new World([], [], 9);
  const a = world.spawnEnemy(shielded, { x: 120, y: -80 }),
    b = world.spawnEnemy(victim, { x: 120, y: 80 });
  const out: ReturnType<typeof seen>[] = [];
  for (let frame = 0; frame < FRAMES; frame++) {
    if (frame === 10) applyProjectileStatus(world, b, 'stun', 50);
    if (frame === 25) applyProjectileStatus(world, b, 'infect');
    if (frame === 30) detachForcefield(a);
    if (frame === 44) refreshForcefield(world, a);
    if (frame === 70) applyProjectileStatus(world, b, 'jam', 40);
    // Frames 90 to 99 are artwork-only, as while a menu is open.
    if (frame >= 90 && frame < 100) world.artworkFrame();
    else world.step(emptyInput());
    if (read || frame % SAMPLE === SAMPLE - 1) out.push(seen(world, a, b));
    else out.push(undefined as never);
  }
  return { world, out };
}

// Every fifth frame, from the frame that ends the fifth. Captured from the code that caught the
// poses up when they were read, with a read on every frame. `hash` covers every clip's age and
// frame (field, marks, infection); the two widths are the shielded tank's and the victim's.
const EXPECTED = [
  { hash: 3783770870, shield: 34.02, victim: 32.088 },
  { hash: 3953610545, shield: 34.043, victim: 32.89 },
  { hash: 2806310701, shield: 32.551, victim: 31.78 },
  { hash: 436434819, shield: 30.564, victim: 29.755 },
  { hash: 2976265770, shield: 27.904, victim: 29.261 },
  { hash: 1457651682, shield: 30.833, victim: 56.441 },
  { hash: 2967023994, shield: 32.957, victim: 73.214 },
  { hash: 1216935279, shield: 34.418, victim: 79.738 },
  { hash: 3271017653, shield: 94.302, victim: 59.725 },
  { hash: 1501395899, shield: 94.302, victim: 48.147 },
  { hash: 3270885046, shield: 94.302, victim: 57.57 },
  { hash: 1005284125, shield: 94.302, victim: 58.139 },
  { hash: 2028423569, shield: 94.302, victim: 71.869 },
  { hash: 621011400, shield: 94.302, victim: 71.627 },
  { hash: 1149031728, shield: 94.302, victim: 70.284 },
  { hash: 1353635329, shield: 94.302, victim: 79.738 },
  { hash: 99149556, shield: 94.302, victim: 56.506 },
  { hash: 3724189032, shield: 94.302, victim: 70.122 },
  { hash: 1322599358, shield: 94.302, victim: 81.436 },
  { hash: 857988089, shield: 94.302, victim: 68.184 },
  { hash: 3852067928, shield: 94.302, victim: 73.074 },
  { hash: 798105691, shield: 94.302, victim: 64.949 },
  { hash: 3724544117, shield: 94.302, victim: 72.882 },
  { hash: 2923117614, shield: 94.302, victim: 75.056 },
  { hash: 3749328290, shield: 94.302, victim: 61.091 },
  { hash: 2650718959, shield: 94.302, victim: 69.952 },
  { hash: 3938540470, shield: 94.302, victim: 78.436 },
  { hash: 91074025, shield: 94.302, victim: 68.205 },
];
const sampled = (list: unknown[]) => list.filter((_, i) => i % SAMPLE === SAMPLE - 1);

test('stepped forcefield, status and infection poses equal what reading them used to give', () => {
  // A renderer that reads on every frame, then one that reads only at the sampled frames.
  expect(sampled(run(true).out)).toEqual(EXPECTED);
  expect(sampled(run(false).out)).toEqual(EXPECTED);
});

test('the poses exist from their rule events and a read moves nothing', () => {
  const world = new World([], [], 9);
  const a = world.spawnEnemy(shielded, { x: 120, y: -80 }),
    b = world.spawnEnemy(victim, { x: 120, y: 80 });
  // The forcefield's clone comes with the tank.
  const radius = world.poses.forcefieldRadius(a);
  const field = a.design.parts.find((p) => p.type !== 5005)!;
  const fieldClip = world.poses.forcefieldPartClip(a, field);
  expect(fieldClip.age).toBe(1);
  applyProjectileStatus(world, b, 'stun', 50);
  applyProjectileStatus(world, b, 'infect');
  const mark = world.poses.statusClip(b, 0),
    infection = world.poses.infectionClip(b);
  expect([mark.age, infection.age]).toEqual([1, 1]);
  // Reading any number of times moves none of them.
  for (let i = 0; i < 30; i++) {
    world.poses.statusClip(b, 0);
    world.poses.infectionClip(b);
    world.poses.forcefieldPartClip(a, field);
    world.poses.forcefieldRadius(a);
    tankDisplayWidth(world.poses, a);
    tankDisplayWidth(world.poses, b);
  }
  expect([mark.age, infection.age, fieldClip.age]).toEqual([1, 1, 1]);
  // Each frame moves each of them once, read or not.
  for (let i = 0; i < 6; i++) world.step(emptyInput());
  world.artworkFrame();
  expect([mark.age, infection.age, fieldClip.age]).toEqual([8, 8, 8]);
  expect(world.poses.statusClip(b, 0)).toBe(mark);
  expect(world.poses.infectionClip(b)).toBe(infection);
  expect(world.poses.forcefieldPartClip(a, field)).toBe(fieldClip);
  expect(world.poses.forcefieldRadius(a)).toBe(radius);
});

test('a new decoration or a new forcefield replaces its clips, and a released tank keeps them frozen', () => {
  const world = new World([], [], 9);
  const a = world.spawnEnemy(shielded, { x: 120, y: -80 }),
    b = world.spawnEnemy(victim, { x: 120, y: 80 });
  const field = a.design.parts.find((p) => p.type !== 5005)!;
  applyProjectileStatus(world, b, 'stun', 50);
  const stun = world.poses.statusClip(b, 0);
  for (let i = 0; i < 4; i++) world.step(emptyInput());
  applyProjectileStatus(world, b, 'jam', 40);
  expect(world.poses.statusClip(b, 0)).not.toBe(stun);
  expect(world.poses.statusClip(b, 0).age).toBe(1);
  const before = world.poses.forcefieldPartClip(a, field);
  detachForcefield(a);
  refreshForcefield(world, a);
  const fresh = world.poses.forcefieldPartClip(a, field);
  expect(fresh).not.toBe(before);
  expect(fresh.age).toBe(1);
  // Release: the poses stay where they were, and later frames do not move them.
  const jam = world.poses.statusClip(b, 0);
  for (let i = 0; i < 3; i++) world.step(emptyInput());
  world.actorArtwork.release(b);
  world.actorArtwork.release(a);
  const ages = [jam.age, fresh.age];
  for (let i = 0; i < 5; i++) world.step(emptyInput());
  expect(world.poses.statusClip(b, 0)).toBe(jam);
  expect(world.poses.forcefieldPartClip(a, field)).toBe(fresh);
  expect([jam.age, fresh.age]).toEqual(ages);
});
