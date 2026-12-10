import { expect, test } from 'bun:test';
import { decodeTankCode, encodeTankCode, encryptedTankCode } from '../src/game/services/tank-code';
import { AVATARS, BOSSES, ENEMIES, STARTER, difficulty } from '../src/game/data/catalog';
import { withCalculatedFields } from '../src/game/simulation/design-stats';
import { tankStats } from '../src/game/simulation/tank-stats';
import { createDecipheriv } from 'node:crypto';
import { legacyDesign } from './fixtures/legacy-design';
test('old tank code encrypt/decrypt round-trip preserves all part geometry', async () => {
  const code = await encryptedTankCode.encode(STARTER);
  expect(code.length % 32).toBe(6);
  const decoded = await encryptedTankCode.decode(code);
  expect(decoded.parts).toEqual(STARTER.parts);
  expect(decoded.name).toBe(STARTER.name);
  expect(decoded.classId).toBe(1);
});
test('the new tank code round-trips the build: types, places and mirror links', async () => {
  const code = await encodeTankCode(STARTER);
  const decoded = await decodeTankCode(code);
  expect(decoded.parts.map((p) => [p.type, p.x, p.y])).toEqual(
    STARTER.parts.map((p) => [p.type, p.x, p.y]),
  );
  expect(decoded.classId).toBe(1);
  expect(await encodeTankCode(decoded)).toBe(code);
});
test('invalid and truncated tank codes fail with an actionable error', async () => {
  await expect(decodeTankCode('bad')).rejects.toThrow('complete');
  await expect(decodeTankCode('abc' + '00'.repeat(16) + 'def')).rejects.toThrow();
  const code = await encodeTankCode(STARTER);
  await expect(decodeTankCode(code.slice(0, -3))).rejects.toThrow();
});
test('all 88 built-in tanks survive the old code and are read from it', async () => {
  const builtin = [AVATARS, ENEMIES, BOSSES].flat();
  expect(builtin).toHaveLength(88);
  for (const built of builtin) {
    // The old code has no hit sizes: its design holds the hit circle as its radius.
    const design = legacyDesign(built);
    const code = await encryptedTankCode.encode(design);
    const decoded = await encryptedTankCode.decode(code);
    // An import takes the numbers the build decides (the tier for every tank, life, reward, speed
    // and difficulty for an enemy, the tier's speed for an avatar); everything else is the stored
    // design. Difficulty is also checked by its own test below.
    const stats = tankStats({ parts: design.parts, role: design.avatar ? 'player' : 'enemy' });
    // `+ 0`: the stored formula can round to -0, which reads as 0.
    const read = { ...decoded, difficulty: decoded.difficulty + 0 };
    const expected = { ...withCalculatedFields(design, stats), sourceCode: code };
    // An avatar's placeholder difficulty is the import's own formula, as before.
    expect(read).toEqual(design.avatar ? { ...expected, difficulty: read.difficulty } : expected);
    if (design.avatar)
      expect(read).toEqual({ ...design, sourceCode: code, difficulty: read.difficulty });
    // The boss's hand-set class 6 is not read back: its build calculates to tier 8.
    expect(decoded.classId).toBe(BOSSES.includes(built) ? 8 : design.classId);
  }
});

test('old tank code export writes stored difficulty while import recalculates it from the design', async () => {
  const code = await encryptedTankCode.encode({ ...STARTER, difficulty: -12345 });
  const decipher = createDecipheriv(
    'aes-128-ecb',
    Buffer.from(code.slice(0, 3) + code.slice(-3) + 'm7U5kDYy5W'),
    null,
  );
  const plain = Buffer.concat([
    decipher.update(Buffer.from(code.slice(3, -3), 'hex')),
    decipher.final(),
  ]).toString();
  const header = plain.split(';')[0].split(',');
  expect(header[8]).toBe('-12345');
  expect(header[0]).toBe(STARTER.author);
  expect(header[1]).toBe(STARTER.name);
  const decoded = await encryptedTankCode.decode(code);
  expect(decoded.difficulty).toBe(difficulty(decoded));
  expect(decoded.parts).toEqual(STARTER.parts);
});
