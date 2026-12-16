import { expect, test } from 'bun:test';
import type { ArtClipView } from '../src/game/core/art/art-clip';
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

function clipDigest(clip: ArtClipView): number[] {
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
  // An enemy's life and speed come from its build, so the scenario sets its own: tanks held in
  // place with 10000 life, which the stored numbers of `still` used to give.
  for (const tank of [a, b]) {
    tank.maxLife = tank.life = 10000;
    tank.movement.stationary = true;
    // The script drives the shield and the forcefield by hand; the tank's own parts (decision 180
    // lets an enemy run them) would take them over.
    tank.guns = [];
  }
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
  { hash: 3416812850, shield: 32.551, victim: 31.78 },
  { hash: 1721896659, shield: 30.564, victim: 29.755 },
  { hash: 253134668, shield: 27.904, victim: 29.261 },
  { hash: 344157612, shield: 30.833, victim: 69.772 },
  { hash: 3946531330, shield: 32.957, victim: 85.798 },
  { hash: 232919414, shield: 34.418, victim: 50.83 },
  { hash: 2548011613, shield: 94.302, victim: 72.956 },
  { hash: 469468760, shield: 94.302, victim: 74.739 },
  { hash: 4127145248, shield: 94.302, victim: 68.143 },
  { hash: 1767910678, shield: 94.302, victim: 74.565 },
  { hash: 2028423569, shield: 94.302, victim: 64.612 },
  { hash: 621011400, shield: 94.302, victim: 72.956 },
  { hash: 1116183667, shield: 94.302, victim: 63.036 },
  { hash: 3344329513, shield: 94.302, victim: 57.67 },
  { hash: 2561664575, shield: 94.302, victim: 76.159 },
  { hash: 1651630796, shield: 94.302, victim: 76.197 },
  { hash: 2988668977, shield: 94.302, victim: 76.159 },
  { hash: 1616632701, shield: 94.302, victim: 63.919 },
  { hash: 956424989, shield: 94.302, victim: 72.936 },
  { hash: 3956469471, shield: 94.302, victim: 63.933 },
  { hash: 55395993, shield: 94.302, victim: 51.74 },
  { hash: 108612168, shield: 94.302, victim: 73.032 },
  { hash: 3749328290, shield: 94.302, victim: 71.27 },
  { hash: 2650718959, shield: 94.302, victim: 58.166 },
  { hash: 3938540470, shield: 94.302, victim: 76.245 },
  { hash: 91074025, shield: 94.302, victim: 79.319 },
];
// Re-pinned for step K2: the two enemies are now held still by the stationary flag, which draws
// no random numbers, where the old speed-0 enemies still drew a wander roll every frame. The
// victim's marks and infection are seeded from the world's random state, so from the stun on
// (sample 3) their poses differ; the forcefield's, and every width up to frame 30, are the old
// literals. Re-pinned again for decision 180: the shielded tank's forcefield is now a gun on an
// enemy, and making it takes a target roll from the same random state, so the marks differ once
// more. What the test proves is unchanged: stepped poses equal the poses read each frame.
const sampled = (list: unknown[]) => list.filter((_, i) => i % SAMPLE === SAMPLE - 1);

test('stepped forcefield, status and infection poses equal what reading them used to give', () => {
  // A renderer that reads on every frame, then one that reads only at the sampled frames.
  expect(sampled(run(true).out)).toEqual(EXPECTED);
  expect(sampled(run(false).out)).toEqual(EXPECTED);
});

// A shielded avatar displays its forcefield from the start, so the field's mask is in contact
// from the first frame. The scenario below was run against the code that caught the poses up
// when they were read (origin/develop at 8c60bee) and its results are pinned as literals.
const shieldedAvatar: TankDesign = {
  ...STARTER,
  id: 'shielded-avatar',
  parts: [part('wiggle', 1501, 0, -16), part('field', 5005, 0, 0)],
};
// A grid of field points around the avatar, 3 pixels apart.
const GRID: [number, number][] = [];
for (let dx = -90; dx <= 90; dx += 3) for (let dy = -90; dy <= 90; dy += 3) GRID.push([dx, dy]);
/** Four points whose hit result depends on the forcefield pose's frame: one digit per frame,
 * 1 for a hit. The field is detached before frame 30 and set up again before frame 44. */
const PHASE_POINTS: { at: [number, number]; hits: string }[] = [
  {
    at: [6, -24],
    hits: '11111111100000000000000000000011011000111000000000000000000000000111001111111110',
  },
  {
    at: [-18, -21],
    hits: '11111111111111000000000000000011111111111111111110011111100000111111111111100000',
  },
  {
    at: [-15, -27],
    hits: '00000000000001111110000001111111111110000000000000000001111111111110011111111111',
  },
  {
    at: [-18, -24],
    hits: '00000000011100000000000000000000000001111000000000000000000001111111110000000000',
  },
];
// Hash of the whole grid's hit results after each of the first 80 frames.
const GRID_HASHES = [
  2299406335, 2299406335, 4172126849, 2911101277, 2911101277, 3687740127, 3687740127, 2415259169,
  2415259169, 670885856, 2717008978, 2473697685, 1603000846, 3110198023, 1697027909, 1266261889,
  1583368324, 4137396178, 1386751492, 3776030023, 3888129773, 3888129773, 3924429842, 1444293049,
  2951916709, 1810297219, 3967093551, 374983245, 4124955737, 3659817781, 4270365766, 4270365766,
  65145186, 1824115333, 1824115333, 1421247575, 851757369, 2926495477, 3559388242, 3559388242,
  2061066435, 491780990, 3326789461, 1714220597, 1714220597, 1814396355, 606789483, 970654848,
  3910094747, 102648043, 3387785013, 2484044830, 433139962, 3976815633, 2117165669, 1994340915,
  3307643830, 910919775, 744509481, 254267699, 1438876752, 2611478807, 4193671803, 3235303110,
  3235303110, 1497827785, 1497827785, 2209411302, 3982967977, 1279502419, 307687947, 2341596664,
  2341596664, 2332018080, 3753976837, 1546073136, 3238092439, 4026087555, 2429911807, 357973084,
];
const START_HITS = 93; // Grid points that hit the avatar before its first frame.
const START_WIDTH = 94.302;

function avatarRun(read: boolean) {
  const world = new World([], [], 9);
  world.secondaryHelpSeen = true;
  world.editPlayer(shieldedAvatar);
  const player = world.player;
  const grid = () =>
    GRID.map(([dx, dy]) => (world.hitTest(player, player.x + dx, player.y + dy) ? '1' : '0')).join(
      '',
    );
  const start = {
    displayed: player.forcefieldAttached,
    hits: [...grid()].filter((c) => c === '1').length,
    width: round(tankDisplayWidth(world.poses, player)),
  };
  const hashes: (number | undefined)[] = [];
  const points: string[] = PHASE_POINTS.map(() => '');
  for (let frame = 0; frame < 80; frame++) {
    if (frame === 30) detachForcefield(player);
    if (frame === 44) refreshForcefield(world, player);
    world.step(emptyInput());
    if (read || frame % 5 === 4) {
      const cells = grid();
      let h = 2166136261;
      for (const c of cells) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
      hashes.push(h >>> 0);
      PHASE_POINTS.forEach(({ at }, i) => {
        const index = GRID.findIndex(([dx, dy]) => dx === at[0] && dy === at[1]);
        points[i] += cells[index];
      });
    } else {
      hashes.push(undefined);
      points.forEach((_, i) => (points[i] += '-'));
    }
  }
  return { start, hashes, points };
}

test('a shielded avatar keeps the hits and widths the read-time poses gave, through detach and refresh', () => {
  const sampledAt = <T>(list: T[]) => list.map((v, i) => (i % 5 === 4 ? v : undefined));
  for (const read of [true, false]) {
    const { start, hashes, points } = avatarRun(read);
    // Before the first frame the forcefield is displayed and its mask is in contact.
    expect(start).toEqual({ displayed: true, hits: START_HITS, width: START_WIDTH });
    expect(hashes).toEqual(read ? GRID_HASHES : sampledAt(GRID_HASHES));
    PHASE_POINTS.forEach(({ hits }, i) => {
      const expected = read ? hits : [...hits].map((c, f) => (f % 5 === 4 ? c : '-')).join('');
      expect(points[i]).toBe(expected);
    });
  }
  // The points are phase-sensitive: each flips while the field stays attached (frames 0-29).
  for (const { hits } of PHASE_POINTS) expect(new Set(hits.slice(0, 30)).size).toBe(2);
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
