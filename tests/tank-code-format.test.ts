import { expect, test } from 'bun:test';
import {
  DEFAULT_TANK_CODE_FORMAT,
  TANK_CODE_FORMATS,
  decodeTankCode,
  encodeTankCode,
  encryptedTankCode,
  tankCodeFormatFor,
  type TankCodeFormat,
} from '../src/game/services/tank-code';
import { AVATARS, BOSSES, ENEMIES, STARTER } from '../src/game/data/catalog';

const FIXED_BYTES = [0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc];
/** Recorded from the encoder before the format interface existed. */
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

test('encoding the starter tank with fixed random bytes gives the stored code', async () => {
  const code = await withFixedRandom(() => encodeTankCode(STARTER));
  expect(code).toBe(GOLDEN);
  expect(await withFixedRandom(() => encryptedTankCode.encode(STARTER))).toBe(GOLDEN);
});

test('the registry holds one format, which is the default and version 1', () => {
  expect(TANK_CODE_FORMATS).toEqual([encryptedTankCode]);
  expect(TANK_CODE_FORMATS).toHaveLength(1);
  expect(DEFAULT_TANK_CODE_FORMAT).toBe(encryptedTankCode);
  expect(encryptedTankCode.version).toBe(1);
});

test('every built-in code is recognised by exactly one registered format', () => {
  for (const design of builtin()) {
    const matches = TANK_CODE_FORMATS.filter((f) => f.recognises(design.sourceCode!));
    expect(matches).toHaveLength(1);
    expect(tankCodeFormatFor(design.sourceCode!)).toBe(encryptedTankCode);
  }
});

test('the entry point decodes like the format itself', async () => {
  for (const design of builtin()) {
    const code = design.sourceCode!;
    expect(await decodeTankCode(code)).toEqual(await encryptedTankCode.decode(code));
  }
});

test('malformed codes still fail with the same message', async () => {
  await expect(decodeTankCode('')).rejects.toThrow('Paste a complete tank code.');
  await expect(decodeTankCode('bad')).rejects.toThrow('Paste a complete tank code.');
  await expect(decodeTankCode('bad')).rejects.toBeInstanceOf(Error);
});

test('surrounding whitespace is ignored and the trimmed code is kept', async () => {
  const code = AVATARS[0].sourceCode!;
  const decoded = await decodeTankCode(`  \n${code}\t `);
  expect(decoded.sourceCode).toBe(code);
  expect(decoded).toEqual(await decodeTankCode(code));
});

test('a second format is chosen by the shape of the text', async () => {
  const fakeDesign = { ...STARTER, id: 'fake' };
  const fake: TankCodeFormat = {
    version: 2,
    recognises: (code) => /^[^a-f0-9]/i.test(code),
    decode: async () => fakeDesign,
    encode: async () => 'zzz',
  };
  const formats = [encryptedTankCode, fake];
  for (const design of builtin()) {
    expect(tankCodeFormatFor(design.sourceCode!, formats)).toBe(encryptedTankCode);
  }
  expect(tankCodeFormatFor('  zzz-text ', formats)).toBe(fake);
  expect(tankCodeFormatFor('bad', formats)).toBeUndefined();
});
