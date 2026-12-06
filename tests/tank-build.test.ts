import { expect, test } from 'bun:test';
import {
  BUILD_LIMITS,
  buildProblem,
  canonicalBuild,
  designPartsFromBuild,
  marksOfDesign,
  partRadius,
  type TankBuild,
} from '../src/game/core/tank-build';
import type { TankPart } from '../src/game/core/types';
import { AVATARS, BOSSES, ENEMIES, PARTS, STARTER } from '../src/game/data/catalog';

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
/** A ring of `size` parts, each one's twin the next member. */
const ring = (size: number): TankPart[] =>
  Array.from({ length: size }, (_, i) =>
    part({ key: `k${i}`, twin: `k${(i + 1) % size}`, x: i, y: -i }),
  );

test('the same placement gives the same canonical data, whatever the keys, noise or extra fields', () => {
  const one = build([part({ key: 'x', x: 12.35, y: -4.2, rotation: 35, scale: 0.86 })]),
    two = build([
      part({
        key: 'other',
        x: 12.350000000000001,
        y: -4.199999999999999,
        rotation: 35,
        scale: 0.8600000000000001,
        radius: 99,
      }),
    ]);
  expect(two).toEqual(one);
  expect(JSON.stringify(two)).toBe(JSON.stringify(one));
  expect(one.parts[0]).toEqual({
    type: 1003,
    x: 1235,
    y: -420,
    rotation: 3500,
    scale: 8600,
    twin: -1,
  });
});

test('a stored example: the starter tank in its canonical form', () => {
  expect(canonicalBuild(STARTER.parts, marksOfDesign(STARTER.avatar))).toEqual({
    enemy: false,
    player: true,
    parts: [
      { type: 1003, x: 0, y: 0, rotation: 0, scale: 8553, twin: -1 },
      { type: 2001, x: -100, y: 0, rotation: 0, scale: 9342, twin: -1 },
    ],
  });
});

test('numbers are whole counts of one unit and a mirror image rounds the same way', () => {
  const [left, right] = build([
    part({ x: 0.005, y: 0.004 }),
    part({ key: 'b', x: -0.005, y: -0.004 }),
  ]).parts;
  expect([left.x, left.y]).toEqual([1, 0]);
  expect([right.x, right.y]).toEqual([-1, 0]);
  expect(Object.is(right.y, -0)).toBe(false);
  // 0.285 is not exact in binary (0.285 * 100 is 28.499999999999996); the decimal meant wins.
  expect(build([part({ x: 0.285, y: -0.285 })]).parts[0]).toMatchObject({ x: 29, y: -29 });
  expect(build([part({ scale: 0.00285 })]).parts[0].scale).toBe(29);
  expect(build([part({ rotation: 0.285 })]).parts[0].rotation).toBe(29);
});

test('a single zero: negative zero and tiny negatives become 0', () => {
  const p = build([part({ x: -0, y: -0.001, rotation: -0.001 })]).parts[0];
  for (const value of [p.x, p.y, p.rotation]) expect(Object.is(value, 0)).toBe(true);
  expect(buildProblem({ ...build([part()]), parts: [{ ...p, x: -0 }] })).toContain('negative zero');
});

test('rotation is folded into -180 (excluded) to 180 (included)', () => {
  const fold = (rotation: number) => build([part({ rotation })]).parts[0].rotation;
  expect([0, 180, -180, 181, -181, 360, 540, -540, 720.5, -359.99].map(fold)).toEqual([
    0, 18000, 18000, -17900, 17900, 0, 18000, 18000, 50, 1,
  ]);
  expect(fold(179.996)).toBe(18000);
  expect(fold(180.004)).toBe(18000);
  expect(fold(-179.996)).toBe(18000);
  expect(fold(1e15 + 0.5)).toBe(fold((1e15 + 0.5) % 360));
  // Equivalent angles are one build, also at a rounding half.
  expect(fold(-0.125)).toBe(fold(359.875));
  expect(fold(-0.125)).toBe(-12);
  for (const degrees of [-90.005, 10.125, 179.995, -179.995, 0.005])
    expect(fold(degrees)).toBe(fold(degrees + 360));
});

test('scale is above 0 and at most 3, in ten-thousandths', () => {
  const scale = (value: number) => build([part({ scale: value })]).parts[0].scale;
  expect(scale(3)).toBe(BUILD_LIMITS.maxScale);
  expect(scale(0.0001)).toBe(1);
  expect(scale(0.25)).toBe(2500);
  expect(scale(0.8552631578947368)).toBe(8553);
  // Rounding never lets a raw value past the library's limit (3.00004 would round to 3).
  for (const bad of [0, -1, 0.00004, 3.00004, 3.0001, 4, Infinity, NaN])
    expect(() => build([part({ scale: bad })])).toThrow();
});

test('positions beyond 2000 and values that are not numbers are refused', () => {
  expect(build([part({ x: 2000, y: -2000 })]).parts[0].x).toBe(200000);
  for (const bad of [2000.004, 2000.01, -2000.004, -2001, Infinity, NaN])
    for (const field of ['x', 'y', 'rotation'] as const)
      if (field === 'rotation' && Number.isFinite(bad)) continue;
      else expect(() => build([part({ [field]: bad })])).toThrow();
});

test('parts: one to 400, only known types, no repeated keys', () => {
  expect(() => build([])).toThrow('at least one part');
  const many = (n: number) => Array.from({ length: n }, (_, i) => part({ key: `p${i}` }));
  expect(build(many(BUILD_LIMITS.maxParts)).parts).toHaveLength(400);
  expect(() => build(many(BUILD_LIMITS.maxParts + 1))).toThrow('at most 400');
  expect(() => build([part({ type: 9999 })])).toThrow('Unknown part type');
  expect(() => build([part(), part()])).toThrow('same key');
});

test('part order is kept: it is the render height', () => {
  const types = [2001, 1003, 3004, 1002];
  const parts = types.map((type, i) => part({ key: `k${i}`, type }));
  expect(build(parts).parts.map((p) => p.type)).toEqual(types);
  expect(build([...parts].reverse()).parts.map((p) => p.type)).toEqual([...types].reverse());
});

test('two marks, all four combinations, travel with the build and change nothing else', () => {
  const parts = [part()];
  const base = canonicalBuild(parts, { enemy: false, player: false });
  for (const enemy of [false, true])
    for (const player of [false, true]) {
      const marked = canonicalBuild(parts, { enemy, player });
      expect([marked.enemy, marked.player]).toEqual([enemy, player]);
      expect(marked.parts).toEqual(base.parts);
    }
  expect(marksOfDesign(true)).toEqual({ enemy: false, player: true });
  expect(marksOfDesign(false)).toEqual({ enemy: true, player: false });
  expect(buildProblem({ ...base, player: 1 as unknown as boolean })).toContain('two marks');
});

test('mirror groups are cycles: each part names the next member', () => {
  // A pair is today's data: each names the other.
  expect(build(ring(2)).parts.map((p) => p.twin)).toEqual([1, 0]);
  expect(build(ring(3)).parts.map((p) => p.twin)).toEqual([1, 2, 0]);
  expect(build(ring(4)).parts.map((p) => p.twin)).toEqual([1, 2, 3, 0]);
  // Several groups and a loose part, members apart in the order.
  const mixed = [
    part({ key: 'a', twin: 'c' }),
    part({ key: 'loose' }),
    part({ key: 'c', twin: 'a' }),
    part({ key: 'd', twin: 'e' }),
    part({ key: 'e', twin: 'f' }),
    part({ key: 'f', twin: 'd' }),
  ];
  expect(build(mixed).parts.map((p) => p.twin)).toEqual([2, -1, 0, 4, 5, 3]);
});

test('mirror groups that are no loop of two to four are refused', () => {
  expect(() => build(ring(5))).toThrow('loop');
  expect(() => build([part({ key: 'a', twin: 'a' })])).toThrow('own twin');
  expect(() => build([part({ key: 'a', twin: 'zzz' })])).toThrow('not there');
  // One-sided: a names b, b names nobody.
  expect(() => build([part({ key: 'a', twin: 'b' }), part({ key: 'b' })])).toThrow('loop');
  // Two parts name the same twin.
  expect(() =>
    build([
      part({ key: 'a', twin: 'c' }),
      part({ key: 'b', twin: 'c' }),
      part({ key: 'c', twin: 'a' }),
    ]),
  ).toThrow('same twin');
});

test('a build that is not canonical is told why', () => {
  const ok: TankBuild = build([part()]);
  const bad = (over: Partial<TankBuild['parts'][0]>) =>
    buildProblem({ ...ok, parts: [{ ...ok.parts[0], ...over }] });
  expect(bad({})).toBeNull();
  expect(bad({ x: 1.5 })).toContain('whole');
  expect(bad({ x: BUILD_LIMITS.maxPosition + 1 })).toContain('too far');
  expect(bad({ rotation: -18000 })).toContain('rotation');
  expect(bad({ rotation: 18001 })).toContain('rotation');
  expect(bad({ scale: 0 })).toContain('scale');
  expect(bad({ twin: 5 })).toContain('not there');
  expect(bad({ twin: -0 })).toContain('negative zero');
  expect(bad({ scale: -0 })).toContain('negative zero');
  expect(bad({ type: 1 })).toContain('Unknown part type');
});

test('every part type has a radius, and the library accepts it', () => {
  for (const { id } of PARTS) {
    expect(partRadius(id)).toBeGreaterThan(0);
    expect(partRadius(id)).toBeLessThanOrEqual(200);
  }
  expect(partRadius(1003)).toBe(22.5);
  expect(() => partRadius(1)).toThrow('Unknown part type');
});

test('designs come back from a build with stable keys, looked-up radius and the same build again', () => {
  const original = build(
    ring(4).map((p, i) => ({ ...p, type: [1003, 2001, 3004, 4001][i], rotation: i * 90 })),
  );
  const back = designPartsFromBuild(original);
  expect(back.map((p) => p.key)).toEqual(['part-0', 'part-1', 'part-2', 'part-3']);
  expect(back.map((p) => p.twin)).toEqual(['part-1', 'part-2', 'part-3', 'part-0']);
  expect(back.map((p) => p.radius)).toEqual([22.5, 11.825, 17.475, 11.825]);
  expect(canonicalBuild(back, BOTH)).toEqual(original);
  expect(designPartsFromBuild(original)).toEqual(back);
});

test("every built-in tank has a canonical build that stays within today's precision", () => {
  const tanks = [...AVATARS, ...ENEMIES, ...BOSSES];
  expect(tanks.length).toBeGreaterThan(70);
  for (const tank of tanks) {
    const built = canonicalBuild(tank.parts, marksOfDesign(tank.avatar)),
      back = designPartsFromBuild(built);
    expect(back).toHaveLength(tank.parts.length);
    tank.parts.forEach((original, i) => {
      const copy = back[i];
      expect(copy.type).toBe(original.type);
      expect(Math.abs(copy.x - original.x)).toBeLessThanOrEqual(0.005 + 1e-9);
      expect(Math.abs(copy.y - original.y)).toBeLessThanOrEqual(0.005 + 1e-9);
      expect(Math.abs(copy.scale - original.scale)).toBeLessThanOrEqual(0.00005 + 1e-12);
      const turn = ((((copy.rotation - original.rotation) % 360) + 540) % 360) - 180;
      expect(Math.abs(turn)).toBeLessThanOrEqual(0.005 + 1e-9);
      // The twin points at the same part as before.
      expect(copy.twin === '' ? -1 : Number(copy.twin.slice(5))).toBe(
        original.twin === '' ? -1 : tank.parts.findIndex((p) => p.key === original.twin),
      );
    });
    expect(canonicalBuild(back, marksOfDesign(tank.avatar))).toEqual(built);
  }
});
