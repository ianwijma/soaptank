import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BUILD_LIMITS,
  BUILT_IN_MIN_HIT,
  HIT_UNIT,
  buildIdentity,
  buildProblem,
  canonicalBuild,
  designPartsFromBuild,
  hitRadius,
  lookIdentity,
  marksOfDesign,
  partRadius,
  type TankBuild,
} from '../src/game/core/tank-build';
import { decodeBuildCode, encodeBuildCode, readPastedTank } from '../src/game/core/tank-code-v2';
import { sha256Hex } from '../src/game/core/sha256';
import { validateDesign } from '../src/game/core/profile-validation';
import type { TankDesign, TankPart } from '../src/game/core/types';
import tankData from '../src/game/data/tanks.json';
import { STARTER, tankRadius } from '../src/game/data/catalog';
import { canPlacePart } from '../src/game/simulation/designer';
import { creatorEditError } from '../src/game/simulation/editor-validation';
import { World } from '../src/game/simulation/world';
import { captureCheckpoint } from '../src/game/simulation/checkpoint';
import { decodeTankCode, encodeTankCode } from '../src/game/services/tank-code';
import { sameViewerTank, viewerTankIdentity } from '../src/game/core/viewer-storage';
import { tankRosterIdentity } from '../src/game/core/tank-identity';

const BOTH = { enemy: true, player: true };
const part = (over: Partial<TankPart> = {}): TankPart => ({
  key: 'a',
  type: 1003,
  twin: '',
  x: 0,
  y: 0,
  rotation: 0,
  scale: 1,
  radius: 0,
  ...over,
});
const build = (parts: TankPart[]) => canonicalBuild(parts, BOTH);
const refusal = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return (error as Error).message;
  }
  return null;
};

test('a part without a hit size, or with exactly 100 %, is the build it always was', () => {
  const plain = build([part({ x: 3.5 })]);
  expect(Object.keys(plain.parts[0])).toEqual(['type', 'x', 'y', 'rotation', 'scale', 'twin']);
  expect(build([part({ x: 3.5, hit: 1 })])).toEqual(plain);
  // A hair over 100 % that rounds to 100 % is no hit size either.
  expect(build([part({ x: 3.5, hit: 1.0000004 })])).toEqual(plain);
  expect(JSON.stringify(build([part({ x: 3.5, hit: 1 })]))).toBe(JSON.stringify(plain));
});

test('a hit size is a whole count of millionths of the art radius, and rounds like the other numbers', () => {
  expect(build([part({ hit: 1.5 })]).parts[0].hit).toBe(1500000);
  expect(build([part({ hit: 1.3178571 })]).parts[0].hit).toBe(1317857);
  expect(build([part({ hit: 5 })]).parts[0].hit).toBe(BUILD_LIMITS.maxHit);
  expect(build([part({ hit: 1.000001 })]).parts[0].hit).toBe(HIT_UNIT + 1);
  // Noise in the last digits changes nothing.
  expect(build([part({ hit: 2.4000000000000004 })])).toEqual(build([part({ hit: 2.4 })]));
});

test('a hit size outside 100 to 500 % is refused, not repaired (as every out-of-range number is)', () => {
  for (const hit of [0.99, 0.9999994, 0, -1, 5.000001, 6, 100])
    expect(refusal(() => build([part({ hit })]))).toContain('hit size outside 100 to 500 %');
  for (const hit of [Number.NaN, Number.POSITIVE_INFINITY])
    expect(refusal(() => build([part({ hit })]))).toContain('not finite');
  // A build that is held directly: 100 % is not a hit size, nor are values past the limits.
  const held = (hit: number): TankBuild => ({
    ...BOTH,
    parts: [{ type: 1003, x: 0, y: 0, rotation: 0, scale: 10000, twin: -1, hit }],
  });
  expect(buildProblem(held(1500000))).toBeNull();
  for (const hit of [HIT_UNIT, HIT_UNIT - 1, 0, -5, BUILD_LIMITS.maxHit + 1])
    expect(buildProblem(held(hit))).toContain('hit size');
  expect(buildProblem(held(1.5))).toContain('whole count');
});

test('the code: parts with hit sizes round-trip, and the one text of a build is kept', () => {
  const parts = [
    part({ key: 'a', type: 1101, x: 2, hit: 1.317857 }),
    part({ key: 'b', type: 1004, x: -9.25, y: 3, hit: 3.3269565 }),
    part({ key: 'c', type: 2001, x: 4 }),
    part({ key: 'd', type: 1105, hit: 5 }),
  ];
  const original = build(parts);
  const code = encodeBuildCode(original);
  expect(code).toMatch(/^ST2\.[A-Za-z0-9_-]+$/);
  const decoded = decodeBuildCode(code);
  expect(decoded).toEqual(original);
  expect(decoded.parts.map((p) => p.hit)).toEqual([1317857, 3326957, undefined, 5000000]);
  expect(Object.keys(decoded.parts[2])).not.toContain('hit');
  expect(JSON.stringify(decoded)).toBe(JSON.stringify(original));
  expect(encodeBuildCode(decoded)).toBe(code);
});

/** The first byte of a code's data: the marks. */
const marksOf = (code: string) => Buffer.from(code.slice(4), 'base64url')[0];

test('codes written before hit sizes are still read, and a tank without hit sizes still gets its old text', () => {
  // Stored before this change (the starter tank, see tests/fixtures/tank-code-v2.json): the
  // marks byte has no hit-size bit, so the text decodes as it did.
  const stored = 'ST2.AgLrBwAAAOlCANEPxwEAAP5IAA';
  expect(marksOf(stored)).toBe(2);
  const decoded = decodeBuildCode(stored);
  expect(decoded.parts.every((p) => p.hit === undefined)).toBe(true);
  expect(encodeBuildCode(decoded)).toBe(stored);
  expect(encodeBuildCode(canonicalBuild(STARTER.parts, marksOfDesign(true)))).toBe(stored);
  // The hit-size bit is set only when a part has one.
  const withHit = encodeBuildCode(build([part({ hit: 2 })]));
  expect(marksOf(withHit) & 4).toBe(4);
  expect(marksOf(encodeBuildCode(build([part()]))) & 4).toBe(0);
});

test('a code with hit sizes is read strictly: one text per build', () => {
  const bytes = (...values: number[]) => `ST2.${Buffer.from(values).toString('base64url')}`;
  const message = (code: string) => refusal(() => decodeBuildCode(code));
  // Marks 7: both roles and hit sizes. One part: type 1003, x y rotation 0, scale 1, no twin.
  const head = [0xeb, 0x07, 0, 0, 0, 1, 0];
  expect(message(bytes(7, 1, ...head, 0))).toContain('standard form'); // flag set, no hit size
  expect(message(bytes(7, 1, ...head))).toContain('cut short');
  // 1,000,000 is exactly 100 %: no hit size. 5,000,001 is past 500 %; 5,000,000 is the limit.
  expect(message(bytes(7, 1, ...head, 0xc0, 0x84, 0x3d))).toContain('hit size');
  expect(message(bytes(7, 1, ...head, 0xc1, 0x96, 0xb1, 0x02))).toContain('hit size');
  expect(message(bytes(7, 1, ...head, 0xc0, 0x96, 0xb1, 0x02))).toBeNull();
  expect(message(bytes(3, 1, ...head, 0))).toContain('more after the last part');
  // Bit 3 and above stay unknown.
  expect(message(bytes(11, 1, ...head, 0))).toContain('marks');
});

test('a build identity tells two builds that differ only in a hit size apart', () => {
  const plain = build([part({ type: 1101 }), part({ key: 'b', type: 2001 })]);
  const big = build([part({ type: 1101, hit: 2 }), part({ key: 'b', type: 2001 })]);
  const bigger = build([part({ type: 1101, hit: 2.5 }), part({ key: 'b', type: 2001 })]);
  const other = build([part({ type: 1101 }), part({ key: 'b', type: 2001, hit: 2 })]);
  const ids = [plain, big, bigger, other].map(buildIdentity);
  expect(new Set(ids).size).toBe(4);
  // A tank without hit sizes keeps the identity it had before they existed.
  const text = plain.parts
    .map((p) => `${p.type} ${p.x} ${p.y} ${p.rotation} ${p.scale} ${p.twin}`)
    .join(';');
  expect(buildIdentity(plain)).toBe(sha256Hex(`build1|11|${text}`).slice(0, 32));
  // What a tank looks like does not include the hit circle.
  expect(lookIdentity(designPartsFromBuild(plain))).toBe(lookIdentity(designPartsFromBuild(big)));
});

test('the hit circle is the art radius times the hit size, to a thousandth, read by every consumer', () => {
  const art = partRadius(1101);
  expect(hitRadius(1101)).toBe(art);
  expect(hitRadius(1101, 1)).toBe(art);
  expect(hitRadius(1101, 2)).toBe(art * 2);
  expect(hitRadius(1101, 1.317857)).toBe(9.225);
  const [plain, big] = designPartsFromBuild(
    build([part({ type: 1101 }), part({ key: 'b', type: 1101, hit: 1.317857 })]),
  );
  expect(plain.radius).toBe(art);
  expect('hit' in plain).toBe(false);
  expect(big.radius).toBe(9.225);
  expect(big.hit).toBe(1.317857);
  // The largest hit circle of any part: five times its art, within the stored-tank limit.
  expect(hitRadius(4013, 5)).toBeCloseTo(204.125, 3);
});

test('every hand-set radius of a built-in tank above its art comes out of a hit size unchanged', () => {
  let count = 0;
  const seen = new Set<string>();
  for (const tank of Object.values(tankData).flat())
    for (const p of tank.parts) {
      const art = partRadius(p.type);
      if (!(p.radius > art) || p.radius > art * 5) continue;
      const key = `${p.type}:${p.radius}`;
      if (seen.has(key)) continue;
      seen.add(key);
      // The ratio a tool writes for it: the radius over the art, to the unit.
      const hit = Math.round((p.radius / art) * HIT_UNIT) / HIT_UNIT;
      expect(hitRadius(p.type, hit)).toBe(p.radius);
      const decoded = designPartsFromBuild(
        decodeBuildCode(encodeBuildCode(build([part({ type: p.type, hit })]))),
      )[0];
      expect(decoded.radius).toBe(p.radius);
      count++;
    }
  expect(count).toBeGreaterThan(10);
});

const withHit = (design: TankDesign, key: string, hit: number): TankDesign => ({
  ...design,
  parts: design.parts.map((p) =>
    p.key === key ? { ...p, hit, radius: hitRadius(p.type, hit) } : p,
  ),
});

test('two tanks that differ only in a hit size are two tanks to the library and the roster', () => {
  const key = STARTER.parts[0].key;
  // 1.000001 rounds to the same circle (a thousandth), but it is another build.
  const near = withHit(STARTER, key, 1.000001);
  expect(near.parts[0].radius).toBe(STARTER.parts[0].radius);
  expect(sameViewerTank(near, STARTER)).toBe(false);
  expect(tankRosterIdentity({ ...near, sourceCode: undefined })).not.toBe(
    tankRosterIdentity({ ...STARTER, sourceCode: undefined }),
  );
  // Without a hit size the identity is what it was: no extra entry.
  expect(viewerTankIdentity(STARTER)).not.toContain('hit');
  expect(JSON.parse(viewerTankIdentity(STARTER))[2][0]).toHaveLength(8);
});

test('the simulation reads the hit circle: tank size, body extent and the editor limits', () => {
  const body = STARTER.parts.find((p) => p.type < 2000)!;
  const big = withHit(STARTER, body.key, 4);
  const bigBody = big.parts.find((p) => p.key === body.key)!;
  expect(bigBody.radius).toBe(body.radius * 4);
  // The tank's own radius (collision, field edge, shields).
  expect(tankRadius(big)).toBeGreaterThan(tankRadius(STARTER) + body.radius * 2);
  // The body's extent in the editor's class rings: a body of 22.5 fits the smallest ring (35),
  // the same body with a hit size of 300 % (67.5) does not.
  const edge = { ...body, x: 0, y: 0, scale: 1 };
  const grown = { ...edge, radius: hitRadius(edge.type, 3) };
  expect(creatorEditError([edge], 1, 1, 100)).toBe(0);
  expect(creatorEditError([{ ...grown }], 1, 1, 100)).toBe(1);
  expect(canPlacePart(edge, 1, 1)).toBe(true);
  expect(canPlacePart(grown, 1, 1)).toBe(false);
});

test('a tank code with hit sizes becomes a design whose parts keep both and encodes back to the same code', async () => {
  const parts = [part({ type: 1101, hit: 1.317857 }), part({ key: 'b', type: 2001, x: 5 })];
  const code = encodeBuildCode(build(parts));
  const design = await decodeTankCode(code);
  expect(design.parts[0].radius).toBe(9.225);
  expect(design.parts[0].hit).toBe(1.317857);
  expect(design.parts[1].hit).toBeUndefined();
  expect(await encodeTankCode(design)).toBe(code);
});

test('stored tanks and runs carry a hit size: validation and the checkpoint keep it, and refuse bad values', () => {
  const body = STARTER.parts.find((p) => p.type < 2000)!;
  const big = withHit(STARTER, body.key, 4);
  expect(validateDesign(big)).toBe(true);
  const refused = (hit: unknown) =>
    validateDesign({
      ...STARTER,
      parts: STARTER.parts.map((p) => (p.key === body.key ? { ...p, hit } : p)),
    });
  for (const hit of [0.5, 5.1, Number.NaN, '2', null]) expect(refused(hit)).toBe(false);
  expect(refused(undefined)).toBe(true);
  // A hit circle may pass the old 200 limit, up to five times that.
  expect(
    validateDesign({
      ...STARTER,
      parts: STARTER.parts.map((p) => (p.key === body.key ? { ...p, hit: 5, radius: 300 } : p)),
    }),
  ).toBe(true);
  expect(
    validateDesign({
      ...STARTER,
      parts: STARTER.parts.map((p) => (p.key === body.key ? { ...p, hit: 1.1, radius: 300 } : p)),
    }),
  ).toBe(false);

  const avatar = { ...STARTER, id: 'saved-avatar', avatar: true };
  const world = new World([], [], 17, undefined, undefined, [withHit(avatar, body.key, 4)]);
  const result = captureCheckpoint(world);
  if (!result.safe) throw new Error(`Not safe to capture: ${result.reason}`);
  const saved = result.checkpoint.avatarLibrary[0].parts;
  expect(saved.find((p) => p.key === body.key)?.hit).toBe(4);
  expect(saved.find((p) => p.key !== body.key)).not.toHaveProperty('hit');
});

// Decision 84: the built-in tanks' own data may hold a hit circle smaller than the art (the Boss's
// lowest is 62.2 %); everything a player brings in stays at 100 to 500 %.
const SMALL = 0.622;
const smallParts = [part({ type: 1105, hit: SMALL }), part({ key: 'b', type: 2001, x: 5 })];

test('the built-in floor lets a build hold a hit size down to 50 %, and nothing else does', () => {
  const trusted = canonicalBuild(smallParts, BOTH, BUILT_IN_MIN_HIT);
  expect(trusted.parts[0].hit).toBe(622000);
  const code = encodeBuildCode(trusted, BUILT_IN_MIN_HIT);
  expect(decodeBuildCode(code, BUILT_IN_MIN_HIT)).toEqual(trusted);
  // The hit circle is the art's times the ratio, like any other hit size.
  const [small] = designPartsFromBuild(trusted, BUILT_IN_MIN_HIT);
  expect(small.radius).toBe(hitRadius(1105, SMALL, BUILT_IN_MIN_HIT));
  expect(small.radius).toBeCloseTo(partRadius(1105) * SMALL, 3);
  expect(small.hit).toBe(SMALL);
  // The floor is 50 %, 100 % is still no hit size, the top is still 500 %.
  expect(canonicalBuild([part({ hit: 0.5 })], BOTH, BUILT_IN_MIN_HIT).parts[0].hit).toBe(500000);
  expect(refusal(() => canonicalBuild([part({ hit: 0.4999 })], BOTH, BUILT_IN_MIN_HIT))).toContain(
    'hit size outside 50 to 500 %',
  );
  expect(refusal(() => canonicalBuild([part({ hit: 5.1 })], BOTH, BUILT_IN_MIN_HIT))).toContain(
    'hit size',
  );
  const held = (hit: number): TankBuild => ({
    ...BOTH,
    parts: [{ type: 1003, x: 0, y: 0, rotation: 0, scale: 10000, twin: -1, hit }],
  });
  expect(buildProblem(held(HIT_UNIT), BUILT_IN_MIN_HIT)).toContain('hit size');
  expect(buildProblem(held(BUILT_IN_MIN_HIT - 1), BUILT_IN_MIN_HIT)).toContain('hit size');
  expect(buildProblem(held(622000), BUILT_IN_MIN_HIT)).toBeNull();
});

test('a code with a hit size below the art is refused at every door a player has', async () => {
  const code = encodeBuildCode(
    canonicalBuild(smallParts, BOTH, BUILT_IN_MIN_HIT),
    BUILT_IN_MIN_HIT,
  );
  // Building it from parts, and reading its code, with the default floor.
  expect(refusal(() => canonicalBuild(smallParts, BOTH))).toContain(
    'hit size outside 100 to 500 %',
  );
  expect(
    refusal(() => encodeBuildCode(canonicalBuild(smallParts, BOTH, BUILT_IN_MIN_HIT))),
  ).toContain('hit size');
  expect(refusal(() => decodeBuildCode(code))).toContain('hit size');
  // The code window's readers, and a code pasted with blanks around it.
  expect(refusal(() => readPastedTank(code))).toContain('hit size');
  expect(refusal(() => readPastedTank(`  ${code}\n`))).toContain('hit size');
  let decoded: unknown = null;
  try {
    decoded = await decodeTankCode(code);
  } catch (error) {
    decoded = (error as Error).message;
  }
  expect(decoded).toContain('hit size');
  // A stored or imported tank (a profile or library file) with the same part is not valid either.
  const body = STARTER.parts.find((p) => p.type < 2000)!;
  const stored = {
    ...STARTER,
    parts: STARTER.parts.map((p) =>
      p.key === body.key ? { ...p, hit: SMALL, radius: body.radius * SMALL } : p,
    ),
  };
  expect(validateDesign(stored)).toBe(false);
});

test('only the built-in tank data passes the built-in floor', () => {
  // The floor is a default away from the door: reading a code or a design never names it, so a
  // new call that names it shows up here and needs a reason.
  const allowed = new Set(['game/core/tank-build.ts']);
  const root = join(import.meta.dir, '..', 'src');
  const users = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.(ts|tsx)$/.test(file))
    .filter((file) => readFileSync(join(root, file), 'utf8').includes('BUILT_IN_MIN_HIT'))
    .sort();
  expect(users.filter((file) => !allowed.has(file))).toEqual([]);
});
