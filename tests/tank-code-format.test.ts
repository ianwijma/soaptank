import { expect, test } from 'bun:test';
import {
  DEFAULT_TANK_CODE_FORMAT,
  TANK_CODE_FORMATS,
  buildTankCode,
  decodeTankCode,
  encodeTankCode,
  encryptedTankCode,
  tankCodeFormatFor,
  withNewSourceCode,
  type TankCodeFormat,
} from '../src/game/services/tank-code';
import { canonicalBuild, designPartsFromBuild, marksOfDesign } from '../src/game/core/tank-build';
import { decodeBuildCode, encodeBuildCode } from '../src/game/core/tank-code-v2';
import { AVATARS, BOSSES, ENEMIES, STARTER } from '../src/game/data/catalog';

const FIXED_BYTES = [0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc];
/** Recorded from the old encoder before the format interface existed. */
const GOLDEN =
  '1235da44040bc502b6c07b9dba3e2aa24dc7c9d844e9089d300b26a687c1b9c8360d90b0a7bfb8399e73e61e2eff943571bf53ee159fe9da2f9d78079f785585903bfa8cc69ee4d93e55b3dda3f8bd25e2d5685d874b18e5aeb2fef10228c718635eabadb936cd45911451b364418c6bca34c6680d283c9b0e637c26e6257e1e7f4ec19ed78f0e6da1c3f6e3f10c1b0658d789';

/** Runs `run` with `crypto.getRandomValues` filling fixed bytes. */
async function withFixedRandom<T>(run: () => Promise<T>): Promise<T> {
  const original = crypto.getRandomValues;
  crypto.getRandomValues = ((array: Uint8Array) => {
    FIXED_BYTES.forEach((b, i) => {
      array[i] = b;
    });
    return array;
  }) as typeof crypto.getRandomValues;
  try {
    return await run();
  } finally {
    crypto.getRandomValues = original;
  }
}

const builtin = () => [AVATARS, ENEMIES, BOSSES].flat();
/** Every built-in tank in the old code, the way a player would have copied it before. */
const oldCodes = () => Promise.all(builtin().map((design) => encryptedTankCode.encode(design)));

test('the old format still writes its stored code, but the game writes the new one', async () => {
  expect(await withFixedRandom(() => encryptedTankCode.encode(STARTER))).toBe(GOLDEN);
  const code = await encodeTankCode(STARTER);
  expect(code).toBe(encodeBuildCode(canonicalBuild(STARTER.parts, marksOfDesign(true))));
  expect(code.startsWith('ST2.')).toBe(true);
});

test('the registry holds the new format as default (version 2) and the old one, import only', () => {
  expect(TANK_CODE_FORMATS).toEqual([buildTankCode, encryptedTankCode]);
  expect(DEFAULT_TANK_CODE_FORMAT).toBe(buildTankCode);
  expect(buildTankCode.version).toBe(2);
  expect(encryptedTankCode.version).toBe(1);
});

test('every built-in code, old or new, is recognised by exactly one registered format', async () => {
  const old = await oldCodes();
  for (const code of old) {
    expect(TANK_CODE_FORMATS.filter((f) => f.recognises(code))).toHaveLength(1);
    expect(tankCodeFormatFor(code)).toBe(encryptedTankCode);
  }
  for (const design of builtin()) {
    const code = await encodeTankCode(design);
    expect(TANK_CODE_FORMATS.filter((f) => f.recognises(code))).toHaveLength(1);
    expect(tankCodeFormatFor(code)).toBe(buildTankCode);
  }
});

test('an old code is read and comes out with the new code of its build', async () => {
  const codes = await oldCodes();
  for (const [index, design] of builtin().entries()) {
    const old = await encryptedTankCode.decode(codes[index]);
    const read = await decodeTankCode(codes[index]);
    const build = canonicalBuild(old.parts, marksOfDesign(old.avatar));
    // Its code is the new one; the tank is the one that was copied, parts as they were.
    expect(read.sourceCode).toBe(encodeBuildCode(build));
    expect(read.parts).toEqual(old.parts);
    // What the old code carried beside the parts stays.
    expect([read.id, read.name, read.author, read.avatar]).toEqual([
      design.id,
      design.name,
      design.author,
      design.avatar,
    ]);
    expect(read.classId).toBe(old.classId);
  }
});

test('reading an old code and writing it again gives the code the read tank has', async () => {
  const read = await decodeTankCode(await encryptedTankCode.encode(STARTER));
  expect(await encodeTankCode(read)).toBe(read.sourceCode!);
});

test('an old code of a tank that is no valid build is refused with a plain message', async () => {
  const broken = { ...STARTER, parts: STARTER.parts.map((part) => ({ ...part, twin: 'missing' })) };
  const code = await encryptedTankCode.encode(broken);
  await expect(decodeTankCode(code)).rejects.toThrow('cannot be converted to the new code');
});

test('a new code gives a tank with placeholders for name and author, made from the build', async () => {
  const code = await encodeTankCode(STARTER);
  const read = await decodeTankCode(code);
  expect(read.sourceCode).toBe(code);
  expect(read.name).toBe('Imported tank');
  expect(read.author).toBe('Unknown author');
  expect(read.avatar).toBe(true);
  expect(read.parts).toEqual(designPartsFromBuild(decodeBuildCode(code)));
  // The same build is the same tank: same id, same code.
  expect(await decodeTankCode(code)).toEqual(read);
  expect(read.id).toMatch(/^C[0-9a-f]{12}$/);
  // An enemy build is an enemy; a build usable by both is a player tank (the design has one role).
  const enemy = ENEMIES[0];
  expect((await decodeTankCode(await encodeTankCode(enemy))).avatar).toBe(false);
  const both = encodeBuildCode({
    ...canonicalBuild(STARTER.parts, marksOfDesign(true)),
    enemy: true,
    player: true,
  });
  expect((await decodeTankCode(both)).avatar).toBe(true);
});

test('a tank read from a code usable by both roles keeps both marks while it is unchanged', async () => {
  const build = canonicalBuild(STARTER.parts, marksOfDesign(true));
  const both = encodeBuildCode({ ...build, enemy: true, player: true });
  const read = await decodeTankCode(both);
  expect(await encodeTankCode(read)).toBe(both);
  // A changed tank is one role again.
  const changed = { ...read, parts: read.parts.slice(0, -1) };
  expect(await encodeTankCode(changed)).toBe(
    encodeBuildCode(canonicalBuild(changed.parts, marksOfDesign(true))),
  );
});

test('an imported file keeps the new code, converts an old one and drops one of a broken tank', async () => {
  const old = await encryptedTankCode.encode(STARTER);
  const neu = await encodeTankCode(STARTER);
  expect(withNewSourceCode({ ...STARTER, sourceCode: neu }).sourceCode).toBe(neu);
  expect(withNewSourceCode({ ...STARTER, sourceCode: old }).sourceCode).toBe(neu);
  const broken = {
    ...STARTER,
    sourceCode: old,
    parts: STARTER.parts.map((p) => ({ ...p, twin: 'x' })),
  };
  expect('sourceCode' in withNewSourceCode(broken)).toBe(false);
});

test('hex text over the old limit says it is too long', async () => {
  await expect(decodeTankCode('a'.repeat(200001))).rejects.toThrow('This tank code is too long.');
});

test('a code from a newer version says so, and malformed codes fail with the same message', async () => {
  await expect(decodeTankCode('ST9.AAAA')).rejects.toThrow('newer version');
  await expect(decodeTankCode('')).rejects.toThrow('Paste a complete tank code.');
  await expect(decodeTankCode('bad')).rejects.toThrow('Paste a complete tank code.');
  await expect(decodeTankCode('bad')).rejects.toBeInstanceOf(Error);
});

test('surrounding whitespace is ignored and the trimmed code is kept', async () => {
  const code = await encodeTankCode(STARTER);
  const decoded = await decodeTankCode(`  \n${code}\t `);
  expect(decoded.sourceCode).toBe(code);
  expect(decoded).toEqual(await decodeTankCode(code));
  const old = await encryptedTankCode.encode(STARTER);
  expect(await decodeTankCode(`  \n${old}\t `)).toEqual(await decodeTankCode(old));
});

test('a further format is chosen by the shape of the text', async () => {
  const fakeDesign = { ...STARTER, id: 'fake' };
  const fake: TankCodeFormat = {
    version: 3,
    recognises: (code) => /^[^a-f0-9S]/i.test(code),
    decode: async () => fakeDesign,
    encode: async () => 'zzz',
  };
  const formats = [buildTankCode, encryptedTankCode, fake];
  for (const code of await oldCodes())
    expect(tankCodeFormatFor(code, formats)).toBe(encryptedTankCode);
  expect(tankCodeFormatFor(await encodeTankCode(STARTER), formats)).toBe(buildTankCode);
  expect(tankCodeFormatFor('  zzz-text ', formats)).toBe(fake);
  expect(tankCodeFormatFor('bad', formats)).toBeUndefined();
});
