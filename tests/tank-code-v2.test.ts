import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  BUILD_LIMITS,
  BUILT_IN_MIN_HIT,
  canonicalBuild,
  marksOfDesign,
  type TankBuild,
} from '../src/game/core/tank-build';
import { AVATARS, BOSSES, ENEMIES, STARTER } from '../src/game/data/catalog';
import {
  MAX_CODE_LENGTH,
  decodeBuildCode,
  encodeBuildCode,
  isBuildCode,
} from '../src/game/core/tank-code-v2';
import { newId } from '../server/src/ids';
import {
  bareTankId,
  isIssuedId,
  isPastedBareId,
  parseWorkshopReference,
  pastedReference,
  readPastedTank,
  workshopReferencePath,
} from '../src/game/core/workshop-reference';
import examples from './fixtures/tank-code-v2.json';
import { OLD_STARTER_CODE } from './fixtures/legacy-design';

const text = (bytes: number[]) => `ST2.${Buffer.from(bytes).toString('base64url')}`;
/** One part as bytes: type 1003 (2 bytes), everything else zero, scale 1, no twin. */
const PART = [0xeb, 0x07, 0, 0, 0, 1, 0];
const refusal = (code: string) => {
  try {
    decodeBuildCode(code);
  } catch (error) {
    return (error as Error).message;
  }
  return null;
};
const builtIns = [...AVATARS, ...ENEMIES, ...BOSSES];
/** The built-in tanks may hold hit circles below the art (the Boss), so they are read with their floor. */
const buildOf = (tank: (typeof builtIns)[number]) =>
  canonicalBuild(tank.parts, marksOfDesign(tank.avatar), BUILT_IN_MIN_HIT);
const codeOf = (tank: (typeof builtIns)[number]) =>
  encodeBuildCode(buildOf(tank), BUILT_IN_MIN_HIT);

test('stored examples: each build gives exactly its code and each code its build', () => {
  for (const { build, code } of examples) {
    expect(encodeBuildCode(build)).toBe(code);
    expect(decodeBuildCode(code)).toEqual(build);
  }
  expect(encodeBuildCode(buildOf(STARTER))).toBe(examples[0].code);
});

test('the same build always gives the same code, whatever made it', () => {
  const [one, two] = [
    STARTER,
    { ...STARTER, parts: STARTER.parts.map((p) => ({ ...p, key: `k-${p.key}` })) },
  ];
  expect(encodeBuildCode(buildOf(one))).toBe(encodeBuildCode(buildOf(two)));
  expect(encodeBuildCode(buildOf(one))).toBe(encodeBuildCode(buildOf(one)));
});

test('every built-in tank round-trips, and its code is far smaller than the old one', () => {
  expect(builtIns.length).toBeGreaterThan(70);
  for (const tank of builtIns) {
    const build = buildOf(tank),
      code = codeOf(tank);
    expect(isBuildCode(code)).toBe(true);
    expect(code.length).toBeLessThanOrEqual(MAX_CODE_LENGTH);
    expect(code).toMatch(/^ST2\.[A-Za-z0-9_-]+$/);
    expect(decodeBuildCode(code, BUILT_IN_MIN_HIT)).toEqual(build);
    // A built-in tank is its stored code.
    expect(code === tank.sourceCode).toBe(true);
  }
  const longest = Math.max(...builtIns.map((t) => codeOf(t).length));
  expect(longest).toBeLessThan(5000);
});

test('the version comes first; decoding is strict, pasted blanks are cleaned up by the reader', () => {
  const code = examples[0].code;
  expect(code.startsWith('ST2.')).toBe(true);
  // Decoding takes the text as it is, so one build has one text and the size limit holds.
  expect(refusal(`  ${code}\n`)).toContain('Paste a complete tank code');
  expect(refusal(`${' '.repeat(10 ** 6)}${code}`)).toContain('too long');
  expect(readPastedTank(`  ${code}\n`)).toEqual({ kind: 'code', build: examples[0].build });
  expect(() => readPastedTank(`${' '.repeat(10 ** 6)}${code}`)).toThrow('too long');
  expect(isBuildCode(` ${code}`)).toBe(false);
  expect(refusal(`${code.slice(0, 10)} ${code.slice(10)}`)).toContain('Paste a complete tank code');
  expect(refusal(`${code.slice(0, 10)}\n${code.slice(10)}`)).toContain(
    'Paste a complete tank code',
  );
});

test('text that is no code, an old code, or a code of another version changes nothing and says why', () => {
  for (const nonsense of [
    '',
    '   ',
    'hello',
    'ST2',
    'ST2.',
    'st2.AA',
    'ST2.A=',
    'ST2.AA==',
    'ST2.A+/B',
  ])
    expect(refusal(nonsense)).not.toBeNull();
  expect(refusal('')).toBe('Paste a complete tank code.');
  expect(refusal(OLD_STARTER_CODE)).toBe('Paste a complete tank code.');
  expect(refusal(`ST3.${examples[0].code.slice(4)}`)).toContain('newer version');
  expect(refusal(`ST1.${examples[0].code.slice(4)}`)).toContain('format this game cannot read');
});

test('a damaged code is refused: cut short, extra bytes, padding bits, odd marks, long numbers', () => {
  const code = examples[0].code;
  for (const cut of [5, 6, 10, code.length - 2])
    expect(refusal(code.slice(0, cut))).toContain('cut short');
  expect(refusal(text([3, 1, ...PART, 0]))).toContain('more after the last part');
  // Same bytes, but the unused low bits of the last character set: another text for one build.
  expect(refusal(`${code.slice(0, -1)}B`)).toContain('standard form');
  // Bit 2 is the hit sizes' mark now (hit sizes are not read here: the part is one byte short).
  expect(refusal(text([8, 1, ...PART]))).toContain('marks');
  expect(refusal(text([3, 0]))).toContain('1 to 400');
  // The type written with a needless extra byte (1003 as 0xEB 0x87 0x00).
  expect(refusal(text([3, 1, 0xeb, 0x87, 0, 0, 0, 0, 1, 0]))).toContain('standard form');
  // A number of six bytes.
  expect(refusal(text([3, 1, 0x80, 0x80, 0x80, 0x80, 0x80, 0x01, 0, 0, 0, 1, 0]))).toContain(
    'too long',
  );
});

test('a code that is not a valid tank is refused with the reason', () => {
  const part = (over: Partial<Record<'type' | 'x' | 'scale' | 'twin', number[]>>) => [
    ...(over.type ?? [0xeb, 0x07]),
    ...(over.x ?? [0]),
    0,
    0,
    ...(over.scale ?? [1]),
    ...(over.twin ?? [0]),
  ];
  expect(refusal(text([3, 1, ...part({ type: [0x01] })]))).toContain('Unknown part type');
  expect(refusal(text([3, 1, ...part({ scale: [0] })]))).toContain('scale');
  expect(refusal(text([3, 1, ...part({ twin: [1] })]))).toContain('own twin');
  expect(refusal(text([3, 1, ...part({ twin: [9] })]))).toContain('not there');
  // Further than 2000 from the centre: zigzag(200001) = 400002.
  expect(refusal(text([3, 1, ...part({ x: [0x82, 0xb5, 0x18] })]))).toContain('too far');
  // A group of five.
  const ring5 = [3, 5, ...[2, 3, 4, 5, 1].flatMap((twin) => part({ twin: [twin] }))];
  expect(refusal(text(ring5))).toContain('loop');
});

test('size: 400 parts fit, a count of 401 and a text past the limit are refused before reading', () => {
  const widest: TankBuild = {
    enemy: true,
    player: true,
    parts: Array.from({ length: BUILD_LIMITS.maxParts }, (_, i) => ({
      type: 7001,
      x: i % 2 ? -BUILD_LIMITS.maxPosition : BUILD_LIMITS.maxPosition,
      y: i % 2 ? BUILD_LIMITS.maxPosition : -BUILD_LIMITS.maxPosition,
      rotation: 18000,
      scale: BUILD_LIMITS.maxScale,
      twin: -1,
      hit: BUILD_LIMITS.maxHit,
    })),
  };
  const code = encodeBuildCode(widest);
  expect(code.length).toBeLessThanOrEqual(MAX_CODE_LENGTH);
  expect(decodeBuildCode(code)).toEqual(widest);
  expect(MAX_CODE_LENGTH).toBeLessThan(11000);
  expect(refusal(text([3, 0x91, 0x03]))).toContain('401');
  expect(refusal(`ST2.${'A'.repeat(MAX_CODE_LENGTH)}`)).toContain('too long');
  expect(refusal(`ST2.${'A'.repeat(10 ** 6)}`)).toContain('too long');
  expect(() => encodeBuildCode({ ...widest, parts: [...widest.parts, widest.parts[0]] })).toThrow(
    'at most 400',
  );
  expect(() => encodeBuildCode({ enemy: true, player: true, parts: [] })).toThrow(
    'at least one part',
  );
});

test('the code module uses no browser and no crypto', () => {
  const source = readFileSync(new URL('../src/game/core/tank-code-v2.ts', import.meta.url), 'utf8');
  for (const word of ['document', 'window', 'crypto', 'btoa', 'atob', 'Buffer', 'localStorage'])
    expect(source).not.toContain(word);
});

test('a tank link or address is read as a workshop reference', () => {
  const read = parseWorkshopReference;
  expect(read('/workshop/tank/abc123')).toEqual({ id: 'abc123' });
  expect(read('/workshop/tank/abc123/')).toEqual({ id: 'abc123' });
  expect(read('/workshop/tank/abc_1-Z/version/7')).toEqual({ id: 'abc_1-Z', version: 7 });
  expect(read('https://soaptank.net/workshop/tank/abc123/version/12')).toEqual({
    id: 'abc123',
    version: 12,
  });
  expect(read('https://soaptank.net/workshop/tank/abc123#top')).toEqual({ id: 'abc123' });
  expect(readPastedTank(' https://soaptank.net/workshop/tank/abc123 \n')).toEqual({
    kind: 'reference',
    reference: { id: 'abc123' },
  });
  // A long host still fits: 253 characters, a 64-character id and a version.
  const host = `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(61)}`;
  expect(read(`https://${host}/workshop/tank/${'x'.repeat(64)}/version/1`)).toEqual({
    id: 'x'.repeat(64),
    version: 1,
  });
  expect(read('/arena/?tank=abc123')).toEqual({ id: 'abc123' });
  expect(read('/editor?tank=abc123')).toEqual({ id: 'abc123' });
  expect(read('https://soaptank.net/arena?tank=abc123&version=3')).toEqual({
    id: 'abc123',
    version: 3,
  });
  expect(read('?tank=abc123&version=3&enemy=x')).toEqual({ id: 'abc123', version: 3 });
  for (const ref of [{ id: 'abc' }, { id: 'abc', version: 4 }])
    expect(read(workshopReferencePath(ref))).toEqual(ref);
});

test('what is no workshop reference is not read as one', () => {
  for (const other of [
    '',
    'abc123',
    examples[0].code,
    STARTER.sourceCode ?? 'x',
    '/library',
    '/editor?tank=local:L1',
    '/editor?tank=',
    '/editor?tank=a&tank=b',
    '/editor?tank=abc&version=0',
    '/editor?tank=abc&version=01',
    '/editor?tank=abc&version=1&version=2',
    '/editor?tank=abc&version=x',
    '/workshop/tank/',
    '/workshop/tank/a b',
    '/workshop/tank/abc/version/',
    '/workshop/tank/abc/version/0',
    '/workshop/tank/abc/version/1234567',
    '/workshop/tank/abc/extra',
    '/workshop/tank/abc?x=1',
    // The query form belongs to a bare query and to the editor and arena only.
    '/library?tank=abc',
    '/workshop/tank/abc/extra?tank=def',
    'https://soaptank.net/?tank=abc',
    ' /workshop/tank/abc',
    '/workshop/tank/abc\n',
    '/workshop/tank/%41',
    `/workshop/tank/${'a'.repeat(65)}`,
    'javascript:alert(1)',
    'ftp://soaptank.net/workshop/tank/abc',
  ])
    expect(parseWorkshopReference(other)).toBeNull();
  expect(parseWorkshopReference(`/workshop/tank/${'a'.repeat(64)}`)).toEqual({
    id: 'a'.repeat(64),
  });
});

test('the code window asks pasted text for a reference: only a reference answers, nothing throws', () => {
  expect(pastedReference('/workshop/tank/abc/version/2')).toEqual({ id: 'abc', version: 2 });
  expect(pastedReference(' https://soaptank.net/workshop/tank/abc \n')).toEqual({ id: 'abc' });
  expect(pastedReference('/arena?tank=abc&version=3')).toEqual({ id: 'abc', version: 3 });
  // A full code, an old code, a bad paste, a local tank and text too long to be a code: none.
  for (const other of [
    examples[0].code,
    OLD_STARTER_CODE,
    '',
    '   ',
    'not a code',
    '/editor?tank=local:L1',
    'a'.repeat(200_001),
  ])
    expect(pastedReference(other)).toBeNull();
});

// Decision 191 (maintainer, 2026-12-09): a bare workshop tank id pasted into the code window opens
// that tank's page as a pasted link does. A full code is never taken for an id.
// The maintainer's answer of 2026-12-09 narrowed it: only the form the server issues counts as a bare
// id (22 URL-safe characters, `server/src/ids.ts`), so a piece of a code is never one. This test
// replaces the one that took any text of the address id shape (1 to 64 characters) for an id.
test('a bare tank id is a reference: only the form the server issues, never a code, link or text with blanks', () => {
  // A server id: 22 characters of base64url, the last one of four possible.
  const serverId = 'aB3_-xYz0123456789AbCw';
  expect(serverId).toHaveLength(22);
  for (const id of [serverId, 'A'.repeat(22), `${'x'.repeat(21)}Q`, `${'-'.repeat(21)}g`])
    expect(bareTankId(id)).toBe(id);
  // Every id the server makes is one (the one definition is checked against `newId`).
  for (let i = 0; i < 2000; i++) {
    const made = newId();
    expect(isIssuedId(made)).toBe(true);
    expect(bareTankId(made)).toBe(made);
  }
  expect(pastedReference(serverId)).toEqual({ id: serverId });
  expect(pastedReference(`  ${serverId}\n`)).toEqual({ id: serverId });
  expect(readPastedTank(` ${serverId} `)).toEqual({
    kind: 'reference',
    reference: { id: serverId },
  });
  expect(isPastedBareId(` ${serverId} `)).toBe(true);
  // Not an id: empty, blanks inside, a length other than 22, a last character the server never
  // makes, characters outside the shape; and the shorter ids the addresses accept.
  for (const other of [
    '',
    ' ',
    'not a code',
    'a'.repeat(21),
    `${'a'.repeat(22)}A`,
    `${'x'.repeat(21)}B`,
    `${'x'.repeat(21)}d`,
    'abc123',
    'My-Tank_7',
    'abc!',
    'abc.def',
    'abc/def',
    'local:L1',
    'abc?x=1',
    `${'x'.repeat(21)}é`,
    `${'x'.repeat(10)} ${'x'.repeat(10)}A`,
  ]) {
    expect(bareTankId(other)).toBeNull();
    expect(pastedReference(other)).toBeNull();
  }
  expect(() => readPastedTank('not a code')).toThrow('Paste a complete tank code.');
  expect(() => readPastedTank('abc!')).toThrow('Paste a complete tank code.');
  expect(() => readPastedTank('abc123')).toThrow('Paste a complete tank code.');
  // A link keeps being read as a link, and is not "a bare id".
  expect(pastedReference('/workshop/tank/abc')).toEqual({ id: 'abc' });
  expect(isPastedBareId('/workshop/tank/abc')).toBe(false);
  expect(isPastedBareId('https://soaptank.net/workshop/tank/abc')).toBe(false);
  // The address reader itself still does not take a bare id: only the code window does.
  expect(parseWorkshopReference('abc123')).toBeNull();
});

test('a full tank code, an old code and the pieces of a code are never mistaken for an id', () => {
  for (const { code } of examples) {
    expect(bareTankId(code)).toBeNull();
    expect(pastedReference(code)).toBeNull();
    expect(isPastedBareId(code)).toBe(false);
    expect(readPastedTank(code).kind).toBe('code');
  }
  // An old (hex) code is no id: the shortest it can be is 38 characters, and an id is 22.
  expect(bareTankId(OLD_STARTER_CODE)).toBeNull();
  expect(pastedReference(OLD_STARTER_CODE)).toBeNull();
  for (const length of [38, 64]) {
    const hex = 'ab12'.repeat(20).slice(0, length);
    expect(bareTankId(hex)).toBeNull();
    expect(pastedReference(hex)).toBeNull();
  }
  // A piece of a code is no id either (the maintainer's answer of 2026-12-09): the front of a code
  // (`ST3`, `ST3.`, any length of it), and the text after the point, whatever its length but 22.
  expect(bareTankId('ST3.AAAA')).toBeNull();
  for (const front of ['S', 'ST', 'ST3', 'ST3.']) {
    expect(bareTankId(front)).toBeNull();
    expect(pastedReference(front)).toBeNull();
    expect(isPastedBareId(front)).toBe(false);
    // Whatever it said before, it says now (a front that holds the point is read as a code).
    expect(() => readPastedTank(front)).toThrow(
      front.includes('.') ? 'newer version' : 'Paste a complete tank code.',
    );
  }
  for (const { code } of examples) {
    for (let length = 1; length < code.length; length++) {
      const front = code.slice(0, length);
      expect(bareTankId(front)).toBeNull();
      expect(pastedReference(front)).toBeNull();
    }
    const after = code.slice(code.indexOf('.') + 1);
    if (after.length !== 22) {
      expect(bareTankId(after)).toBeNull();
      expect(pastedReference(after)).toBeNull();
    }
  }
});

test('pasted text is a full code or a reference, and bad text says so', () => {
  expect(readPastedTank(examples[1].code)).toEqual({ kind: 'code', build: examples[1].build });
  expect(readPastedTank('/workshop/tank/abc/version/2')).toEqual({
    kind: 'reference',
    reference: { id: 'abc', version: 2 },
  });
  expect(() => readPastedTank('not a code')).toThrow('Paste a complete tank code.');
  expect(isBuildCode(examples[0].code)).toBe(true);
  expect(isBuildCode('/workshop/tank/abc')).toBe(false);
  expect(isBuildCode('ST3.AA')).toBe(false);
});
