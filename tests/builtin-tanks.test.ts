import { expect, test } from 'bun:test';
import tankData from '../src/game/data/tanks.json';
import {
  BUILT_IN_MIN_HIT,
  designPartsFromBuild,
  hitRadius,
  marksOfDesign,
  partRadius,
} from '../src/game/core/tank-build';
import { decodeBuildCode, encodeBuildCode } from '../src/game/core/tank-code-v2';
import { readPastedTank } from '../src/game/core/workshop-reference';
import type { TankDesign } from '../src/game/core/types';
import { AVATARS, BOSSES, ENEMIES, STARTER } from '../src/game/data/catalog';
import { decodeTankCode } from '../src/game/services/tank-code';
import { convertBuiltInTank } from '../tools/builtin-tanks/convert';

const entries = [tankData.avatar_defaults, tankData.enemy_tanks, tankData.bosses].flat();
const designs = [AVATARS, ENEMIES, BOSSES].flat();

test('the 82 built-in tanks are stored as a header and a new full code, no parts', () => {
  expect(entries).toHaveLength(82);
  for (const entry of entries) {
    expect(Object.keys(entry).sort()).toEqual(
      [
        'author',
        'avatar',
        'classId',
        'code',
        'difficulty',
        'id',
        'life',
        'name',
        'reward',
        'speed',
      ].sort(),
    );
    expect(entry.code.startsWith('ST2.')).toBe(true);
  }
  expect(new Set(entries.map((entry) => entry.id)).size).toBe(82);
  expect(new Set(entries.map((entry) => entry.code)).size).toBe(82);
});

test('each built-in code is a valid build in its one standard form, marked for its role', () => {
  for (const design of designs) {
    const build = decodeBuildCode(design.sourceCode!, BUILT_IN_MIN_HIT);
    expect(encodeBuildCode(build, BUILT_IN_MIN_HIT) === design.sourceCode).toBe(true);
    expect(build).toMatchObject(marksOfDesign(design.avatar));
    expect(build.parts).toHaveLength(design.parts.length);
  }
});

test('a built-in design is its code read as parts: stable keys, hit circles, mirrored twins', () => {
  for (const design of designs) {
    const build = decodeBuildCode(design.sourceCode!, BUILT_IN_MIN_HIT);
    expect(design.parts).toEqual(designPartsFromBuild(build, BUILT_IN_MIN_HIT));
    const keys = new Set(design.parts.map((part) => part.key));
    expect(keys.size).toBe(design.parts.length);
    for (const part of design.parts) {
      expect(part.radius).toBe(hitRadius(part.type, part.hit, BUILT_IN_MIN_HIT));
      if (part.twin !== '') expect(keys.has(part.twin)).toBe(true);
    }
  }
});

test('hand-set hit circles: 137 above the art, 22 below it (all in the Boss), none outside 50 to 500 %', () => {
  const sized = designs.flatMap((design) =>
    design.parts.filter((part) => part.hit !== undefined).map((part) => ({ design, part })),
  );
  const below = sized.filter(({ part }) => part.hit! < 1);
  expect(sized.length - below.length).toBe(137);
  expect(below).toHaveLength(22);
  expect(new Set(below.map(({ design }) => design.id))).toEqual(new Set([BOSSES[0].id]));
  expect(Math.min(...sized.map(({ part }) => part.hit!))).toBeCloseTo(0.622, 3);
  expect(Math.max(...sized.map(({ part }) => part.hit!))).toBeLessThan(5);
  // A part without a hit size has its art's own circle.
  for (const design of designs)
    for (const part of design.parts)
      if (part.hit === undefined) expect(part.radius).toBe(partRadius(part.type));
});

test('the bosses keep their hand-set stats beside their code', () => {
  expect(BOSSES).toHaveLength(2);
  expect(BOSSES[0]).toMatchObject({
    id: 'B10000001',
    classId: 6,
    life: 1000,
    reward: 200,
    speed: 0.1,
    difficulty: 20,
  });
  expect(BOSSES[1]).toMatchObject({
    id: 'B10000002',
    classId: 8,
    life: 2500,
    reward: 400,
    speed: 0.15,
    difficulty: 40,
  });
});

test('the starter tank keeps its look', () => {
  expect(STARTER.id).toBe('A10000063');
  expect(STARTER.parts.map((part) => part.type)).toEqual([1003, 2001]);
});

test('a player cannot bring in the Boss: its own code, pasted, is refused for its hit sizes', async () => {
  const code = BOSSES[0].sourceCode!;
  const message = async (run: () => unknown) => {
    try {
      await run();
    } catch (error) {
      return (error as Error).message;
    }
    return '';
  };
  for (const run of [
    () => decodeBuildCode(code),
    () => readPastedTank(`\n  ${code}  `),
    () => decodeTankCode(code),
  ])
    expect(await message(run)).toContain(
      "A part's hit size must be more than 100 % and at most 500 %",
    );
  // Every other built-in code (hit sizes above the art only) is an ordinary code to a player.
  for (const design of designs.filter((d) => d.id !== BOSSES[0].id))
    expect(decodeBuildCode(design.sourceCode!)).toBeDefined();
});

/** A tank in the old form: a header, parts with keys and a stored radius. */
function oldTank(): TankDesign {
  const [a, b, c, d] = [1101, 1101, 2001, 1105];
  return {
    id: 'E1',
    name: 'Sample',
    author: 'Unknown author',
    avatar: false,
    classId: 2,
    life: 7,
    reward: 3,
    speed: 1.5,
    difficulty: 4,
    sourceCode: 'old-code-text',
    parts: [
      {
        key: 'a',
        type: a,
        twin: 'b',
        x: 1.25,
        y: -2,
        rotation: 0.125,
        scale: 0.8552631578947368,
        radius: 9.225,
      },
      {
        key: 'b',
        type: b,
        twin: 'a',
        x: -1.25,
        y: -2,
        rotation: -0.125,
        scale: 0.8552631578947368,
        radius: 9.225,
      },
      { key: 'c', type: c, twin: '', x: 0, y: 0, rotation: 0, scale: 1, radius: partRadius(c) },
      { key: 'd', type: d, twin: '', x: 3, y: 3, rotation: 0, scale: 1, radius: 12.1 },
    ],
  };
}

test('the converter keeps the header, drops the old code and keys, and writes the build', () => {
  const entry = convertBuiltInTank(oldTank());
  expect(entry).toMatchObject({
    id: 'E1',
    name: 'Sample',
    author: 'Unknown author',
    avatar: false,
    classId: 2,
    life: 7,
    reward: 3,
    speed: 1.5,
    difficulty: 4,
  });
  expect(Object.keys(entry).sort()).toEqual(Object.keys(entries[0]).sort());
  const parts = designPartsFromBuild(
    decodeBuildCode(entry.code, BUILT_IN_MIN_HIT),
    BUILT_IN_MIN_HIT,
  );
  expect(parts.map((part) => part.type)).toEqual([1101, 1101, 2001, 1105]);
  expect(parts[0].twin).toBe(parts[1].key);
  expect(parts[0].scale).toBe(0.8553);
  expect(parts[0].rotation).toBe(0.13);
});

test('the converter turns a radius above or below the art into a hit size, and none into none', () => {
  const parts = designPartsFromBuild(
    decodeBuildCode(convertBuiltInTank(oldTank()).code, BUILT_IN_MIN_HIT),
    BUILT_IN_MIN_HIT,
  );
  // Above the art (9.225 on art 7): any player could have this. Below it (12.1 on 19.45): only built-ins.
  expect(parts[0]).toMatchObject({ radius: 9.225 });
  expect(parts[0].hit).toBeGreaterThan(1);
  expect(parts[3]).toMatchObject({ radius: 12.1 });
  expect(parts[3].hit).toBeLessThan(1);
  expect('hit' in parts[2]).toBe(false);
  expect(parts[2].radius).toBe(partRadius(2001));
});

test('the converter refuses a radius outside 50 to 500 % of the art', () => {
  const tank = oldTank();
  for (const radius of [partRadius(2001) * 0.4, partRadius(2001) * 5.5]) {
    tank.parts[2] = { ...tank.parts[2], radius };
    expect(() => convertBuiltInTank(tank)).toThrow('hit size');
  }
});

test('the converter writes a player tank for an avatar', () => {
  const entry = convertBuiltInTank({ ...oldTank(), avatar: true });
  expect(decodeBuildCode(entry.code, BUILT_IN_MIN_HIT)).toMatchObject({
    enemy: false,
    player: true,
  });
});
